import assert from "node:assert/strict";
import test from "node:test";
import { createBlogShareHandler } from "../api/blog-share.mjs";

function response() {
  return {
    headers: {},
    statusCode: 200,
    setHeader(name, value) { this.headers[name] = value; },
    status(status) { this.statusCode = status; return this; },
    send(body) { this.body = body; return this; },
  };
}

async function submit(body, repository, options = {}) {
  const res = response();
  const handler = createBlogShareHandler(repository);
  await handler({
    method: options.method ?? "POST",
    headers: options.headers ?? { "content-type": "application/json" },
    body,
  }, res);
  return res;
}

test("blog share events are validated, recorded, and acknowledged", async () => {
  let received;
  const res = await submit({
    locale: "uk",
    slug: "trip-guide",
    action: "share_click",
    channel: "telegram",
  }, {
    async trackArticleShareEvent(event) { received = event; return true; },
  });

  assert.equal(res.statusCode, 201);
  assert.equal(res.headers["Cache-Control"], "no-store");
  assert.deepEqual(JSON.parse(res.body), { ok: true });
  assert.deepEqual(received, {
    locale: "uk",
    slug: "trip-guide",
    action: "share_click",
    channel: "telegram",
  });
});

test("copy events only accept the copy channel and malformed requests are rejected", async () => {
  let called = false;
  const repository = { async trackArticleShareEvent() { called = true; return true; } };
  const invalid = [
    { locale: "fr", slug: "trip", action: "share_click", channel: "facebook" },
    { locale: "uk", slug: "../trip", action: "share_visit", channel: "native" },
    { locale: "uk", slug: "trip", action: "copy_link", channel: "facebook" },
    { locale: "uk", slug: "trip", action: "share_click", channel: "copy" },
    { locale: "uk", slug: "trip", action: "other", channel: "native" },
  ];

  for (const body of invalid) {
    assert.equal((await submit(body, repository)).statusCode, 400);
  }
  assert.equal((await submit("{", repository)).statusCode, 400);
  assert.equal((await submit({
    locale: "uk", slug: "trip", action: "copy_link", channel: "copy",
  }, repository, { headers: { "content-type": "text/plain" } })).statusCode, 415);
  assert.equal((await submit({
    locale: "uk", slug: "trip", action: "share_click", channel: "native",
  }, repository, { method: "GET" })).statusCode, 405);
  assert.equal(called, false);
});

test("share events require a published article and report repository failures", async () => {
  const payload = { locale: "uk", slug: "trip", action: "share_visit", channel: "native" };
  assert.equal((await submit(payload, { async trackArticleShareEvent() { return false; } })).statusCode, 404);
  assert.equal((await submit(payload, { async trackArticleShareEvent() { throw new Error("private db detail"); } })).statusCode, 503);
});
