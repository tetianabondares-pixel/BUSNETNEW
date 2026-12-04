create or replace function public.notify_admins_booking_status_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_status_labels jsonb := '{
    "pending": "очікує підтвердження",
    "confirmed": "підтверджено",
    "cancelled": "скасовано",
    "expired": "термін дії минув",
    "refunded": "повернуто"
  }'::jsonb;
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
    format(
      'Бронювання %s: %s → %s.',
      new.booking_number,
      coalesce(v_status_labels ->> old.status, old.status),
      coalesce(v_status_labels ->> new.status, new.status)
    ),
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
