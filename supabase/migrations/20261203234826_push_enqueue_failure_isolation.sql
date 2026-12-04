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

  insert into public.marketing_push_delivery_log (notification_id, recipient_id, status)
  values (new.id, new.recipient_id, 'queued')
  on conflict (notification_id, recipient_id) do nothing;

  if not found then
    return new;
  end if;

  if not exists (
    select 1 from public.marketing_push_subscriptions s where s.recipient_id = new.recipient_id
  ) then
    update public.marketing_push_delivery_log
       set status = 'not_subscribed', completed_at = now(), updated_at = now()
     where notification_id = new.id and recipient_id = new.recipient_id;
    return new;
  end if;

  select s.decrypted_secret into v_url
    from vault.decrypted_secrets s where s.name = 'busnet_marketing_events_url';
  select s.decrypted_secret into v_api_key
    from vault.decrypted_secrets s where s.name = 'busnet_marketing_events_apikey';
  select s.decrypted_secret into v_internal_token
    from vault.decrypted_secrets s where s.name = 'busnet_internal_push_token';

  if v_url is null
      or v_url !~ '^https://[a-z0-9-]+\.supabase\.co/functions/v1/marketing-events$'
      or v_api_key is null
      or char_length(v_api_key) > 512
      or v_internal_token is null
      or char_length(v_internal_token) < 32
      or char_length(v_internal_token) > 256 then
    update public.marketing_push_delivery_log
       set status = 'blocked', error_code = 'dispatcher_config_missing',
           completed_at = now(), updated_at = now()
     where notification_id = new.id and recipient_id = new.recipient_id;
    return new;
  end if;

  begin
    v_request_id := net.http_post(
      url := v_url,
      body := jsonb_build_object('type', 'dispatch_notification', 'notificationId', new.id),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', v_api_key,
        'x-busnet-internal-token', v_internal_token
      ),
      timeout_milliseconds := 5000
    );
  exception when others then
    raise warning 'BUSNET push enqueue failed (SQLSTATE %)', sqlstate;
    update public.marketing_push_delivery_log
       set status = 'failed', error_code = 'dispatcher_enqueue_failed',
           completed_at = now(), updated_at = now()
     where notification_id = new.id and recipient_id = new.recipient_id;
    return new;
  end;

  update public.marketing_push_delivery_log
     set dispatch_request_id = v_request_id, updated_at = now()
   where notification_id = new.id and recipient_id = new.recipient_id;

  return new;
end;
$$;
