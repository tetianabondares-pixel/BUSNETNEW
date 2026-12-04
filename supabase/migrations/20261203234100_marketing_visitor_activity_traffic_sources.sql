alter table public.marketing_sessions
  add column referrer_host text,
  add column device_type text,
  add column first_seen_at timestamptz not null default now(),
  add column last_seen_at timestamptz not null default now(),
  add constraint marketing_sessions_referrer_host_check
    check (
      referrer_host is null
      or (
        char_length(referrer_host) between 1 and 253
        and referrer_host = lower(referrer_host)
        and referrer_host ~ '^[a-z0-9][a-z0-9.-]*[a-z0-9]$'
        and position('..' in referrer_host) = 0
      )
    ),
  add constraint marketing_sessions_device_type_check
    check (device_type is null or device_type in ('mobile', 'tablet', 'desktop', 'unknown'));

update public.marketing_sessions s
   set first_seen_at = s.consented_at,
       last_seen_at = coalesce(
         (select max(e.created_at) from public.marketing_events e where e.session_id = s.session_id),
         s.consented_at
       );

alter table public.admin_notifications
  add column dismissed_at timestamptz;

create index admin_notifications_visible_recipient_created_idx
  on public.admin_notifications (recipient_id, created_at desc)
  where dismissed_at is null;

drop function public.marketing_record_consent(
  uuid, boolean, boolean, text, text, text, text, text, text, text
);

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
  p_gclid text default null,
  p_referrer_host text default null,
  p_device_type text default null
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
      or char_length(coalesce(p_gclid, '')) > 512
      or char_length(coalesce(p_referrer_host, '')) > 253
      or (p_referrer_host is not null and (
        p_referrer_host <> lower(btrim(p_referrer_host))
        or p_referrer_host !~ '^[a-z0-9][a-z0-9.-]*[a-z0-9]$'
        or position('..' in p_referrer_host) > 0
      ))
      or (p_device_type is not null and p_device_type not in ('mobile', 'tablet', 'desktop', 'unknown')) then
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
    referrer_host,
    device_type,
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
    case when p_analytics_consent then nullif(btrim(p_referrer_host), '') end,
    case when p_analytics_consent then p_device_type end,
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
    referrer_host = case
      when excluded.analytics_consent then coalesce(marketing_sessions.referrer_host, excluded.referrer_host)
      else null
    end,
    device_type = case
      when excluded.analytics_consent then coalesce(marketing_sessions.device_type, excluded.device_type)
      else null
    end,
    consented_at = now(),
    expires_at = now() + interval '30 days';

  if not p_analytics_consent then
    delete from public.marketing_events where session_id = p_session_id;
    update public.bookings
       set marketing_session_id = null
     where marketing_session_id = p_session_id;
    delete from public.admin_notifications
     where type = 'new_visitor'
       and metadata ->> 'marketing_session_id' = p_session_id::text;
  end if;

  return true;
end;
$$;

revoke all on function public.marketing_record_consent(
  uuid, boolean, boolean, text, text, text, text, text, text, text, text, text
) from public, authenticated;
grant execute on function public.marketing_record_consent(
  uuid, boolean, boolean, text, text, text, text, text, text, text, text, text
) to anon;

create function public.touch_marketing_session_activity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.marketing_sessions
     set last_seen_at = greatest(last_seen_at, new.created_at)
   where session_id = new.session_id;
  return new;
end;
$$;

revoke all on function public.touch_marketing_session_activity() from public, anon, authenticated;
create trigger touch_marketing_session_activity
  after insert on public.marketing_events
  for each row execute function public.touch_marketing_session_activity();

create function public.remove_marketing_session_notifications()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  delete from public.admin_notifications
   where type = 'new_visitor'
     and metadata ->> 'marketing_session_id' = old.session_id::text;
  return old;
end;
$$;

revoke all on function public.remove_marketing_session_notifications() from public, anon, authenticated;
create trigger remove_marketing_session_notifications
  after delete on public.marketing_sessions
  for each row execute function public.remove_marketing_session_notifications();

create function public.marketing_visitor_activity(p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_session public.marketing_sessions%rowtype;
  v_events jsonb;
  v_event_count integer;
begin
  if not public.has_marketing_access() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select *
    into v_session
    from public.marketing_sessions
   where session_id = p_session_id
     and analytics_consent
     and expires_at > now();
  if not found then
    raise exception 'visitor session not found or expired' using errcode = 'P0002';
  end if;

  select count(*)::integer
    into v_event_count
    from public.marketing_events
   where session_id = p_session_id;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'eventName', event_name,
      'pagePath', page_path,
      'fromLocation', from_location,
      'toLocation', to_location,
      'resultCount', result_count,
      'createdAt', created_at
    ) order by created_at
  ), '[]'::jsonb)
    into v_events
    from (
      select
        e.event_name,
        e.page_path,
        lf.name_uk as from_location,
        lt.name_uk as to_location,
        e.result_count,
        e.created_at
      from public.marketing_events e
      left join public.locations lf on lf.id = e.from_location_id
      left join public.locations lt on lt.id = e.to_location_id
      where e.session_id = p_session_id
      order by e.created_at desc
      limit 100
    ) activity;

  return jsonb_build_object(
    'session', jsonb_build_object(
      'firstSeenAt', v_session.first_seen_at,
      'lastActivityAt', v_session.last_seen_at,
      'deviceType', v_session.device_type,
      'utmSource', v_session.utm_source,
      'utmMedium', v_session.utm_medium,
      'utmCampaign', v_session.utm_campaign,
      'referrerHost', v_session.referrer_host,
      'eventCount', v_event_count
    ),
    'events', v_events
  );
end;
$$;

revoke all on function public.marketing_visitor_activity(uuid) from public, anon;
grant execute on function public.marketing_visitor_activity(uuid) to authenticated;

create function public.marketing_traffic_sources(
  p_from timestamptz,
  p_to timestamptz
)
returns table (
  source text,
  medium text,
  campaign text,
  sessions bigint,
  bookings bigint
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.has_marketing_access() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_from is null or p_to is null
      or p_from >= p_to
      or p_to - p_from > interval '93 days' then
    raise exception 'invalid marketing report period' using errcode = '22023';
  end if;

  return query
    select
      coalesce(nullif(s.utm_source, ''), nullif(s.referrer_host, ''), 'direct')::text as source,
      coalesce(
        nullif(s.utm_medium, ''),
        case when s.referrer_host is not null then 'referral' else 'unattributed' end
      )::text as medium,
      s.utm_campaign::text as campaign,
      count(distinct e.session_id) as sessions,
      count(*) filter (where e.event_name = 'booking_created') as bookings
    from public.marketing_events e
    join public.marketing_sessions s on s.session_id = e.session_id
    where e.created_at >= p_from
      and e.created_at < p_to
      and e.event_name in ('page_view', 'booking_created')
      and s.analytics_consent
      and s.expires_at > now()
    group by 1, 2, 3
    order by count(distinct e.session_id) desc, 1;
end;
$$;

revoke all on function public.marketing_traffic_sources(timestamptz, timestamptz)
  from public, anon;
grant execute on function public.marketing_traffic_sources(timestamptz, timestamptz)
  to authenticated;

create function public.dismiss_admin_notification(p_notification_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null
      or not (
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
    raise exception 'authorization denied' using errcode = '42501';
  end if;

  update public.admin_notifications
     set dismissed_at = coalesce(dismissed_at, now())
   where id = p_notification_id
     and recipient_id = auth.uid();
  if not found then
    raise exception 'notification not found';
  end if;
  return true;
end;
$$;

revoke all on function public.dismiss_admin_notification(uuid) from public, anon;
grant execute on function public.dismiss_admin_notification(uuid) to authenticated;

create function public.cleanup_expired_marketing_sessions()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_deleted integer;
begin
  delete from public.marketing_sessions where expires_at <= now();
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.cleanup_expired_marketing_sessions() from public, anon, authenticated;
grant execute on function public.cleanup_expired_marketing_sessions() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $unschedule$
      select cron.unschedule(jobid)
        from cron.job
       where jobname = 'busnet-marketing-retention'
    $unschedule$;
    execute $schedule$
      select cron.schedule(
        'busnet-marketing-retention',
        '17 3 * * *',
        'select public.cleanup_expired_marketing_sessions();'
      )
    $schedule$;
  else
    raise notice 'pg_cron is not enabled; schedule public.cleanup_expired_marketing_sessions before production rollout';
  end if;
end;
$$;
