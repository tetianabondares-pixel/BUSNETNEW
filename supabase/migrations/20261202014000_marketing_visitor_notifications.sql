alter table public.admin_notifications
  drop constraint if exists admin_notifications_type_check;

alter table public.admin_notifications
  add constraint admin_notifications_type_check
  check (type in (
    'new_booking',
    'cancellation_request',
    'booking_status',
    'new_visitor'
  ));

create unique index if not exists admin_notifications_new_visitor_once_idx
  on public.admin_notifications (
    recipient_id,
    (metadata ->> 'marketing_session_id')
  )
  where type = 'new_visitor';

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
    and ap.role in ('super_admin', 'admin')
  on conflict do nothing;

  return new;
end;
$$;

revoke all on function public.notify_admins_marketing_visitor() from public, anon, authenticated;

drop trigger if exists notify_admins_marketing_visitor on public.marketing_sessions;
create trigger notify_admins_marketing_visitor
  after insert on public.marketing_sessions
  for each row execute function public.notify_admins_marketing_visitor();

do $$
begin
  if not exists (
    select 1
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'admin_notifications'
  ) then
    execute 'alter publication supabase_realtime add table public.admin_notifications';
  end if;
end;
$$;
