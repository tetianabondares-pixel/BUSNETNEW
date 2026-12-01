import assert from "node:assert/strict";
import test from "node:test";
import { createBlogFeedbackHandler } from "../api/blog-feedback.mjs";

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
  const handler = createBlogFeedbackHandler(repository);
  await handler({
    method: options.method ?? "POST",
    headers: options.headers ?? { "content-type": "application/json" },
    body,
  }, res);
  return res;
}

test("positive blog feedback is validated, saved through the repository, and acknowledged", async () => {
  let received;
  const res = await submit({
    locale: "uk",
    slug: "trip-guide",
    helpful: true,
    reason: null,
    comment: null,
  }, {
    async submitArticleFeedback(feedback) { received = feedback; return true; },
  });

  assert.equal(res.statusCode, 201);
  assert.equal(res.headers["Cache-Control"], "no-store");
  assert.equal(res.headers["Content-Type"], "application/json; charset=utf-8");
  assert.deepEqual(JSON.parse(res.body), { ok: true });
  assert.deepEqual(received, {
    locale: "uk",
    slug: "trip-guide",
    helpful: true,
    reason: null,
    comment: null,
  });
});

test("negative feedback accepts only known reasons and trims its optional comment", async () => {
  let received;
  const res = await submit({
    locale: "it",
    slug: "guida-viaggio",
    helpful: false,
    reason: "needs_examples",
    comment: "  Add a concrete route.  ",
  }, {
    async submitArticleFeedback(feedback) { received = feedback; return true; },
  });

  assert.equal(res.statusCode, 201);
  assert.deepEqual(received, {
    locale: "it",
    slug: "guida-viaggio",
    helpful: false,
    reason: "needs_examples",
    comment: "Add a concrete route.",
  });
});

test("malformed feedback requests are rejected before reaching the repository", async () => {
  let called = false;
  const repository = { async submitArticleFeedback() { called = true; return true; } };
  const invalid = [
    { locale: "fr", slug: "trip", helpful: true },
    { locale: "uk", slug: "../trip", helpful: true },
    { locale: "uk", slug: "trip", helpful: false, reason: "unknown" },
    { locale: "uk", slug: "trip", helpful: false, reason: "outdated", comment: "x".repeat(1001) },
    { locale: "uk", slug: "trip", helpful: true, reason: "outdated" },
  ];

  for (const body of invalid) {
    assert.equal((await submit(body, repository)).statusCode, 400);
  }
  assert.equal((await submit("{", repository)).statusCode, 400);
  assert.equal((await submit({ locale: "uk", slug: "trip", helpful: true }, repository, {
    headers: { "content-type": "text/plain" },
  })).statusCode, 415);
  assert.equal((await submit({ locale: "uk", slug: "trip", helpful: true }, repository, {
    method: "GET",
  })).statusCode, 405);
  assert.equal(called, false);
});

test("feedback cannot be submitted for unpublished articles and service errors are explicit", async () => {
  const payload = { locale: "uk", slug: "trip", helpful: true };
  assert.equal((await submit(payload, { async submitArticleFeedback() { return false; } })).statusCode, 404);
  assert.equal((await submit(payload, { async submitArticleFeedback() { throw new Error("private db detail"); } })).statusCode, 503);
});
