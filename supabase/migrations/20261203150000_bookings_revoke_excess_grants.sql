-- Bookings are written only by edge functions (service_role) and SECURITY DEFINER RPCs.
-- Remove default Supabase table grants that RLS does not cover (notably TRUNCATE).
revoke all on public.bookings from anon;
revoke insert, update, delete, truncate, trigger, references on public.bookings from authenticated;
-- authenticated keeps SELECT, governed by the existing RLS policy.
