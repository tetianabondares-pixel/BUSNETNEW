import assert from "node:assert/strict";
import test from "node:test";
import { createLocalBlogApiMiddleware } from "../server/vite-blog-api-plugin.mjs";

function response() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(body) { this.body = body; },
  };
}

test("local Vite API forwards featured-blog query parameters to the API handler", async () => {
  let receivedQuery;
  const middleware = createLocalBlogApiMiddleware(async (req, res) => {
    receivedQuery = req.query;
    res.status(200).send(JSON.stringify({ articles: [] }));
  });
  const req = { url: "/api/blog?kind=featured&locale=uk", method: "GET" };
  const res = response();

  await middleware(req, res, () => assert.fail("API request should be handled"));

  assert.deepEqual(receivedQuery, { kind: "featured", locale: "uk" });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), { articles: [] });
});

test("local Vite API maps blog list and article paths to the Vercel handler contract", async () => {
  const receivedQueries = [];
  const middleware = createLocalBlogApiMiddleware(async (req, res) => {
    receivedQueries.push(req.query);
    res.status(200).send("ok");
  });
  const listRes = response();
  const articleRes = response();

  await middleware({ url: "/blog/uk", method: "GET" }, listRes, () => assert.fail("Blog list should be handled"));
  await middleware({ url: "/blog/uk/my%20article", method: "GET" }, articleRes, () => assert.fail("Article should be handled"));

  assert.deepEqual(receivedQueries, [
    { kind: "list", locale: "uk" },
    { kind: "article", locale: "uk", slug: "my article" },
  ]);
  assert.equal(listRes.body, "ok");
  assert.equal(articleRes.body, "ok");
});

test("local Vite API maps public media paths to the media handler", async () => {
  let receivedQuery;
  const middleware = createLocalBlogApiMiddleware(
    () => assert.fail("Media request must not use the blog handler"),
    async (req, res) => {
      receivedQuery = req.query;
      res.status(200).send("image");
    },
  );
  const res = response();

  await middleware({
    url: "/blog-media/123e4567-e89b-12d3-a456-426614174000/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    method: "GET",
  }, res, () => assert.fail("Media should be handled"));

  assert.deepEqual(receivedQuery, {
    publicId: "123e4567-e89b-12d3-a456-426614174000",
    contentHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  });
  assert.equal(res.body, "image");
});

test("local Vite API routes article feedback requests to the feedback handler", async () => {
  const received = [];
  const middleware = createLocalBlogApiMiddleware(
    () => assert.fail("Feedback requests must not use the blog handler"),
    () => assert.fail("Feedback requests must not use the media handler"),
    async (req, res) => {
      received.push({ query: req.query, method: req.method });
      res.status(201).send("saved");
    },
  );
  const res = response();

  await middleware({ url: "/api/blog-feedback", method: "POST" }, res, () => {
    assert.fail("Feedback endpoint should be handled");
  });

  assert.deepEqual(received, [{ query: {}, method: "POST" }]);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body, "saved");
});

test("local Vite API routes share analytics requests to the share handler", async () => {
  const received = [];
  const middleware = createLocalBlogApiMiddleware(
    () => assert.fail("Share requests must not use the blog handler"),
    () => assert.fail("Share requests must not use the media handler"),
    () => assert.fail("Share requests must not use the feedback handler"),
    async (req, res) => {
      received.push({ query: req.query, method: req.method });
      res.status(201).send("saved");
    },
  );
  const res = response();

  await middleware({ url: "/api/blog-share", method: "POST" }, res, () => {
    assert.fail("Share endpoint should be handled");
  });

  assert.deepEqual(received, [{ query: {}, method: "POST" }]);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body, "saved");
});

test("local Vite API passes unrelated requests through", () => {
  const middleware = createLocalBlogApiMiddleware(() => assert.fail("Unrelated request should not be handled"));
  const req = { url: "/", method: "GET" };
  const res = response();
  let passedThrough = false;

  middleware(req, res, () => { passedThrough = true; });

  assert.equal(passedThrough, true);
});
