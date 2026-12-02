import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { Writable } from "node:stream";
import test from "node:test";
import handler, { createBlogMediaHandler } from "../api/blog-media.mjs";

const publicId = "00000000-0000-4000-8000-000000000001";
const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const contentHash = createHash("sha256").update(bytes).digest("hex");
const published = { publicId, contentHash, mime: "image/png", bytes, isPublished: true, postDeleted: false };

async function request(route, options = {}) {
  const chunks = [];
  const response = Object.assign(new Writable({
    write(chunk, _encoding, callback) { chunks.push(Buffer.from(chunk)); callback(); },
  }), {
    headers: {},
    statusCode: 200,
    setHeader(name, value) { this.headers[name] = value; },
    status(status) { this.statusCode = status; return this; },
    send(body) { this.body = body; return this; },
  });
  await route({ method: options.method ?? "GET", query: options.query ?? { publicId, contentHash } }, response);
  if (chunks.length) response.body = Buffer.concat(chunks);
  response.chunks = chunks.length;
  return response;
}

test("published media is verified and sent with a short public cache lifetime", async () => {
  const route = createBlogMediaHandler({ async findPublishedMedia() { return published; } });
  const response = await request(route);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, bytes);
  assert.equal(response.headers["Content-Type"], "image/png");
  assert.equal(response.headers["Cache-Control"], "public, max-age=300, s-maxage=300, must-revalidate");
  assert.equal(response.headers["X-Content-Type-Options"], "nosniff");
  const head = await request(route, { method: "HEAD" });
  assert.equal(head.statusCode, 200);
  assert.equal(head.body, undefined);
  assert.equal(head.headers["Content-Length"], String(bytes.length));
});

test("hidden media, deleted posts and malformed paths do not expose bytes", async () => {
  for (const media of [null, { ...published, isPublished: false }, { ...published, postDeleted: true }]) {
    const response = await request(createBlogMediaHandler({ async findPublishedMedia() { return media; } }));
    assert.equal(response.statusCode, 404);
    assert.equal(response.headers["X-Robots-Tag"], "noindex, nofollow");
    assert.equal(response.headers["Cache-Control"], "no-store");
  }
  let called = false;
  const route = createBlogMediaHandler({ async findPublishedMedia() { called = true; return published; } });
  assert.equal((await request(route, { query: { publicId: "../private", contentHash } })).statusCode, 404);
  assert.equal(called, false);
  assert.equal((await request(route, { method: "POST" })).statusCode, 405);
});

test("unavailable or inconsistent media fails closed", async () => {
  assert.equal((await request(handler)).statusCode, 503);
  for (const result of [
    { ...published, bytes: Buffer.from("incorrect") },
    { ...published, mime: "image/svg+xml" },
    { ...published, contentHash: "a".repeat(64) },
  ]) {
    const response = await request(createBlogMediaHandler({ async findPublishedMedia() { return result; } }));
    assert.equal(response.statusCode, 503);
    assert.equal(response.headers["Cache-Control"], "no-store");
  }
  const response = await request(createBlogMediaHandler({ async findPublishedMedia() { throw new Error("private-path"); } }));
  assert.equal(response.statusCode, 503);
  assert.doesNotMatch(response.body, /private-path/);
});

test("supports only matching JPEG, PNG and WebP signatures and limits byte size", async () => {
  for (const [mime, image] of [
    ["image/jpeg", Buffer.from([255, 216, 255, 0])],
    ["image/webp", Buffer.from("RIFF0000WEBP", "ascii")],
  ]) {
    const imageHash = createHash("sha256").update(image).digest("hex");
    const route = createBlogMediaHandler({
      async findPublishedMedia() { return { ...published, mime, bytes: image, contentHash: imageHash }; },
    });
    const response = await request(route, { query: { publicId, contentHash: imageHash } });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers["Content-Type"], mime);
  }
  const tooLarge = Buffer.alloc(10 * 1024 * 1024 + 1);
  const route = createBlogMediaHandler({ async findPublishedMedia() { return { ...published, bytes: tooLarge }; } });
  assert.equal((await request(route)).statusCode, 503);
});

test("streams verified images larger than the non-streaming Vercel response limit", async () => {
  const image = Buffer.alloc(5 * 1024 * 1024, 1);
  bytes.copy(image, 0, 0, 8);
  const imageHash = createHash("sha256").update(image).digest("hex");
  const route = createBlogMediaHandler({
    async findPublishedMedia() { return { ...published, bytes: image, contentHash: imageHash }; },
  });
  const response = await request(route, { query: { publicId, contentHash: imageHash } });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, image);
  assert.ok(response.chunks > 1);
});

test("streams a large verified image through a real HTTP response", async () => {
  const image = Buffer.alloc(5 * 1024 * 1024, 1);
  bytes.copy(image, 0, 0, 8);
  const imageHash = createHash("sha256").update(image).digest("hex");
  const route = createBlogMediaHandler({
    async findPublishedMedia() { return { ...published, bytes: image, contentHash: imageHash }; },
  });
  const server = createServer((req, res) => {
    req.query = { publicId, contentHash: imageHash };
    res.status = (code) => { res.statusCode = code; return res; };
    res.send = (body) => res.end(body);
    void route(req, res);
  });
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const response = await fetch(`http://127.0.0.1:${server.address().port}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "public, max-age=300, s-maxage=300, must-revalidate");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), image);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
