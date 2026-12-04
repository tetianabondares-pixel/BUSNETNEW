import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationUrl = new URL("../supabase/migrations/20261201234644_marketing_analytics.sql", import.meta.url);
const visitorNotificationsMigrationUrl = new URL("../supabase/migrations/20261202014000_marketing_visitor_notifications.sql", import.meta.url);
const webPushMigrationUrl = new URL("../supabase/migrations/20261203141038_marketing_push_notifications.sql", import.meta.url);
const liveActivityMigrationUrl = new URL("../supabase/migrations/20261203234100_marketing_visitor_activity_traffic_sources.sql", import.meta.url);
const businessPushMigrationUrl = new URL("../supabase/migrations/20261203234645_admin_push_notifications_delivery_log.sql", import.meta.url);
const pushQueueIsolationMigrationUrl = new URL("../supabase/migrations/20261203234826_push_enqueue_failure_isolation.sql", import.meta.url);
const bookingStatusLabelsMigrationUrl = new URL("../supabase/migrations/20261204085926_localize_booking_status_notifications.sql", import.meta.url);
const geographyMigrationUrl = new URL("../supabase/migrations/20261204092022_marketing_session_geography.sql", import.meta.url);
const analyticsSessionId = "123e4567-e89b-12d3-a456-426614174001";
const fromLocationId = "123e4567-e89b-12d3-a456-426614174002";
const toLocationId = "123e4567-e89b-12d3-a456-426614174003";
const routeId = "123e4567-e89b-12d3-a456-426614174004";
const tripId = "123e4567-e89b-12d3-a456-426614174005";
const bookingId = "123e4567-e89b-12d3-a456-426614174006";
const analystId = "123e4567-e89b-12d3-a456-426614174007";
const adminId = "123e4567-e89b-12d3-a456-426614174013";
const passengerId = "123e4567-e89b-12d3-a456-426614174017";
const advertisingOnlySessionId = "123e4567-e89b-12d3-a456-426614174014";
const secondAnalyticsSessionId = "123e4567-e89b-12d3-a456-426614174015";
const thirdAnalyticsSessionId = "123e4567-e89b-12d3-a456-426614174016";

test("marketing analytics requires consent, records real booking state and protects reports", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create publication supabase_realtime;
      create schema auth;
      create table auth.users(
        id uuid primary key,
        email text,
        raw_user_meta_data jsonb not null default '{}'::jsonb
      );
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create schema vault;
      create table vault.decrypted_secrets(name text, decrypted_secret text);
      create schema net;
      create function net.http_post(
        url text,
        body jsonb default '{}'::jsonb,
        params jsonb default '{}'::jsonb,
        headers jsonb default '{"Content-Type":"application/json"}'::jsonb,
        timeout_milliseconds integer default 2000
      ) returns bigint language plpgsql as $$
      begin
        if current_setting('test.net_failure', true) = 'on' then
          raise exception 'simulated push queue failure';
        end if;
        return 1::bigint;
      end;
      $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;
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
      grant select on public.admin_notifications to authenticated;
      create function public.has_admin_role(p_roles text[]) returns boolean
      language sql stable security definer as $$
        select exists (
          select 1 from public.admin_profiles
           where user_id = auth.uid()
             and active
             and role = any(p_roles)
        )
      $$;
      create table public.locations(
        id uuid primary key,
        name_uk text not null,
        name_en text,
        name_it text
      );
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
        booking_number text not null default 'BUS-TEST',
        passenger_id uuid references auth.users(id),
        confirmed_at timestamptz,
        created_at timestamptz not null default now()
      );
      create table public.booking_passengers(
        id uuid primary key default gen_random_uuid(),
        booking_id uuid not null references public.bookings(id) on delete cascade
      );
      create table public.booking_cancellation_requests(
        id uuid primary key default gen_random_uuid(),
        booking_id uuid not null references public.bookings(id) on delete cascade,
        passenger_id uuid not null references auth.users(id) on delete cascade,
        reason text,
        status text not null default 'new',
        created_at timestamptz not null default now()
      );
      insert into public.locations(id, name_uk) values
        ('${fromLocationId}', 'Berlin'),
        ('${toLocationId}', 'Vicenza');
      insert into public.routes values ('${routeId}', '${fromLocationId}', '${toLocationId}');
      insert into public.trips values ('${tripId}', '${routeId}');
      insert into public.bookings(id, status, trip_id)
        values ('${bookingId}', 'pending', '${tripId}');
      insert into auth.users(id) values ('${analystId}'), ('${adminId}');
      insert into public.admin_profiles(user_id, role)
        values ('${analystId}', 'marketing_analyst'), ('${adminId}', 'admin');
    `);
    await db.exec(await readFile(migrationUrl, "utf8"));
    await db.exec(await readFile(visitorNotificationsMigrationUrl, "utf8"));
    await db.exec(await readFile(webPushMigrationUrl, "utf8"));
    await db.exec(await readFile(liveActivityMigrationUrl, "utf8"));
    const businessPushMigration = (await readFile(businessPushMigrationUrl, "utf8"))
      .replace(/^create extension if not exists pg_net;\r?\n/m, "");
    await db.exec(businessPushMigration);
    await db.exec(await readFile(pushQueueIsolationMigrationUrl, "utf8"));
    await db.exec(await readFile(bookingStatusLabelsMigrationUrl, "utf8"));
    const geographyMigration = (await readFile(geographyMigrationUrl, "utf8"))
      .split("create extension if not exists pg_cron with schema pg_catalog;")[0];
    await db.exec(geographyMigration);

    const geoSession = "123e4567-e89b-12d3-a456-426614174099";
    assert.equal((await db.query(`
      select has_function_privilege('anon', 'public.marketing_record_geography(uuid,text,text,text)', 'EXECUTE') as can_write,
             has_function_privilege('anon', 'public.marketing_geography_report(timestamptz,timestamptz)', 'EXECUTE') as can_read
    `)).rows[0].can_write, false);
    assert.equal((await db.query(`
      select has_function_privilege('anon', 'public.marketing_geography_report(timestamptz,timestamptz)', 'EXECUTE') as can_read
    `)).rows[0].can_read, false);
    await db.query("select public.marketing_record_consent($1, true, false, 'policy-v1.geo-v1')", [geoSession]);
    await db.query("update public.marketing_sessions set first_seen_at = now() - interval '20 days' where session_id = $1", [geoSession]);
    await db.query("select public.marketing_record_consent($1, true, false, 'policy-v1.geo-v1')", [geoSession]);
    assert.equal((await db.query("select expires_at <= first_seen_at + interval '30 days' as capped from public.marketing_sessions where session_id = $1", [geoSession])).rows[0].capped, true);
    assert.equal((await db.query("select public.marketing_record_geography($1, 'old-version', 'UA', 'Kyiv') as ok", [geoSession])).rows[0].ok, false);
    assert.equal((await db.query("select public.marketing_record_geography($1, 'policy-v1.geo-v1', 'UA', 'Kyiv') as ok", [geoSession])).rows[0].ok, true);
    await db.query("select public.marketing_record_event($1, $2, 'page_view', '/', null, null, null, null)", [
      "123e4567-e89b-12d3-a456-426614174098", geoSession,
    ]);
    await db.exec(`select set_config('request.jwt.claim.sub', '${analystId}', false); set role authenticated;`);
    const geoReport = await db.query("select * from public.marketing_geography_report(now() - interval '1 day', now() + interval '1 day')");
    assert.deepEqual(geoReport.rows, [{ country: "UA", city: "Kyiv", sessions: 1 }]);
    assert.deepEqual((await db.query("select * from public.marketing_visitor_geography($1)", [geoSession])).rows, [{ country: "UA", city: "Kyiv" }]);
    await db.exec("reset role");
    await db.exec("select set_config('request.jwt.claim.sub', '', false); set role authenticated;");
    await assert.rejects(() => db.query("select * from public.marketing_geography_report(now() - interval '1 day', now() + interval '1 day')"), /not authorized/);
    await db.exec("reset role");
    await db.query("select public.marketing_record_consent($1, true, false, 'policy-v2.geo-v1')", [geoSession]);
    assert.equal((await db.query("select count(*)::integer as count from public.marketing_session_geography where session_id = $1", [geoSession])).rows[0].count, 0);
    assert.equal((await db.query("select public.marketing_record_geography($1, 'policy-v1.geo-v1', 'UA', 'Kyiv') as ok", [geoSession])).rows[0].ok, false);
    assert.equal((await db.query("select public.marketing_record_geography($1, 'policy-v2.geo-v1', 'IT', 'Verona') as ok", [geoSession])).rows[0].ok, true);
    await db.query("select public.marketing_record_consent($1, false, true, 'policy-v1.geo-v1')", [geoSession]);
    assert.equal((await db.query("select count(*)::integer as count from public.marketing_session_geography where session_id = $1", [geoSession])).rows[0].count, 0);
    assert.equal((await db.query("select public.marketing_record_geography($1, 'policy-v1.geo-v1', 'UA', 'Kyiv') as ok", [geoSession])).rows[0].ok, false);
    await db.query("select public.marketing_record_consent($1, true, false, 'policy-v1.geo-v1')", [geoSession]);
    await db.query("select public.marketing_record_geography($1, 'policy-v1.geo-v1', 'UA', 'Kyiv')", [geoSession]);
    await db.query("update public.marketing_sessions set first_seen_at = now() - interval '31 days', expires_at = now() + interval '30 days' where session_id = $1", [geoSession]);
    assert.equal((await db.query("select expires_at <= now() as expired from public.marketing_sessions where session_id = $1", [geoSession])).rows[0].expired, true);
    await db.query("select public.cleanup_expired_marketing_sessions()");
    assert.equal((await db.query("select count(*)::integer as count from public.marketing_session_geography where session_id = $1", [geoSession])).rows[0].count, 0);

    const permissions = await db.query(`
      select
        has_table_privilege('anon', 'public.marketing_events', 'INSERT') as anon_can_insert,
        has_function_privilege('anon', 'public.marketing_record_consent(uuid,boolean,boolean,text,text,text,text,text,text,text,text,text)', 'EXECUTE') as anon_can_record_consent,
        has_function_privilege('anon', 'public.marketing_record_event(uuid,uuid,text,text,uuid,uuid,integer,text)', 'EXECUTE') as anon_can_record_event,
        has_function_privilege('anon', 'public.marketing_dashboard_report(timestamptz,timestamptz)', 'EXECUTE') as anon_can_read_report,
        has_function_privilege('authenticated', 'public.marketing_dashboard_report(timestamptz,timestamptz)', 'EXECUTE') as auth_can_read_report,
        has_function_privilege('anon', 'public.marketing_visitor_activity(uuid)', 'EXECUTE') as anon_can_read_visitor_activity,
        has_function_privilege('authenticated', 'public.marketing_visitor_activity(uuid)', 'EXECUTE') as auth_can_read_visitor_activity,
        has_function_privilege('anon', 'public.dismiss_admin_notification(uuid)', 'EXECUTE') as anon_can_dismiss_notification,
        has_function_privilege('authenticated', 'public.dismiss_admin_notification(uuid)', 'EXECUTE') as auth_can_dismiss_notification,
        has_function_privilege('service_role', 'public.marketing_record_booking_event(uuid)', 'EXECUTE') as service_can_record_booking,
        has_table_privilege('service_role', 'public.marketing_sessions', 'SELECT') as service_can_lookup_session,
        has_table_privilege('authenticated', 'public.marketing_push_subscriptions', 'SELECT') as auth_can_read_push_subscriptions,
        has_table_privilege('anon', 'public.marketing_push_delivery_log', 'SELECT') as anon_can_read_push_delivery,
        has_table_privilege('authenticated', 'public.marketing_push_delivery_log', 'SELECT') as auth_can_read_push_delivery,
        has_function_privilege('anon', 'public.save_marketing_push_subscription(text,text,text)', 'EXECUTE') as anon_can_save_push,
        has_function_privilege('authenticated', 'public.save_marketing_push_subscription(text,text,text)', 'EXECUTE') as auth_can_save_push,
        has_function_privilege('anon', 'public.create_admin_push_test_notification()', 'EXECUTE') as anon_can_test_push,
        has_function_privilege('authenticated', 'public.create_admin_push_test_notification()', 'EXECUTE') as auth_can_test_push,
        has_function_privilege('authenticated', 'public.marketing_push_delivery_history(integer)', 'EXECUTE') as auth_can_read_push_history,
        has_function_privilege('service_role', 'public.claim_marketing_notification_push(uuid)', 'EXECUTE') as service_can_claim_business_push,
        has_function_privilege('authenticated', 'public.claim_marketing_visitor_push(uuid,uuid)', 'EXECUTE') as auth_can_claim_push,
        has_function_privilege('service_role', 'public.claim_marketing_visitor_push(uuid,uuid)', 'EXECUTE') as service_can_claim_push
    `);
    assert.deepEqual(permissions.rows[0], {
      anon_can_insert: false,
      anon_can_record_consent: true,
      anon_can_record_event: true,
      anon_can_read_report: false,
      auth_can_read_report: true,
      anon_can_read_visitor_activity: false,
      auth_can_read_visitor_activity: true,
      anon_can_dismiss_notification: false,
      auth_can_dismiss_notification: true,
      service_can_record_booking: true,
      service_can_lookup_session: true,
      auth_can_read_push_subscriptions: false,
      anon_can_read_push_delivery: false,
      auth_can_read_push_delivery: false,
      anon_can_save_push: false,
      auth_can_save_push: true,
      anon_can_test_push: false,
      auth_can_test_push: true,
      auth_can_read_push_history: true,
      service_can_claim_business_push: true,
      auth_can_claim_push: false,
      service_can_claim_push: true,
    });

    await db.exec("set role anon");
    assert.equal((await db.query(`
      select public.marketing_record_consent(
        '${analyticsSessionId}', true, true, 'policy-v1.activity-v1',
        'facebook', 'social', 'summer', null, 'fb-click-1', null, 'google.com', 'mobile'
      ) result
    `)).rows[0].result, true);
    await db.exec("reset role");
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.admin_notifications
       where recipient_id = '${adminId}' and type = 'new_visitor'
    `)).rows[0].count, 1);
    await db.exec(`
      select set_config('request.jwt.claim.sub', '${analystId}', false);
      set role authenticated;
    `);
    assert.equal((await db.query(`
      select public.save_marketing_push_subscription(
        'https://fcm.googleapis.com/fcm/send/analyst-test',
        '${"c".repeat(87)}',
        '${"d".repeat(22)}'
      ) result
    `)).rows[0].result, true);
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.admin_notifications
       where recipient_id = '${analystId}' and type = 'new_visitor'
    `)).rows[0].count, 1);
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.admin_notifications
       where recipient_id = '${adminId}'
    `)).rows[0].count, 0);
    await db.exec("reset role");
    await db.exec(`
      select set_config('request.jwt.claim.sub', '${adminId}', false);
      set role authenticated;
    `);
    const notificationId = (await db.query(`
      select id from public.admin_notifications
       where recipient_id = '${adminId}' and type = 'new_visitor'
    `)).rows[0].id;
    const firstRead = (await db.query(`
      select read_at::text from public.mark_admin_notification_read($1)
    `, [notificationId])).rows[0].read_at;
    const secondRead = (await db.query(`
      select read_at::text from public.mark_admin_notification_read($1)
    `, [notificationId])).rows[0].read_at;
    assert.equal((await db.query(`
      select public.dismiss_admin_notification($1) result
    `, [notificationId])).rows[0].result, true);
    const savedRead = (await db.query(`
      select read_at::text, dismissed_at::text
        from public.admin_notifications where id = $1
    `, [notificationId])).rows[0];
    assert.ok(firstRead);
    assert.equal(firstRead, savedRead.read_at);
    assert.equal(secondRead, savedRead.read_at);
    assert.ok(savedRead.dismissed_at);
    await db.exec("reset role");
    await db.exec(`
      select set_config('request.jwt.claim.sub', '${analystId}', false);
      set role authenticated;
    `);
    await assert.rejects(
      db.query("select public.dismiss_admin_notification($1)", [notificationId]),
      /authorization denied/,
    );
    await db.exec("reset role");
    await db.exec(`
      select set_config('request.jwt.claim.sub', '${adminId}', false);
      set role authenticated;
    `);
    assert.equal((await db.query(`
      select public.save_marketing_push_subscription(
        'https://fcm.googleapis.com/fcm/send/admin-test',
        '${"a".repeat(87)}',
        '${"b".repeat(22)}'
      ) result
    `)).rows[0].result, true);
    await assert.rejects(
      db.query("select * from public.marketing_push_subscriptions"),
      /permission denied/,
    );
    await db.exec("reset role");
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.marketing_push_subscriptions
       where recipient_id = '${adminId}'
    `)).rows[0].count, 1);
    await db.exec("set role service_role");
    assert.equal((await db.query(`
      select public.claim_marketing_visitor_push('${adminId}', '${analyticsSessionId}') result
    `)).rows[0].result, true);
    assert.equal((await db.query(`
      select public.claim_marketing_visitor_push('${adminId}', '${analyticsSessionId}') result
    `)).rows[0].result, false);
    await db.exec("reset role");

    await db.exec("set role anon");
    assert.equal((await db.query(`
      select public.marketing_record_consent(
        '${secondAnalyticsSessionId}', true, false, 'policy-v1'
      ) result
    `)).rows[0].result, true);
    assert.equal((await db.query(`
      select public.marketing_record_consent(
        '${thirdAnalyticsSessionId}', true, false, 'policy-v1'
      ) result
    `)).rows[0].result, true);
    await db.exec("reset role");
    await db.exec("set role service_role");
    assert.equal((await db.query(`
      select public.claim_marketing_visitor_push('${adminId}', '${secondAnalyticsSessionId}') result
    `)).rows[0].result, false);
    await db.exec(`
      update public.marketing_push_rate_limits
         set last_sent_at = now() - interval '6 minutes'
       where recipient_id = '${adminId}';
    `);
    assert.equal((await db.query(`
      select public.claim_marketing_visitor_push('${adminId}', '${thirdAnalyticsSessionId}') result
    `)).rows[0].result, true);
    await db.exec("reset role");
    await db.exec(`
      select set_config('request.jwt.claim.sub', '${adminId}', false);
      set role authenticated;
    `);
    assert.equal((await db.query(`
      select public.delete_marketing_push_subscription('https://fcm.googleapis.com/fcm/send/admin-test') result
    `)).rows[0].result, true);
    await db.exec("reset role");
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.marketing_push_subscriptions
       where recipient_id = '${adminId}'
    `)).rows[0].count, 0);

    await db.exec("set role anon");
    assert.equal((await db.query(`
      select public.marketing_record_consent(
        '${advertisingOnlySessionId}', false, true, 'policy-v1.activity-v1',
        null, null, null, null, null, null, 'google.com', 'mobile'
      ) result
    `)).rows[0].result, true);
    await db.exec("reset role");
    assert.deepEqual((await db.query(`
      select referrer_host, device_type
        from public.marketing_sessions
       where session_id = '${advertisingOnlySessionId}'
    `)).rows[0], { referrer_host: null, device_type: null });
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.admin_notifications
       where recipient_id = '${adminId}' and type = 'new_visitor'
    `)).rows[0].count, 3);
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
    const visitorActivity = await db.query(`
      select public.marketing_visitor_activity('${analyticsSessionId}') activity
    `);
    const trafficSources = await db.query(`
      select * from public.marketing_traffic_sources(now() - interval '1 day', now() + interval '1 day')
    `);
    await db.exec("reset role");
    assert.equal(visitorActivity.rows[0].activity.session.referrerHost, "google.com");
    assert.equal(visitorActivity.rows[0].activity.session.deviceType, "mobile");
    assert.equal(visitorActivity.rows[0].activity.session.eventCount, 4);
    assert.equal(visitorActivity.rows[0].activity.events[0].eventName, "page_view");
    assert.equal(visitorActivity.rows[0].activity.events[1].eventName, "booking_form_interaction");
    assert.equal(visitorActivity.rows[0].activity.events[2].eventName, "booking_created");
    assert.equal(visitorActivity.rows[0].activity.events[2].fromLocation, "Berlin");
    assert.equal(visitorActivity.rows[0].activity.events[3].eventName, "booking_cancelled");
    assert.equal(trafficSources.rows[0].source, "facebook");
    assert.equal(trafficSources.rows[0].medium, "social");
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
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.admin_notifications
       where recipient_id = '${adminId}' and type = 'new_visitor'
    `)).rows[0].count, 2);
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
    `)).rows[0].count, 3);

    await db.exec(`
      insert into auth.users(id, email, raw_user_meta_data)
      values ('${passengerId}', 'passenger@example.test', '{"role":"passenger"}');
      update public.bookings
         set passenger_id = '${passengerId}'
       where id = '${bookingId}';
      insert into public.booking_passengers(booking_id)
      values ('${bookingId}'), ('${bookingId}');
      insert into public.booking_cancellation_requests(booking_id, passenger_id, reason)
      values ('${bookingId}', '${passengerId}', 'Schedule changed');
      update public.bookings set status = 'confirmed' where id = '${bookingId}';
      insert into public.admin_notifications(id, recipient_id, type, title, message)
      values (
        '123e4567-e89b-12d3-a456-426614174018',
        '${adminId}',
        'route_request',
        'Route request',
        'A passenger requested an unavailable route.'
      );
    `);
    await db.exec("set role service_role");
    assert.equal((await db.query(`
      select public.notify_admins_booking_error('BOOKING_FAILED') result
    `)).rows[0].result, 1);
    await assert.rejects(
      db.query("select public.notify_admins_booking_error('unexpected details')"),
      /invalid booking error code/,
    );
    await db.exec("reset role");

    const businessNotificationCounts = await db.query(`
      select type, count(*)::integer as count
        from public.admin_notifications
       where recipient_id = '${adminId}'
         and type in ('new_booking', 'new_passenger', 'cancellation_request', 'booking_status', 'booking_error')
       group by type
    `);
    const countsByType = Object.fromEntries(
      businessNotificationCounts.rows.map(({ type, count }) => [type, count]),
    );
    assert.equal(countsByType.new_booking, 1);
    assert.equal(countsByType.new_passenger, 1);
    assert.equal(countsByType.cancellation_request, 1);
    assert.equal(countsByType.booking_status, 2);
    assert.equal(countsByType.booking_error, 1);
    const confirmedNotification = (await db.query(`
      select message, metadata
        from public.admin_notifications
       where recipient_id = '${adminId}' and type = 'booking_status'
         and metadata ->> 'status' = 'confirmed'
    `)).rows[0];
    assert.equal(confirmedNotification.message, "Бронювання BUS-TEST: скасовано → підтверджено.");
    assert.equal(confirmedNotification.metadata.previous_status, "cancelled");
    assert.equal(confirmedNotification.metadata.status, "confirmed");
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.admin_notifications
       where recipient_id = '${analystId}' and type = 'new_booking'
    `)).rows[0].count, 0);
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.marketing_push_delivery_log d
        join public.admin_notifications n on n.id = d.notification_id
       where n.recipient_id = '${adminId}'
         and n.type in ('new_booking', 'new_passenger', 'cancellation_request', 'booking_status', 'booking_error')
         and d.status = 'not_subscribed'
    `)).rows[0].count, 6);
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.marketing_push_delivery_log
       where notification_id = '123e4567-e89b-12d3-a456-426614174018'
    `)).rows[0].count, 0);

    await db.exec(`
      select set_config('request.jwt.claim.sub', '${adminId}', false);
      set role authenticated;
    `);
    assert.equal((await db.query(`
      select public.save_marketing_push_subscription(
        'https://fcm.googleapis.com/fcm/send/admin-test',
        '${"a".repeat(87)}',
        '${"b".repeat(22)}'
      ) result
    `)).rows[0].result, true);
    const deviceStatus = await db.query(`
      select * from public.marketing_push_subscription_status(
        'https://fcm.googleapis.com/fcm/send/admin-test'
      )
    `);
    assert.equal(deviceStatus.rows[0].subscribed, true);
    assert.ok(deviceStatus.rows[0].connected_at);

    const testNotificationId = (await db.query(`
      select public.create_admin_push_test_notification() result
    `)).rows[0].result;
    const testDelivery = await db.query(`
      select * from public.marketing_push_delivery_status('${testNotificationId}')
    `);
    assert.equal(testDelivery.rows[0].status, "blocked");
    assert.equal(testDelivery.rows[0].error_code, "dispatcher_config_missing");
    assert.equal((await db.query(`
      select count(*)::integer as count
        from public.marketing_push_delivery_history(50)
    `)).rows[0].count > 0, true);
    await assert.rejects(
      db.query("select * from public.marketing_push_delivery_history(0)"),
      /invalid push delivery history limit/,
    );
    await db.exec("reset role");

    await db.exec("set role service_role");
    assert.equal((await db.query(`
      select public.claim_marketing_notification_push('${testNotificationId}') result
    `)).rows[0].result, true);
    assert.equal((await db.query(`
      select public.claim_marketing_notification_push('${testNotificationId}') result
    `)).rows[0].result, false);
    assert.equal((await db.query(`
      select status from public.marketing_push_delivery_log
       where notification_id = '${testNotificationId}'
    `)).rows[0].status, "claimed");
    await db.exec("reset role");
    await db.exec(`
      insert into vault.decrypted_secrets(name, decrypted_secret) values
        ('busnet_marketing_events_url', 'https://test.supabase.co/functions/v1/marketing-events'),
        ('busnet_marketing_events_apikey', 'test-key'),
        ('busnet_internal_push_token', '${"t".repeat(32)}');
      select set_config('test.net_failure', 'on', false);
      update public.bookings set status = 'pending' where id = '${bookingId}';
    `);
    assert.equal((await db.query(`
      select status from public.bookings where id = '${bookingId}'
    `)).rows[0].status, "pending");
    const failedDispatch = (await db.query(`
      select d.status, d.error_code
        from public.marketing_push_delivery_log d
        join public.admin_notifications n on n.id = d.notification_id
       where n.booking_id = '${bookingId}' and n.type = 'booking_status'
         and n.metadata ->> 'status' = 'pending'
    `)).rows[0];
    assert.deepEqual(failedDispatch, {
      status: "failed",
      error_code: "dispatcher_enqueue_failed",
    });
  } finally {
    await db.close();
  }
});
