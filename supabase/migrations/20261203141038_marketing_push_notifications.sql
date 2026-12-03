create table public.marketing_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh_key text not null,
  auth_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (recipient_id, endpoint),
  check (char_length(endpoint) between 9 and 2048 and endpoint ~ '^https://[^[:space:]]+$'),
  check (p256dh_key ~ '^[A-Za-z0-9_-]{80,200}={0,2}$'),
  check (auth_key ~ '^[A-Za-z0-9_-]{16,64}={0,2}$')
);

alter table public.marketing_push_subscriptions enable row level security;
revoke all on public.marketing_push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.marketing_push_subscriptions to service_role;

create table public.marketing_push_dispatches (
  recipient_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null references public.marketing_sessions(session_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (recipient_id, session_id)
);

create table public.marketing_push_rate_limits (
  recipient_id uuid primary key references auth.users(id) on delete cascade,
  last_sent_at timestamptz not null
);

alter table public.marketing_push_dispatches enable row level security;
alter table public.marketing_push_rate_limits enable row level security;
revoke all on public.marketing_push_dispatches from public, anon, authenticated;
revoke all on public.marketing_push_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on public.marketing_push_dispatches to service_role;
grant select, insert, update, delete on public.marketing_push_rate_limits to service_role;

create function public.save_marketing_push_subscription(
  p_endpoint text,
  p_p256dh_key text,
  p_auth_key text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_recipient_id uuid := auth.uid();
begin
  if v_recipient_id is null
      or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'marketing_analyst']), false) then
    raise exception 'authorization denied' using errcode = '42501';
  end if;
  if p_endpoint is null
      or char_length(p_endpoint) not between 9 and 2048
      or p_endpoint !~ '^https://[^[:space:]]+$'
      or p_p256dh_key is null
      or p_p256dh_key !~ '^[A-Za-z0-9_-]{80,200}={0,2}$'
      or p_auth_key is null
      or p_auth_key !~ '^[A-Za-z0-9_-]{16,64}={0,2}$' then
    raise exception 'invalid push subscription' using errcode = '22023';
  end if;

  insert into public.marketing_push_subscriptions (
    recipient_id, endpoint, p256dh_key, auth_key
  ) values (
    v_recipient_id, p_endpoint, p_p256dh_key, p_auth_key
  )
  on conflict (recipient_id, endpoint) do update set
    p256dh_key = excluded.p256dh_key,
    auth_key = excluded.auth_key,
    updated_at = now();

  return true;
end;
$$;

revoke all on function public.save_marketing_push_subscription(text, text, text)
  from public, anon;
grant execute on function public.save_marketing_push_subscription(text, text, text)
  to authenticated;

create function public.delete_marketing_push_subscription(p_endpoint text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then
    raise exception 'authorization denied' using errcode = '42501';
  end if;
  if p_endpoint is null or char_length(p_endpoint) > 2048 then
    raise exception 'invalid push subscription' using errcode = '22023';
  end if;

  delete from public.marketing_push_subscriptions
   where recipient_id = auth.uid()
     and endpoint = p_endpoint;
  return found;
end;
$$;

revoke all on function public.delete_marketing_push_subscription(text)
  from public, anon;
grant execute on function public.delete_marketing_push_subscription(text)
  to authenticated;

create function public.claim_marketing_visitor_push(
  p_recipient_id uuid,
  p_session_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_recipient_id is null or p_session_id is null
      or not exists (
        select 1
          from public.marketing_sessions s
          join public.admin_profiles ap
            on ap.user_id = p_recipient_id
           and ap.active
           and ap.role in ('super_admin', 'admin', 'marketing_analyst')
          join public.admin_notifications n
            on n.recipient_id = ap.user_id
           and n.type = 'new_visitor'
           and n.metadata ->> 'marketing_session_id' = p_session_id::text
         where s.session_id = p_session_id
           and s.analytics_consent
      ) then
    return false;
  end if;

  insert into public.marketing_push_dispatches (recipient_id, session_id)
  values (p_recipient_id, p_session_id)
  on conflict do nothing;
  if not found then
    return false;
  end if;

  insert into public.marketing_push_rate_limits (recipient_id, last_sent_at)
  values (p_recipient_id, now())
  on conflict (recipient_id) do update
    set last_sent_at = excluded.last_sent_at
    where public.marketing_push_rate_limits.last_sent_at <= excluded.last_sent_at - interval '5 minutes';
  return found;
end;
$$;

revoke all on function public.claim_marketing_visitor_push(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.claim_marketing_visitor_push(uuid, uuid)
  to service_role;

create or replace function public.notify_admins_marketing_visitor()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not new.analytics_consent then
    return new;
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
    'new_visitor',
    'Новий відвідувач на сайті',
    'Нова анонімна сесія згодилася на аналітичні cookies.',
    jsonb_build_object('marketing_session_id', new.session_id::text)
  from public.admin_profiles ap
  where ap.active = true
    and ap.role in ('super_admin', 'admin', 'marketing_analyst')
  on conflict do nothing;

  return new;
end;
$$;

alter table public.admin_notifications enable row level security;

drop policy if exists "admin notifications own read" on public.admin_notifications;
create policy "admin notifications own read"
  on public.admin_notifications
  for select to authenticated
  using (
    recipient_id = auth.uid()
    and (
      public.has_admin_role(array['super_admin', 'admin', 'support'])
      or (
        type = 'new_visitor'
        and public.has_admin_role(array['marketing_analyst'])
      )
    )
  );

drop policy if exists "admin notifications own update" on public.admin_notifications;
create policy "admin notifications own update"
  on public.admin_notifications
  for update to authenticated
  using (
    recipient_id = auth.uid()
    and (
      public.has_admin_role(array['super_admin', 'admin', 'support'])
      or (
        type = 'new_visitor'
        and public.has_admin_role(array['marketing_analyst'])
      )
    )
  )
  with check (
    recipient_id = auth.uid()
    and (
      public.has_admin_role(array['super_admin', 'admin', 'support'])
      or (
        type = 'new_visitor'
        and public.has_admin_role(array['marketing_analyst'])
      )
    )
  );

create or replace function public.mark_admin_notification_read(p_notification_id uuid)
returns table (notification_id uuid, read_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_read_at timestamptz;
begin
  if not (
    coalesce(public.has_admin_role(array['super_admin', 'admin', 'support']), false)
    or (
      coalesce(public.has_admin_role(array['marketing_analyst']), false)
      and exists (
        select 1
          from public.admin_notifications n
         where n.id = p_notification_id
           and n.recipient_id = auth.uid()
           and n.type = 'new_visitor'
      )
    )
  ) then
    raise exception 'authorization denied';
  end if;

  update public.admin_notifications n
     set read_at = coalesce(n.read_at, now())
   where n.id = p_notification_id
     and n.recipient_id = auth.uid()
  returning n.read_at into v_read_at;

  if not found then
    raise exception 'notification not found';
  end if;

  return query select p_notification_id, v_read_at;
end;
$$;

revoke all on function public.mark_admin_notification_read(uuid) from public;
grant execute on function public.mark_admin_notification_read(uuid) to authenticated;
