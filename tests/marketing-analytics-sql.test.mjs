import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationUrl = new URL("../supabase/migrations/20261201234644_marketing_analytics.sql", import.meta.url);
const visitorNotificationsMigrationUrl = new URL("../supabase/migrations/20261202014000_marketing_visitor_notifications.sql", import.meta.url);
const analyticsSessionId = "123e4567-e89b-12d3-a456-426614174001";
const fromLocationId = "123e4567-e89b-12d3-a456-426614174002";
const toLocationId = "123e4567-e89b-12d3-a456-426614174003";
const routeId = "123e4567-e89b-12d3-a456-426614174004";
const tripId = "123e4567-e89b-12d3-a456-426614174005";
const bookingId = "123e4567-e89b-12d3-a456-426614174006";
const analystId = "123e4567-e89b-12d3-a456-426614174007";
const adminId = "123e4567-e89b-12d3-a456-426614174013";
const advertisingOnlySessionId = "123e4567-e89b-12d3-a456-426614174014";

test("marketing analytics requires consent, records real booking state and protects reports", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create publication supabase_realtime;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create table public.admin_notifications(
        id uuid primary key default gen_random_uuid(),
        recipient_id uuid not null references auth.users(id) on delete cascade,
        type text not null check (type in ('new_booking', 'cancellation_request', 'booking_status')),
        booking_id uuid,
        passenger_id uuid,
        title text not null,
        message text not null,
        metadata jsonb not null default '{}'::jsonb,
        read_at timestamptz,
        created_at timestamptz not null default now()
      );
      create table public.admin_profiles(
        user_id uuid primary key,
        role text not null,
        active boolean not null default true
      );
      create function public.has_admin_role(p_roles text[]) returns boolean
      language sql stable as $$
        select exists (
          select 1 from public.admin_profiles
           where user_id = auth.uid()
             and active
             and role = any(p_roles)
        )
      $$;
      create table public.locations(id uuid primary key);
      create table public.routes(
        id uuid primary key,
        from_location_id uuid not null references public.locations(id),
        to_location_id uuid not null references public.locations(id)
      );
      create table public.trips(id uuid primary key, route_id uuid not null references public.routes(id));
      create table public.bookings(
        id uuid primary key,
        status text not null,
        trip_id uuid not null references public.trips(id),
        confirmed_at timestamptz,
        created_at timestamptz not null default now()
      );
      insert into public.locations values
        ('${fromLocationId}'),
        ('${toLocationId}');
      insert into public.routes values ('${routeId}', '${fromLocationId}', '${toLocationId}');
      insert into public.trips values ('${tripId}', '${routeId}');
      insert into public.bookings(id, status, trip_id)
        values ('${bookingId}', 'pending', '${tripId}');
      insert into auth.users values ('${analystId}'), ('${adminId}');
      insert into public.admin_profiles(user_id, role)
        values ('${analystId}', 'marketing_analyst'), ('${adminId}', 'admin');
    `);
    await db.exec(await readFile(migrationUrl, "utf8"));
    await db.exec(await readFile(visitorNotificationsMigrationUrl, "utf8"));

    const permissions = await db.query(`
      select
        has_table_privilege('anon', 'public.marketing_events', 'INSERT') as anon_can_insert,
        has_function_privilege('anon', 'public.marketing_record_consent(uuid,boolean,boolean,text,text,text,text,text,text,text)', 'EXECUTE') as anon_can_record_consent,
        has_function_privilege('anon', 'public.marketing_record_event(uuid,uuid,text,text,uuid,uuid,integer,text)', 'EXECUTE') as anon_can_record_event,
        has_function_privilege('anon', 'public.marketing_dashboard_report(timestamptz,timestamptz)', 'EXECUTE') as anon_can_read_report,
        has_function_privilege('authenticated', 'public.marketing_dashboard_report(timestamptz,timestamptz)', 'EXECUTE') as auth_can_read_report,
        has_function_privilege('service_role', 'public.marketing_record_booking_event(uuid)', 'EXECUTE') as service_can_record_booking,
        has_table_privilege('service_role', 'public.marketing_sessions', 'SELECT') as service_can_lookup_session
    `);
    assert.deepEqual(permissions.rows[0], {
      anon_can_insert: false,
      anon_can_record_consent: true,
      anon_can_record_event: true,
      anon_can_read_report: false,
      auth_can_read_report: true,
      service_can_record_booking: true,
      service_can_lookup_session: true,
    });

    await db.exec("set role anon");
    assert.equal((await db.query(`
      select public.marketing_record_consent(
        '${analyticsSessionId}', true, true, 'policy-v1', 'facebook', 'social', 'summer', null, 'fb-click-1', null
      ) result
    `)).rows[0].result, true);
    await db.exec("reset role");
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.admin_notifications
       where recipient_id = '${adminId}' and type = 'new_visitor'
    `)).rows[0].count, 1);
    await db.exec("set role anon");
    assert.equal((await db.query(`
      select public.marketing_record_consent(
        '${advertisingOnlySessionId}', false, true, 'policy-v1'
      ) result
    `)).rows[0].result, true);
    await db.exec("reset role");
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.admin_notifications
       where recipient_id = '${adminId}' and type = 'new_visitor'
    `)).rows[0].count, 1);
    await db.exec("set role anon");
    const pageEventId = "123e4567-e89b-12d3-a456-426614174008";
    assert.equal((await db.query(`
      select public.marketing_record_event(
        '${pageEventId}', '${analyticsSessionId}', 'page_view', '/', null, null, null, null
      ) result
    `)).rows[0].result, true);
    assert.equal((await db.query(`
      select public.marketing_record_event(
        '${pageEventId}', '${analyticsSessionId}', 'page_view', '/', null, null, null, null
      ) result
    `)).rows[0].result, false);
    assert.equal((await db.query(`
      select public.marketing_record_event(
        '123e4567-e89b-12d3-a456-426614174011', '${analyticsSessionId}',
        'booking_form_interaction', '/booking', null, null, null, null
      ) result
    `)).rows[0].result, true);
    await assert.rejects(db.query(`
      select public.marketing_record_event(
        '123e4567-e89b-12d3-a456-426614174012', '${analyticsSessionId}',
        'booking_form_interaction', null, null, null, null, null
      ) result
    `), /invalid marketing event properties/);
    await assert.rejects(db.query(`
      select public.marketing_record_event(
        '123e4567-e89b-12d3-a456-426614174009', '${analyticsSessionId}',
        'booking_created', null, null, null, null, null
      ) result
    `), /invalid marketing event/);
    await assert.rejects(
      db.query(`insert into public.marketing_events(event_id, session_id, event_name)
        values ('123e4567-e89b-12d3-a456-426614174010', '${analyticsSessionId}', 'page_view')`),
      /permission denied/,
    );
    await assert.rejects(
      db.query(`select * from public.marketing_dashboard_report(now() - interval '1 day', now())`),
      /permission denied/,
    );
    await db.exec("reset role");

    await db.exec(`update public.bookings set marketing_session_id = '${analyticsSessionId}' where id = '${bookingId}'`);
    await db.exec("set role service_role");
    const recordedBookingEvent = (await db.query(`
      select public.marketing_record_booking_event('${bookingId}') result
    `)).rows[0].result;
    assert.match(recordedBookingEvent, /^[0-9a-f-]{36}$/i);
    assert.equal((await db.query(`
      select public.marketing_record_booking_event('${bookingId}') result
    `)).rows[0].result, recordedBookingEvent);
    await db.exec("reset role");

    await db.exec(`
      update public.bookings set status = 'cancelled' where id = '${bookingId}';
      select set_config('request.jwt.claim.sub', '${analystId}', false);
      set role authenticated;
    `);
    const report = await db.query(`
      select public.marketing_dashboard_report(now() - interval '1 day', now() + interval '1 day') report
    `);
    await db.exec("reset role");
    assert.equal(report.rows[0].report.metrics.attributedBookings, 1);
    assert.equal(report.rows[0].report.metrics.bookingCreated, 1);
    assert.equal(report.rows[0].report.metrics.bookingCancelled, 1);
    assert.equal(report.rows[0].report.metrics.bookingFormInteractions, 1);
    assert.equal(report.rows[0].report.metrics.adSpend, null);
    assert.equal(report.rows[0].report.adSpendState, "not_connected");
    assert.equal(report.rows[0].report.sources[0].source, "facebook");

    await db.exec("set role anon");
    assert.equal((await db.query(`
      select public.marketing_record_consent(
        '${analyticsSessionId}', false, false, 'policy-v1'
      ) result
    `)).rows[0].result, true);
    await db.exec("reset role");
    const cleanup = await db.query(`
      select
        (select count(*) from public.marketing_events where session_id = '${analyticsSessionId}') as events_left,
        (select marketing_session_id from public.bookings where id = '${bookingId}') as booking_session
    `);
    assert.equal(cleanup.rows[0].events_left, 0);
    assert.equal(cleanup.rows[0].booking_session, null);
    await db.exec("set role anon");
    assert.equal((await db.query(`
      select public.marketing_record_consent(
        '${analyticsSessionId}', true, false, 'policy-v1'
      ) result
    `)).rows[0].result, true);
    await db.exec("reset role");
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.admin_notifications
       where recipient_id = '${adminId}' and type = 'new_visitor'
    `)).rows[0].count, 1);
  } finally {
    await db.close();
  }
});
