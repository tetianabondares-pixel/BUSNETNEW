alter table public.provider_request_logs
  add column if not exists request_fingerprint text,
  add column if not exists response_fingerprint text;

create index if not exists provider_request_logs_requested_at_id_idx
  on public.provider_request_logs (requested_at desc, id desc);

create index if not exists provider_request_logs_status_requested_at_id_idx
  on public.provider_request_logs (status, requested_at desc, id desc);

create or replace function public.admin_last_catalog_sync()
returns timestamptz
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  last_sync timestamptz;
begin
  if not public.has_admin_role(array['super_admin', 'admin', 'provider_operator']) then
    raise exception using errcode = '42501', message = 'authorization denied';
  end if;

  select max(created_at)
  into last_sync
  from public.audit_logs
  where action = 'catalog_sync_completed'
    and target_type = 'catalog';

  return last_sync;
end;
$$;

revoke all on function public.admin_last_catalog_sync() from public;
grant execute on function public.admin_last_catalog_sync() to authenticated;
