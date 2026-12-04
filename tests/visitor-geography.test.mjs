import assert from "node:assert/strict";
import test from "node:test";
import handler from "../api/visitor-geography.mjs";

function response() {
  return {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(value) { this.statusCode = value; return this; },
    json(value) { this.body = value; return this; },
    end() { return this; },
  };
}

test("Vercel geography forwards only bounded server-derived city and country", async () => {
  const saved = { ...process.env };
  const originalFetch = globalThis.fetch;
  const sent = [];
  try {
    process.env.BUSNET_GEO_SHARED_SECRET = "s".repeat(32);
    process.env.VITE_SUPABASE_URL = "https://example.supabase.co";
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "public-key";
    globalThis.fetch = async (url, options) => {
      sent.push({ url, options });
      return { ok: true };
    };
    const req = {
      method: "POST",
      headers: { origin: "https://www.busnetua.it", "content-type": "application/json", "x-vercel-ip-city": "S%C3%A3o%20Paulo", "x-vercel-ip-country": "BR", "x-real-ip": "203.0.113.1" },
      body: { sessionId: "123e4567-e89b-42d3-a456-426614174003", consentVersion: "policy-v1.geo-v1", city: "Fake" },
    };
    const res = response();
    await handler(req, res);
    assert.equal(res.statusCode, 204);
    assert.equal(res.headers["Cache-Control"], "no-store");
    const data = JSON.parse(sent[0].options.body);
    assert.equal(data.city, "São Paulo");
    assert.equal(data.country, "BR");
    assert.equal(JSON.stringify(data).includes("203.0.113.1"), false);
    assert.equal(JSON.stringify(data).includes("Fake"), false);
    assert.equal(sent[0].options.headers["x-busnet-geo-secret"], "s".repeat(32));

    req.headers.origin = "https://attacker.example";
    const denied = response();
    await handler(req, denied);
    assert.equal(denied.statusCode, 403);
    assert.equal(sent.length, 1);
    req.headers.origin = "https://www.busnetua.it";
    req.body.consentVersion = "policy-v1";
    const oldConsent = response();
    await handler(req, oldConsent);
    assert.equal(oldConsent.statusCode, 400);
    assert.equal(sent.length, 1);
    req.body.consentVersion = "policy-v1.geo-v1";
    req.headers["x-vercel-ip-city"] = "%invalid";
    delete req.headers["x-vercel-ip-country"];
    const unknown = response();
    await handler(req, unknown);
    assert.equal(unknown.statusCode, 204);
    assert.equal(sent.length, 1);
  } finally {
    for (const name of ["BUSNET_GEO_SHARED_SECRET", "VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"]) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    globalThis.fetch = originalFetch;
  }
});
