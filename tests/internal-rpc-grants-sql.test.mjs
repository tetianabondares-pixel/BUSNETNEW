import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationUrl = new URL("../supabase/migrations/20261203141531_restrict_internal_rpc_execute.sql", import.meta.url);

const authenticatedRpcs = [
  ["admin_last_catalog_sync", ""],
  ["admin_list_support_agents", ""],
  ["admin_request_booking_cancellation", "uuid, text"],
  ["admin_review_cancellation", "uuid, text, text, uuid"],
  ["admin_search_passengers", "text, text, integer, integer"],
  ["admin_update_booking_passenger", "uuid, text, text, text"],
  ["mark_admin_notification_read", "uuid"],
  ["swap_popular_route_order", "uuid, uuid"],
  ["save_passenger_interaction", "uuid, boolean, integer, text"],
];

const triggerFunctions = [
  "audit_admin_content_change",
  "audit_admin_setting_change",
  "audit_location_localization_change",
  "marketing_record_booking_cancellation",
  "notify_admins_new_booking",
];

test("internal RPC grants exclude anonymous and trigger-only execution", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      ${authenticatedRpcs.map(([name, args]) => `
        create function public.${name}(${args}) returns void language sql as $$ select $$;
      `).join("")}
      ${triggerFunctions.map((name) => `
        create function public.${name}() returns trigger language plpgsql as $$
          begin return new; end;
        $$;
      `).join("")}
      grant execute on function public.admin_last_catalog_sync() to authenticated;
      grant execute on function public.admin_list_support_agents() to authenticated;
      grant execute on function public.admin_request_booking_cancellation(uuid, text) to authenticated;
      grant execute on function public.admin_review_cancellation(uuid, text, text, uuid) to authenticated;
      grant execute on function public.admin_search_passengers(text, text, integer, integer) to authenticated;
      grant execute on function public.admin_update_booking_passenger(uuid, text, text, text) to authenticated;
      grant execute on function public.mark_admin_notification_read(uuid) to authenticated;
      grant execute on function public.swap_popular_route_order(uuid, uuid) to authenticated;
      grant execute on function public.save_passenger_interaction(uuid, boolean, integer, text) to authenticated;
    `);
    await db.exec(await readFile(migrationUrl, "utf8"));

    for (const [name, args] of authenticatedRpcs) {
      const signature = `public.${name}(${args})`;
      assert.equal(
        (await db.query("select has_function_privilege('anon', $1, 'EXECUTE') as allowed", [signature])).rows[0].allowed,
        false,
        `${name} must not be executable by anon`,
      );
      assert.equal(
        (await db.query("select has_function_privilege('authenticated', $1, 'EXECUTE') as allowed", [signature])).rows[0].allowed,
        true,
        `${name} must remain executable by authenticated`,
      );
    }

    for (const name of triggerFunctions) {
      const signature = `public.${name}()`;
      assert.equal(
        (await db.query("select has_function_privilege('anon', $1, 'EXECUTE') as allowed", [signature])).rows[0].allowed,
        false,
        `${name} must not be executable by anon`,
      );
      assert.equal(
        (await db.query("select has_function_privilege('authenticated', $1, 'EXECUTE') as allowed", [signature])).rows[0].allowed,
        false,
        `${name} must remain trigger-only`,
      );
    }
  } finally {
    await db.close();
  }
});
