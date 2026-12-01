alter table public.admin_profiles
  drop constraint if exists admin_profiles_role_check;

alter table public.admin_profiles
  add constraint admin_profiles_role_check
  check (role in (
    'super_admin',
    'admin',
    'content_manager',
    'support',
    'provider_operator',
    'marketing_analyst'
  ));

create table public.marketing_sessions (
  session_id uuid primary key,
  analytics_consent boolean not null default false,
  advertising_consent boolean not null default false,
  consent_version text not null,
  utm_source varchar(120),
  utm_medium varchar(120),
  utm_campaign varchar(160),
  utm_content varchar(160),
  fbclid varchar(512),
  gclid varchar(512),
  consented_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  check (analytics_consent or advertising_consent)
);

create table public.marketing_events (
  id bigint generated always as identity primary key,
  event_id uuid not null unique,
  session_id uuid not null references public.marketing_sessions(session_id) on delete cascade,
  event_name text not null check (event_name in (
    'page_view',
    'search_submitted',
    'search_results_viewed',
    'route_viewed',
    'booking_started',
    'booking_form_interaction',
    'booking_error',
    'booking_created',
    'booking_cancelled',
    'payment_confirmed'
  )),
  page_path varchar(200),
  from_location_id uuid references public.locations(id) on delete set null,
  to_location_id uuid references public.locations(id) on delete set null,
  result_count integer check (result_count between 0 and 1000),
  error_code varchar(64),
  source_event_key varchar(160) unique,
  created_at timestamptz not null default now(),
  check (
    (page_path is null or (
      left(page_path, 1) = '/'
      and position('?' in page_path) = 0
      and position('#' in page_path) = 0
      and (
        page_path in ('/', '/en', '/it', '/booking', '/blog', '/blog/uk', '/blog/en', '/blog/it')
        or page_path ~ '^/blog/(uk|en|it)/[[:alnum:]%._~-]{1,200}$'
      )
    ))
  ),
  check ((from_location_id is null) = (to_location_id is null))
);

create index marketing_events_name_created_idx
  on public.marketing_events (event_name, created_at desc);
create index marketing_events_session_created_idx
  on public.marketing_events (session_id, created_at desc);

alter table public.marketing_sessions enable row level security;
alter table public.marketing_events enable row level security;
revoke all on public.marketing_sessions from public, anon, authenticated;
revoke all on public.marketing_events from public, anon, authenticated;
grant select on public.marketing_sessions to service_role;

alter table public.bookings
  add column marketing_session_id uuid
    references public.marketing_sessions(session_id) on delete set null,
  add column cancelled_at timestamptz;

create index bookings_marketing_session_idx
  on public.bookings (marketing_session_id)
  where marketing_session_id is not null;
create index bookings_cancelled_at_idx
  on public.bookings (cancelled_at)
  where cancelled_at is not null;

create function public.has_marketing_access()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null
    and public.has_admin_role(array['super_admin', 'admin', 'marketing_analyst']);
$$;

revoke all on function public.has_marketing_access() from public, anon;
grant execute on function public.has_marketing_access() to authenticated;

create function public.marketing_record_consent(
  p_session_id uuid,
  p_analytics_consent boolean,
  p_advertising_consent boolean,
  p_consent_version text,
  p_utm_source text default null,
  p_utm_medium text default null,
  p_utm_campaign text default null,
  p_utm_content text default null,
  p_fbclid text default null,
  p_gclid text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_session_id is null
      or p_analytics_consent is null
      or p_advertising_consent is null
      or p_consent_version is null
      or char_length(p_consent_version) not between 1 and 64
      or char_length(coalesce(p_utm_source, '')) > 120
      or char_length(coalesce(p_utm_medium, '')) > 120
      or char_length(coalesce(p_utm_campaign, '')) > 160
      or char_length(coalesce(p_utm_content, '')) > 160
      or char_length(coalesce(p_fbclid, '')) > 512
      or char_length(coalesce(p_gclid, '')) > 512 then
    raise exception 'invalid marketing consent' using errcode = '22023';
  end if;

  delete from public.marketing_sessions where expires_at <= now();

  if not p_analytics_consent and not p_advertising_consent then
    delete from public.marketing_sessions where session_id = p_session_id;
    return true;
  end if;

  insert into public.marketing_sessions (
    session_id,
    analytics_consent,
    advertising_consent,
    consent_version,
    utm_source,
    utm_medium,
    utm_campaign,
    utm_content,
    fbclid,
    gclid,
    expires_at
  ) values (
    p_session_id,
    p_analytics_consent,
    p_advertising_consent,
    p_consent_version,
    case when p_analytics_consent then nullif(btrim(p_utm_source), '') end,
    case when p_analytics_consent then nullif(btrim(p_utm_medium), '') end,
    case when p_analytics_consent then nullif(btrim(p_utm_campaign), '') end,
    case when p_analytics_consent then nullif(btrim(p_utm_content), '') end,
    case when p_advertising_consent then nullif(btrim(p_fbclid), '') end,
    case when p_advertising_consent then nullif(btrim(p_gclid), '') end,
    now() + interval '30 days'
  )
  on conflict (session_id) do update set
    analytics_consent = excluded.analytics_consent,
    advertising_consent = excluded.advertising_consent,
    consent_version = excluded.consent_version,
    utm_source = case
      when excluded.analytics_consent then coalesce(marketing_sessions.utm_source, excluded.utm_source)
      else null
    end,
    utm_medium = case
      when excluded.analytics_consent then coalesce(marketing_sessions.utm_medium, excluded.utm_medium)
      else null
    end,
    utm_campaign = case
      when excluded.analytics_consent then coalesce(marketing_sessions.utm_campaign, excluded.utm_campaign)
      else null
    end,
    utm_content = case
      when excluded.analytics_consent then coalesce(marketing_sessions.utm_content, excluded.utm_content)
      else null
    end,
    fbclid = case
      when excluded.advertising_consent then coalesce(marketing_sessions.fbclid, excluded.fbclid)
      else null
    end,
    gclid = case
      when excluded.advertising_consent then coalesce(marketing_sessions.gclid, excluded.gclid)
      else null
    end,
    consented_at = now(),
    expires_at = now() + interval '30 days';

  if not p_analytics_consent then
    delete from public.marketing_events where session_id = p_session_id;
    update public.bookings
       set marketing_session_id = null
     where marketing_session_id = p_session_id;
  end if;

  return true;
end;
$$;

revoke all on function public.marketing_record_consent(
  uuid, boolean, boolean, text, text, text, text, text, text, text
) from public, authenticated;
grant execute on function public.marketing_record_consent(
  uuid, boolean, boolean, text, text, text, text, text, text, text
) to anon;

create function public.marketing_record_event(
  p_event_id uuid,
  p_session_id uuid,
  p_event_name text,
  p_page_path text default null,
  p_from_location_id uuid default null,
  p_to_location_id uuid default null,
  p_result_count integer default null,
  p_error_code text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inserted_id bigint;
  v_event_count integer;
begin
  if p_event_id is null
      or p_session_id is null
      or p_event_name is null
      or p_event_name not in (
        'page_view',
        'search_submitted',
        'search_results_viewed',
        'route_viewed',
        'booking_started',
        'booking_form_interaction',
        'booking_error'
      )
      or (p_page_path is not null and (
        char_length(p_page_path) > 200
        or left(p_page_path, 1) <> '/'
        or position('?' in p_page_path) > 0
        or position('#' in p_page_path) > 0
        or not (
          p_page_path in ('/', '/en', '/it', '/booking', '/blog', '/blog/uk', '/blog/en', '/blog/it')
          or p_page_path ~ '^/blog/(uk|en|it)/[[:alnum:]%._~-]{1,200}$'
        )
      ))
      or (p_from_location_id is null) <> (p_to_location_id is null)
      or (p_result_count is not null and (p_result_count < 0 or p_result_count > 1000))
      or (p_error_code is not null and p_error_code not in (
        'provider_unavailable', 'booking_failed', 'validation', 'network'
      )) then
    raise exception 'invalid marketing event' using errcode = '22023';
  end if;

  if (p_event_name = 'page_view' and (
        p_page_path is null or p_from_location_id is not null or p_result_count is not null
      ))
      or (p_event_name in ('search_submitted', 'route_viewed', 'booking_started')
        and (p_from_location_id is null or p_result_count is not null))
      or (p_event_name = 'search_results_viewed' and (
        p_from_location_id is null or p_result_count is null
      ))
      or (p_event_name = 'booking_form_interaction' and p_page_path is distinct from '/booking')
      or (p_event_name = 'booking_error' and p_error_code is null) then
    raise exception 'invalid marketing event properties' using errcode = '22023';
  end if;

  if not exists (
    select 1
      from public.marketing_sessions
     where session_id = p_session_id
       and analytics_consent
       and expires_at > now()
  ) then
    return false;
  end if;

  delete from public.marketing_sessions where expires_at <= now();

  select count(*) into v_event_count
    from public.marketing_events
   where session_id = p_session_id
     and created_at > now() - interval '1 hour';
  if v_event_count >= 100 then
    return false;
  end if;

  insert into public.marketing_events (
    event_id,
    session_id,
    event_name,
    page_path,
    from_location_id,
    to_location_id,
    result_count,
    error_code
  ) values (
    p_event_id,
    p_session_id,
    p_event_name,
    p_page_path,
    p_from_location_id,
    p_to_location_id,
    p_result_count,
    p_error_code
  )
  on conflict (event_id) do nothing
  returning id into v_inserted_id;

  return v_inserted_id is not null;
end;
$$;

revoke all on function public.marketing_record_event(
  uuid, uuid, text, text, uuid, uuid, integer, text
) from public, authenticated;
grant execute on function public.marketing_record_event(
  uuid, uuid, text, text, uuid, uuid, integer, text
) to anon;

create function public.marketing_record_booking_event(p_booking_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_booking record;
  v_event_name text;
  v_event_id uuid;
begin
  select b.id, b.status, b.marketing_session_id, r.from_location_id, r.to_location_id
    into v_booking
    from public.bookings b
    join public.trips t on t.id = b.trip_id
    join public.routes r on r.id = t.route_id
   where b.id = p_booking_id;

  if not found or v_booking.marketing_session_id is null then
    return null;
  end if;

  if v_booking.status <> 'pending'
      or not exists (
        select 1 from public.marketing_sessions s
         where s.session_id = v_booking.marketing_session_id
           and s.analytics_consent
           and s.expires_at > now()
      ) then
    return null;
  end if;

  v_event_name := 'booking_created';
  insert into public.marketing_events (
    event_id,
    session_id,
    event_name,
    from_location_id,
    to_location_id,
    source_event_key
  ) values (
    gen_random_uuid(),
    v_booking.marketing_session_id,
    v_event_name,
    v_booking.from_location_id,
    v_booking.to_location_id,
    'booking-created:' || p_booking_id::text
  )
  on conflict (source_event_key) do nothing
  returning event_id into v_event_id;

  if v_event_id is null then
    select event_id into v_event_id
      from public.marketing_events
     where source_event_key = 'booking-created:' || p_booking_id::text;
  end if;
  return v_event_id;
end;
$$;

revoke all on function public.marketing_record_booking_event(uuid) from public, anon, authenticated;
grant execute on function public.marketing_record_booking_event(uuid) to service_role;

create function public.marketing_record_booking_cancellation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status = 'cancelled' and old.status is distinct from new.status then
    new.cancelled_at := coalesce(new.cancelled_at, now());
    if new.marketing_session_id is not null
        and exists (
          select 1 from public.marketing_sessions s
           where s.session_id = new.marketing_session_id
             and s.analytics_consent
             and s.expires_at > now()
        ) then
      insert into public.marketing_events (
        event_id,
        session_id,
        event_name,
        source_event_key
      ) values (
        gen_random_uuid(),
        new.marketing_session_id,
        'booking_cancelled',
        'booking-cancelled:' || new.id::text
      )
      on conflict (source_event_key) do nothing;
    end if;
  end if;
  return new;
end;
$$;

create trigger record_marketing_booking_cancellation
  before update of status on public.bookings
  for each row
  execute function public.marketing_record_booking_cancellation();

create function public.marketing_dashboard_report(
  p_from timestamptz,
  p_to timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_metrics jsonb;
  v_funnel jsonb;
  v_sources jsonb;
  v_events jsonb;
begin
  if not public.has_marketing_access() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_from is null or p_to is null
      or p_from >= p_to
      or p_to - p_from > interval '93 days' then
    raise exception 'invalid marketing report period' using errcode = '22023';
  end if;

  delete from public.marketing_sessions where expires_at <= now();

  select jsonb_build_object(
    'visitors', count(distinct e.session_id) filter (where e.event_name = 'page_view'),
    'pageViews', count(*) filter (where e.event_name = 'page_view'),
    'searches', count(distinct e.session_id) filter (where e.event_name = 'search_submitted'),
    'resultsViewed', count(distinct e.session_id) filter (where e.event_name = 'search_results_viewed'),
    'tripViews', count(distinct e.session_id) filter (where e.event_name = 'route_viewed'),
    'bookingStarts', count(distinct e.session_id) filter (where e.event_name = 'booking_started'),
    'bookingFormInteractions', count(distinct e.session_id) filter (where e.event_name = 'booking_form_interaction'),
    'attributedBookings', count(*) filter (where e.event_name = 'booking_created'),
    'bookingErrors', count(*) filter (where e.event_name = 'booking_error'),
    'bookingCreated', (
      select count(*) from public.bookings b
       where b.created_at >= p_from and b.created_at < p_to
    ),
    'bookingConfirmed', (
      select count(*) from public.bookings b
       where b.confirmed_at >= p_from and b.confirmed_at < p_to
    ),
    'bookingCancelled', (
      select count(*) from public.bookings b
       where b.cancelled_at >= p_from and b.cancelled_at < p_to
    ),
    'adSpend', null,
    'costPerBooking', null
  ) into v_metrics
  from public.marketing_events e
  join public.marketing_sessions s on s.session_id = e.session_id
  where e.created_at >= p_from
    and e.created_at < p_to
    and s.analytics_consent
    and s.expires_at > now();

  select coalesce(jsonb_agg(jsonb_build_object('event', event_name, 'count', event_count)
    order by event_name), '[]'::jsonb)
    into v_events
    from (
      select event_name, count(*) as event_count
        from public.marketing_events
       where created_at >= p_from and created_at < p_to
       group by event_name
    ) counts;

  select coalesce(jsonb_agg(jsonb_build_object('stage', stage, 'sessions', sessions)
    order by step), '[]'::jsonb)
    into v_funnel
    from (
      select 1 as step, 'visitors'::text as stage,
             count(distinct session_id) as sessions
        from public.marketing_events
       where event_name = 'page_view' and created_at >= p_from and created_at < p_to
      union all
      select 2, 'searches', count(distinct session_id)
        from public.marketing_events
       where event_name = 'search_submitted' and created_at >= p_from and created_at < p_to
      union all
      select 3, 'results_viewed', count(distinct session_id)
        from public.marketing_events
       where event_name = 'search_results_viewed' and created_at >= p_from and created_at < p_to
      union all
      select 4, 'trip_views', count(distinct session_id)
        from public.marketing_events
       where event_name = 'route_viewed' and created_at >= p_from and created_at < p_to
      union all
      select 5, 'booking_starts', count(distinct session_id)
        from public.marketing_events
       where event_name = 'booking_started' and created_at >= p_from and created_at < p_to
      union all
      select 6, 'booking_form_interactions', count(distinct session_id)
        from public.marketing_events
       where event_name = 'booking_form_interaction' and created_at >= p_from and created_at < p_to
      union all
      select 7, 'attributed_bookings', count(distinct session_id)
        from public.marketing_events
       where event_name = 'booking_created' and created_at >= p_from and created_at < p_to
    ) stages;

  select coalesce(jsonb_agg(jsonb_build_object(
    'source', source,
    'medium', medium,
    'campaign', campaign,
    'sessions', sessions,
    'bookings', bookings
  ) order by sessions desc), '[]'::jsonb)
    into v_sources
    from (
      select
        coalesce(s.utm_source, 'direct') as source,
        coalesce(s.utm_medium, 'unattributed') as medium,
        s.utm_campaign as campaign,
        count(distinct e.session_id) as sessions,
        count(*) filter (where e.event_name = 'booking_created') as bookings
      from public.marketing_events e
      join public.marketing_sessions s on s.session_id = e.session_id
      where e.created_at >= p_from
        and e.created_at < p_to
        and e.event_name in ('page_view', 'booking_created')
      group by s.utm_source, s.utm_medium, s.utm_campaign
    ) source_rows;

  return jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'metrics', v_metrics,
    'funnel', v_funnel,
    'sources', v_sources,
    'events', v_events,
    'adSpendState', 'not_connected',
    'searchConsoleState', 'not_connected'
  );
end;
$$;

revoke all on function public.marketing_dashboard_report(timestamptz, timestamptz)
  from public, anon;
grant execute on function public.marketing_dashboard_report(timestamptz, timestamptz)
  to authenticated;
