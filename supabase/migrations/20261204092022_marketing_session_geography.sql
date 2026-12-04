create table public.marketing_session_geography (
  session_id uuid primary key references public.marketing_sessions(session_id) on delete cascade,
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  city text check (city is null or (char_length(city) between 1 and 100 and city !~ '[[:cntrl:]]')),
  check (country is not null or city is not null)
);

alter table public.marketing_session_geography enable row level security;
revoke all on public.marketing_session_geography from public, anon, authenticated;

create function public.cap_marketing_session_retention()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  new.expires_at := least(new.expires_at, new.first_seen_at + interval '30 days');
  return new;
end;
$$;

revoke all on function public.cap_marketing_session_retention() from public, anon, authenticated;
create trigger cap_marketing_session_retention
  before insert or update of expires_at, first_seen_at on public.marketing_sessions
  for each row execute function public.cap_marketing_session_retention();

update public.marketing_sessions
set expires_at = least(expires_at, first_seen_at + interval '30 days');

create function public.remove_marketing_geography_on_withdrawal()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if not new.analytics_consent or new.consent_version <> old.consent_version then
    delete from public.marketing_session_geography where session_id = new.session_id;
  end if;
  return new;
end;
$$;

revoke all on function public.remove_marketing_geography_on_withdrawal() from public, anon, authenticated;
create trigger remove_marketing_geography_on_withdrawal
  after update of analytics_consent, consent_version on public.marketing_sessions
  for each row execute function public.remove_marketing_geography_on_withdrawal();

create function public.marketing_record_geography(
  p_session_id uuid, p_consent_version text, p_country text, p_city text
)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if p_session_id is null or p_consent_version is null or char_length(p_consent_version) > 64
     or (p_country is not null and p_country !~ '^[A-Z]{2}$')
     or (p_city is not null and (char_length(p_city) not between 1 and 100 or p_city ~ '[[:cntrl:]]'))
     or (p_city is null and p_country is null) then
    raise exception 'invalid geography' using errcode = '22023';
  end if;

  perform 1 from public.marketing_sessions
   where session_id = p_session_id and analytics_consent and expires_at > now()
     and consent_version = p_consent_version
   for update;
  if not found then return false; end if;

  insert into public.marketing_session_geography(session_id, country, city)
  values (p_session_id, p_country, p_city)
  on conflict (session_id) do nothing;
  return true;
end;
$$;

revoke all on function public.marketing_record_geography(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.marketing_record_geography(uuid, text, text, text) to service_role;

create function public.marketing_visitor_geography(p_session_id uuid)
returns table (country text, city text)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if not public.has_marketing_access() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return query
    select g.country, g.city from public.marketing_sessions s
    join public.marketing_session_geography g on g.session_id = s.session_id
    where s.session_id = p_session_id and s.analytics_consent and s.expires_at > now();
end;
$$;
revoke all on function public.marketing_visitor_geography(uuid) from public, anon;
grant execute on function public.marketing_visitor_geography(uuid) to authenticated;

create function public.marketing_geography_report(p_from timestamptz, p_to timestamptz)
returns table (country text, city text, sessions bigint)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if not public.has_marketing_access() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from >= p_to or p_to - p_from > interval '93 days' then
    raise exception 'invalid marketing report period' using errcode = '22023';
  end if;
  return query
    select g.country, g.city, count(distinct e.session_id)
    from public.marketing_events e
    join public.marketing_sessions s on s.session_id = e.session_id
    left join public.marketing_session_geography g on g.session_id = s.session_id
    where e.created_at >= p_from and e.created_at < p_to and e.event_name = 'page_view'
      and s.analytics_consent and s.expires_at > now()
    group by g.country, g.city
    order by count(distinct e.session_id) desc, g.country, g.city;
end;
$$;
revoke all on function public.marketing_geography_report(timestamptz, timestamptz) from public, anon;
grant execute on function public.marketing_geography_report(timestamptz, timestamptz) to authenticated;

create extension if not exists pg_cron with schema pg_catalog;

select cron.unschedule(jobid)
from cron.job
where jobname = 'busnet-marketing-retention';

select cron.schedule(
  'busnet-marketing-retention',
  '*/5 * * * *',
  'select public.cleanup_expired_marketing_sessions();'
);
