create extension if not exists pg_net;

alter table public.admin_notifications
  drop constraint if exists admin_notifications_type_check;

alter table public.admin_notifications
  add constraint admin_notifications_type_check
  check (type in (
    'new_booking',
    'new_passenger',
    'cancellation_request',
    'booking_status',
    'booking_error',
    'new_visitor',
    'route_request',
    'push_test'
  ));

create unique index if not exists admin_notifications_new_booking_once_idx
  on public.admin_notifications (recipient_id, booking_id)
  where type = 'new_booking' and booking_id is not null;

create unique index if not exists admin_notifications_new_passenger_once_idx
  on public.admin_notifications (recipient_id, passenger_id)
  where type = 'new_passenger' and passenger_id is not null;

create unique index if not exists admin_notifications_cancellation_once_idx
  on public.admin_notifications (recipient_id, (metadata ->> 'cancellation_request_id'))
  where type = 'cancellation_request' and metadata ? 'cancellation_request_id';

create table public.marketing_push_delivery_log (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.admin_notifications(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  dispatch_request_id bigint,
  status text not null default 'queued'
    check (status in (
      'queued',
      'claimed',
      'accepted',
      'partial',
      'failed',
      'blocked',
      'not_subscribed',
      'suppressed'
    )),
  attempt_count smallint not null default 0 check (attempt_count between 0 and 100),
  subscription_count smallint not null default 0 check (subscription_count between 0 and 100),
  provider_accepted_count smallint not null default 0 check (provider_accepted_count between 0 and 100),
  failed_count smallint not null default 0 check (failed_count between 0 and 100),
  error_code text check (error_code is null or char_length(error_code) <= 64),
  created_at timestamptz not null default now(),
  attempted_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (notification_id, recipient_id)
);

alter table public.marketing_push_delivery_log enable row level security;
revoke all on public.marketing_push_delivery_log from public, anon, authenticated;
grant select, insert, update, delete on public.marketing_push_delivery_log to service_role;

create or replace function public.claim_marketing_notification_push(p_notification_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_recipient_id uuid;
  v_type text;
  v_session_id uuid;
  v_claimed uuid;
begin
  select n.recipient_id, n.type, nullif(n.metadata ->> 'marketing_session_id', '')::uuid
    into v_recipient_id, v_type, v_session_id
    from public.admin_notifications n
   where n.id = p_notification_id;

  if not found or v_type not in (
    'new_booking',
    'new_passenger',
    'cancellation_request',
    'booking_status',
    'booking_error',
    'new_visitor',
    'push_test'
  ) then
    return false;
  end if;

  if v_type = 'new_visitor' then
    if v_session_id is null
        or not exists (
          select 1
            from public.marketing_sessions s
           where s.session_id = v_session_id
             and s.analytics_consent
        )
        or not exists (
          select 1
            from public.admin_profiles ap
           where ap.user_id = v_recipient_id
             and ap.active
             and ap.role in ('super_admin', 'admin', 'marketing_analyst')
        ) then
      return false;
    end if;
  elsif not exists (
    select 1
      from public.admin_profiles ap
     where ap.user_id = v_recipient_id
       and ap.active
       and ap.role in ('super_admin', 'admin', 'support')
  ) then
    return false;
  end if;

  update public.marketing_push_delivery_log d
     set status = 'claimed',
         attempt_count = d.attempt_count + 1,
         attempted_at = now(),
         completed_at = null,
         error_code = null,
         updated_at = now()
   where d.notification_id = p_notification_id
     and d.recipient_id = v_recipient_id
     and d.status in ('queued', 'blocked')
  returning d.id into v_claimed;

  return v_claimed is not null;
end;
$$;

revoke all on function public.claim_marketing_notification_push(uuid)
  from public, anon, authenticated;
grant execute on function public.claim_marketing_notification_push(uuid)
  to service_role;

create or replace function public.queue_admin_notification_push()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_url text;
  v_api_key text;
  v_internal_token text;
  v_request_id bigint;
begin
  if new.type not in (
    'new_booking',
    'new_passenger',
    'cancellation_request',
    'booking_status',
    'booking_error',
    'new_visitor',
    'push_test'
  ) then
    return new;
  end if;

  insert into public.marketing_push_delivery_log (
    notification_id,
    recipient_id,
    status
  )
  values (new.id, new.recipient_id, 'queued')
  on conflict (notification_id, recipient_id) do nothing;

  if not found then
    return new;
  end if;

  if not exists (
    select 1
      from public.marketing_push_subscriptions s
     where s.recipient_id = new.recipient_id
  ) then
    update public.marketing_push_delivery_log
       set status = 'not_subscribed',
           completed_at = now(),
           updated_at = now()
     where notification_id = new.id
       and recipient_id = new.recipient_id;
    return new;
  end if;

  select s.decrypted_secret
    into v_url
    from vault.decrypted_secrets s
   where s.name = 'busnet_marketing_events_url';
  select s.decrypted_secret
    into v_api_key
    from vault.decrypted_secrets s
   where s.name = 'busnet_marketing_events_apikey';
  select s.decrypted_secret
    into v_internal_token
    from vault.decrypted_secrets s
   where s.name = 'busnet_internal_push_token';

  if v_url is null
      or v_url !~ '^https://[a-z0-9-]+\.supabase\.co/functions/v1/marketing-events$'
      or v_api_key is null
      or char_length(v_api_key) > 512
      or v_internal_token is null
      or char_length(v_internal_token) < 32
      or char_length(v_internal_token) > 256 then
    update public.marketing_push_delivery_log
       set status = 'blocked',
           error_code = 'dispatcher_config_missing',
           completed_at = now(),
           updated_at = now()
     where notification_id = new.id
       and recipient_id = new.recipient_id;
    return new;
  end if;

  v_request_id := net.http_post(
    url := v_url,
    body := jsonb_build_object(
      'type', 'dispatch_notification',
      'notificationId', new.id
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', v_api_key,
      'x-busnet-internal-token', v_internal_token
    ),
    timeout_milliseconds := 5000
  );

  update public.marketing_push_delivery_log
     set dispatch_request_id = v_request_id,
         updated_at = now()
   where notification_id = new.id
     and recipient_id = new.recipient_id;

  return new;
end;
$$;

revoke all on function public.queue_admin_notification_push() from public, anon, authenticated;

drop trigger if exists queue_admin_notification_push on public.admin_notifications;
create trigger queue_admin_notification_push
  after insert on public.admin_notifications
  for each row execute function public.queue_admin_notification_push();

create or replace function public.notify_admins_completed_booking()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.admin_notifications (
    recipient_id,
    type,
    booking_id,
    passenger_id,
    title,
    message,
    metadata
  )
  select
    ap.user_id,
    'new_booking',
    b.id,
    b.passenger_id,
    'Нове бронювання BUSNET',
    format('Бронювання %s створено.', b.booking_number),
    jsonb_build_object(
      'booking_number', b.booking_number,
      'status', b.status
    )
  from (
    select distinct np.booking_id
      from new_passengers np
  ) inserted_bookings
  join public.bookings b on b.id = inserted_bookings.booking_id
  join public.admin_profiles ap
    on ap.active = true
   and ap.role in ('super_admin', 'admin', 'support')
  on conflict do nothing;

  return null;
end;
$$;

revoke all on function public.notify_admins_completed_booking() from public, anon, authenticated;

drop trigger if exists notify_admins_new_booking on public.bookings;
drop trigger if exists notify_admins_new_booking on public.booking_passengers;
drop trigger if exists notify_admins_completed_booking on public.booking_passengers;
create trigger notify_admins_completed_booking
  after insert on public.booking_passengers
  referencing new table as new_passengers
  for each statement execute function public.notify_admins_completed_booking();

create or replace function public.notify_admins_new_passenger()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if coalesce(new.raw_user_meta_data ->> 'role', '') <> 'passenger' then
    return new;
  end if;

  insert into public.admin_notifications (
    recipient_id,
    type,
    passenger_id,
    title,
    message,
    metadata
  )
  select
    ap.user_id,
    'new_passenger',
    new.id,
    'Новий пасажир BUSNET',
    'Зареєстровано новий обліковий запис пасажира.',
    jsonb_build_object('passenger_id', new.id)
  from public.admin_profiles ap
  where ap.active = true
    and ap.role in ('super_admin', 'admin', 'support')
  on conflict do nothing;

  return new;
end;
$$;

revoke all on function public.notify_admins_new_passenger() from public, anon, authenticated;

drop trigger if exists notify_admins_new_passenger on auth.users;
create trigger notify_admins_new_passenger
  after insert on auth.users
  for each row execute function public.notify_admins_new_passenger();

create or replace function public.notify_admins_cancellation_request()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.admin_notifications (
    recipient_id,
    type,
    booking_id,
    passenger_id,
    title,
    message,
    metadata
  )
  select
    ap.user_id,
    'cancellation_request',
    b.id,
    new.passenger_id,
    'Запит на скасування бронювання',
    format('Пасажир просить скасувати бронювання %s.', b.booking_number),
    jsonb_build_object(
      'booking_number', b.booking_number,
      'cancellation_request_id', new.id,
      'status', new.status
    )
  from public.bookings b
  join public.admin_profiles ap
    on ap.active = true
   and ap.role in ('super_admin', 'admin', 'support')
  where b.id = new.booking_id
  on conflict do nothing;

  return new;
end;
$$;

revoke all on function public.notify_admins_cancellation_request() from public, anon, authenticated;

drop trigger if exists notify_admins_cancellation_request on public.booking_cancellation_requests;
create trigger notify_admins_cancellation_request
  after insert on public.booking_cancellation_requests
  for each row execute function public.notify_admins_cancellation_request();

create or replace function public.notify_admins_booking_status_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if old.status is not distinct from new.status then
    return new;
  end if;

  insert into public.admin_notifications (
    recipient_id,
    type,
    booking_id,
    passenger_id,
    title,
    message,
    metadata
  )
  select
    ap.user_id,
    'booking_status',
    new.id,
    new.passenger_id,
    case
      when new.status = 'cancelled' then 'Бронювання скасовано'
      else 'Змінено статус бронювання'
    end,
    format('Бронювання %s: %s → %s.', new.booking_number, old.status, new.status),
    jsonb_build_object(
      'booking_number', new.booking_number,
      'previous_status', old.status,
      'status', new.status
    )
  from public.admin_profiles ap
  where ap.active = true
    and ap.role in ('super_admin', 'admin', 'support');

  return new;
end;
$$;

revoke all on function public.notify_admins_booking_status_change() from public, anon, authenticated;

drop trigger if exists notify_admins_booking_status_change on public.bookings;
create trigger notify_admins_booking_status_change
  after update of status on public.bookings
  for each row execute function public.notify_admins_booking_status_change();

create or replace function public.notify_admins_booking_error(p_error_code text)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_created integer;
begin
  if p_error_code <> 'BOOKING_FAILED' then
    raise exception 'invalid booking error code' using errcode = '22023';
  end if;

  insert into public.admin_notifications (
    recipient_id,
    type,
    title,
    message,
    metadata
  )
  select
    ap.user_id,
    'booking_error',
    'Помилка створення бронювання',
    'BUSNET не зміг зберегти бронювання. Код: BOOKING_FAILED.',
    jsonb_build_object('error_code', p_error_code)
  from public.admin_profiles ap
  where ap.active = true
    and ap.role in ('super_admin', 'admin', 'support');

  get diagnostics v_created = row_count;
  return v_created;
end;
$$;

revoke all on function public.notify_admins_booking_error(text) from public, anon, authenticated;
grant execute on function public.notify_admins_booking_error(text) to service_role;

create or replace function public.create_admin_push_test_notification()
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth.uid();
  v_notification_id uuid;
begin
  if v_user_id is null
      or not coalesce(public.has_admin_role(array['super_admin', 'admin']), false) then
    raise exception 'authorization denied' using errcode = '42501';
  end if;

  if not exists (
    select 1
      from public.marketing_push_subscriptions s
     where s.recipient_id = v_user_id
  ) then
    raise exception 'no active push subscription' using errcode = 'P0002';
  end if;

  insert into public.admin_notifications (
    recipient_id,
    type,
    title,
    message,
    metadata
  )
  values (
    v_user_id,
    'push_test',
    'Тестове push-сповіщення BUSNET',
    'Перевірка підключення цього пристрою.',
    '{}'::jsonb
  )
  returning id into v_notification_id;

  return v_notification_id;
end;
$$;

revoke all on function public.create_admin_push_test_notification() from public, anon;
grant execute on function public.create_admin_push_test_notification() to authenticated;

create or replace function public.marketing_push_subscription_status(p_endpoint text)
returns table (subscribed boolean, connected_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null
      or not coalesce(public.has_admin_role(array['super_admin', 'admin']), false) then
    raise exception 'authorization denied' using errcode = '42501';
  end if;

  if p_endpoint is null
      or char_length(p_endpoint) not between 9 and 2048
      or p_endpoint !~ '^https://[^[:space:]]+$' then
    raise exception 'invalid push endpoint' using errcode = '22023';
  end if;

  return query
  select
    s.id is not null,
    s.created_at
  from (select 1) current_device
  left join public.marketing_push_subscriptions s
    on s.recipient_id = auth.uid()
   and s.endpoint = p_endpoint;
end;
$$;

revoke all on function public.marketing_push_subscription_status(text) from public, anon;
grant execute on function public.marketing_push_subscription_status(text) to authenticated;

create or replace function public.marketing_push_delivery_status(p_notification_id uuid)
returns table (
  status text,
  attempt_count smallint,
  provider_accepted_count smallint,
  failed_count smallint,
  error_code text,
  attempted_at timestamptz,
  completed_at timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    d.status,
    d.attempt_count,
    d.provider_accepted_count,
    d.failed_count,
    d.error_code,
    d.attempted_at,
    d.completed_at
  from public.marketing_push_delivery_log d
  where d.notification_id = p_notification_id
    and d.recipient_id = auth.uid()
    and coalesce(public.has_admin_role(array['super_admin', 'admin']), false)
$$;

revoke all on function public.marketing_push_delivery_status(uuid) from public, anon;
grant execute on function public.marketing_push_delivery_status(uuid) to authenticated;

create or replace function public.marketing_push_delivery_history(p_limit integer default 20)
returns table (
  notification_id uuid,
  title text,
  notification_type text,
  status text,
  attempt_count smallint,
  subscription_count smallint,
  provider_accepted_count smallint,
  failed_count smallint,
  error_code text,
  created_at timestamptz,
  attempted_at timestamptz,
  completed_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null
      or not coalesce(public.has_admin_role(array['super_admin', 'admin']), false) then
    raise exception 'authorization denied' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'invalid push delivery history limit' using errcode = '22023';
  end if;

  return query
  select
    d.notification_id,
    n.title,
    n.type,
    d.status,
    d.attempt_count,
    d.subscription_count,
    d.provider_accepted_count,
    d.failed_count,
    d.error_code,
    d.created_at,
    d.attempted_at,
    d.completed_at
  from public.marketing_push_delivery_log d
  join public.admin_notifications n on n.id = d.notification_id
  where d.recipient_id = auth.uid()
  order by d.created_at desc
  limit p_limit;
end;
$$;

revoke all on function public.marketing_push_delivery_history(integer) from public, anon;
grant execute on function public.marketing_push_delivery_history(integer) to authenticated;
