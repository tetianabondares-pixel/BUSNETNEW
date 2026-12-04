import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../supabase/functions/marketing-events/index.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const notificationId = "123e4567-e89b-42d3-a456-426614174001";
const recipientId = "123e4567-e89b-42d3-a456-426614174002";
const sessionId = "123e4567-e89b-42d3-a456-426614174003";
const origin = "https://www.busnetua.it";

function createHandler({ providerFails = false } = {}) {
  let handler;
  const updates = [];
  const sent = [];
  const calls = [];
  const env = {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_ANON_KEY: "public-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    BUSNET_INTERNAL_PUSH_SECRET: "internal-token",
    BUSNET_GEO_SHARED_SECRET: "g".repeat(32),
    VAPID_PUBLIC_KEY: "public-vapid",
    VAPID_PRIVATE_KEY: "private-vapid",
    VAPID_SUBJECT: "mailto:push@example.test",
  };
  const notification = {
    id: notificationId,
    recipient_id: recipientId,
    type: "new_booking",
    title: "Booking",
    message: "Created",
    metadata: {},
  };
  const admin = {
    from(table) {
      let action = "select";
      let values;
      const builder = {
        select() { return this; },
        update(value) { action = "update"; values = value; return this; },
        eq() { return this; },
        contains() { return this; },
        maybeSingle() {
          return Promise.resolve({ data: table === "admin_notifications" ? notification : null, error: null });
        },
        then(resolve, reject) {
          let result;
          if (table === "marketing_push_delivery_log" && action === "update") {
            updates.push(values);
            result = { error: null };
          } else if (table === "marketing_push_subscriptions") {
            result = {
              data: [{ id: "sub-1", endpoint: "https://fcm.googleapis.com/fcm/send/test", p256dh_key: "key", auth_key: "auth" }],
              error: null,
            };
          } else {
            result = { data: [], error: null };
          }
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return builder;
    },
    async rpc(name, args) {
      calls.push(name === "marketing_record_geography" ? { name, args } : name);
      return { data: true, error: null };
    },
  };
  const publicClient = {
    async rpc(name, args) {
      calls.push({ name, args });
      return { data: true, error: null };
    },
  };
  const webPush = {
    setVapidDetails() {},
    async sendNotification(subscription, payload) {
      sent.push({ subscription, payload: JSON.parse(payload) });
      if (providerFails) throw { statusCode: 503 };
    },
  };
  const require = (name) => {
    if (name === "jsr:@supabase/functions-js/edge-runtime.d.ts") return {};
    if (name === "npm:@supabase/supabase-js@2") {
      return { createClient: (_url, key) => key === "service-key" ? admin : publicClient };
    }
    if (name === "npm:web-push@3.6.7") return { default: webPush };
    throw new Error(`Unexpected import: ${name}`);
  };
  runInNewContext(compiled, {
    require,
    exports: {},
    Deno: { env: { get: (name) => env[name] }, serve: (fn) => { handler = fn; } },
    Response, Headers, Request, URL, TextEncoder, console,
  });
  return { handler, sent, updates, calls };
}

function request(body, extraHeaders = {}) {
  return new Request("https://example.supabase.co/functions/v1/marketing-events", {
    method: "POST",
    headers: { "content-type": "application/json", apikey: "public-key", ...extraHeaders },
    body: JSON.stringify(body),
  });
}

test("internal dispatch authenticates and records provider acceptance", async () => {
  const { handler, sent, updates, calls } = createHandler();
  const response = await handler(request(
    { type: "dispatch_notification", notificationId },
    { "x-busnet-internal-token": "internal-token" },
  ));
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.status, "accepted");
  assert.equal(result.providerAcceptedCount, 1);
  assert.equal(updates.at(-1).status, "accepted");
  assert.equal(sent[0].payload.url, "/admin/notifications");
  assert.ok(calls.includes("claim_marketing_notification_push"));
});

test("dispatch rejects invalid internal credentials and records provider failure", async () => {
  const { handler, updates, sent } = createHandler({ providerFails: true });
  const body = { type: "dispatch_notification", notificationId };
  assert.equal((await handler(request(body, { "x-busnet-internal-token": "wrong" }))).status, 401);
  assert.equal(sent.length, 0);

  const result = await (await handler(request(body, { "x-busnet-internal-token": "internal-token" }))).json();
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "provider_503");
  assert.equal(updates.at(-1).failed_count, 1);
});

test("existing consent requests remain supported without activity metadata", async () => {
  const { handler, calls } = createHandler();
  const response = await handler(request({
    type: "consent",
    sessionId,
    analyticsConsent: false,
    advertisingConsent: false,
    consentVersion: "policy-v1",
  }, { origin }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).accepted, true);
  const consent = calls.find((call) => call.name === "marketing_record_consent");
  assert.equal(consent.args.p_referrer_host, null);
  assert.equal(consent.args.p_device_type, null);
});

test("geography writes require the separate server secret and versioned consent", async () => {
  const { handler, calls } = createHandler();
  const body = { type: "visitor_geography", sessionId, consentVersion: "policy-v1.geo-v1", country: "UA", city: "Kyiv" };
  assert.equal((await handler(request(body, { origin }))).status, 400);
  assert.equal((await handler(request(body, { "x-busnet-geo-secret": "wrong" }))).status, 401);
  assert.equal((await handler(request(body, { "x-busnet-geo-secret": "g".repeat(32), origin }))).status, 401);
  assert.equal((await handler(request({ ...body, consentVersion: "policy-v1" }, { "x-busnet-geo-secret": "g".repeat(32) }))).status, 400);
  assert.equal((await handler(request(body, { "x-busnet-geo-secret": "g".repeat(32) }))).status, 200);
  assert.equal(calls.find((call) => call.name === "marketing_record_geography").args.p_city, "Kyiv");
});
