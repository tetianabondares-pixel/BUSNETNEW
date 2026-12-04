import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../supabase/functions/trip-request/index.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

test("missing-route requests are not classified as bookings or dispatched as booking pushes", async () => {
  let handler;
  let notifications;
  const admin = {
    from(table) {
      const builder = {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() { return { data: { name_uk: "Test city" } }; },
        async in() { return { data: [{ user_id: "admin-id" }], error: null }; },
        async insert(rows) { notifications = rows; return { error: null }; },
      };
      assert.ok(["locations", "admin_profiles", "admin_notifications"].includes(table));
      return builder;
    },
  };
  runInNewContext(compiled, {
    exports: {},
    require(name) {
      if (name === "jsr:@supabase/functions-js/edge-runtime.d.ts") return {};
      if (name === "npm:@supabase/supabase-js@2") return { createClient: () => admin };
      throw new Error(`Unexpected import: ${name}`);
    },
    Deno: {
      env: { get: () => "configured" },
      serve: (fn) => { handler = fn; },
    },
    Request,
    Response,
    console,
  });
  const response = await handler(new Request("https://example.test", {
    method: "POST",
    body: JSON.stringify({
      fromLocationId: "123e4567-e89b-42d3-a456-426614174001",
      toLocationId: "123e4567-e89b-42d3-a456-426614174002",
      travelDate: "2026-12-20",
      fullName: "Test Passenger",
      phone: "123456789",
    }),
  }));
  assert.equal(response.status, 200);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].type, "route_request");
});
