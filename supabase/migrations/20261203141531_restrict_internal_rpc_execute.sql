revoke execute on function public.admin_last_catalog_sync() from public, anon;
revoke execute on function public.admin_list_support_agents() from public, anon;
revoke execute on function public.admin_request_booking_cancellation(uuid, text) from public, anon;
revoke execute on function public.admin_review_cancellation(uuid, text, text, uuid) from public, anon;
revoke execute on function public.admin_search_passengers(text, text, integer, integer) from public, anon;
revoke execute on function public.admin_update_booking_passenger(uuid, text, text, text) from public, anon;
revoke execute on function public.mark_admin_notification_read(uuid) from public, anon;
revoke execute on function public.swap_popular_route_order(uuid, uuid) from public, anon;
revoke execute on function public.save_passenger_interaction(uuid, boolean, integer, text) from public, anon;

grant execute on function public.admin_last_catalog_sync() to authenticated;
grant execute on function public.admin_list_support_agents() to authenticated;
grant execute on function public.admin_request_booking_cancellation(uuid, text) to authenticated;
grant execute on function public.admin_review_cancellation(uuid, text, text, uuid) to authenticated;
grant execute on function public.admin_search_passengers(text, text, integer, integer) to authenticated;
grant execute on function public.admin_update_booking_passenger(uuid, text, text, text) to authenticated;
grant execute on function public.mark_admin_notification_read(uuid) to authenticated;
grant execute on function public.swap_popular_route_order(uuid, uuid) to authenticated;
grant execute on function public.save_passenger_interaction(uuid, boolean, integer, text) to authenticated;

revoke all on function public.audit_admin_content_change() from public, anon, authenticated;
revoke all on function public.audit_admin_setting_change() from public, anon, authenticated;
revoke all on function public.audit_location_localization_change() from public, anon, authenticated;
revoke all on function public.marketing_record_booking_cancellation() from public, anon, authenticated;
revoke all on function public.notify_admins_new_booking() from public, anon, authenticated;
