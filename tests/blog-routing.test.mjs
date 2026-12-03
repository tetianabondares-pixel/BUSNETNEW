import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import handler, { createBlogHandler } from "../api/blog.mjs";

async function request(query, route = handler) {
  const response = {
    headers: {},
    statusCode: 200,
    setHeader(name, value) { this.headers[name] = value; },
    writeHead(status, headers) { this.statusCode = status; Object.assign(this.headers, headers); },
    status(status) { this.statusCode = status; return this; },
    send(body) { this.body = body; return this; },
    end() { return this; },
  };
  await route({ query }, response);
  return response;
}

test("blog entry redirects to the Ukrainian list without caching", async () => {
  const response = await request({ kind: "root" });
  assert.equal(response.statusCode, 308);
  assert.equal(response.headers.Location, "/blog/uk");
  assert.equal(response.headers["Cache-Control"], "no-store");
});

test("content and feeds report an unavailable data source rather than fake success", async () => {
  for (const query of [
    { kind: "list", locale: "uk" },
    { kind: "article", locale: "it", slug: "example" },
    { kind: "sitemap" },
    { kind: "rss" },
  ]) {
    const response = await request(query);
    assert.equal(response.statusCode, 503);
    assert.equal(response.headers["Cache-Control"], "no-store");
    assert.equal(response.headers["X-Robots-Tag"], "noindex, nofollow");
  }
});

test("unsupported languages and routes return 404", async () => {
  assert.equal((await request({ kind: "list", locale: "fr" })).statusCode, 404);
  assert.equal((await request({ kind: "unknown" })).statusCode, 404);
});

test("sitemap includes the crawlable localized landing pages", async () => {
  const route = createBlogHandler({ async listPublications() { return []; } });
  const response = await request({ kind: "sitemap" }, route);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /https:\/\/www\.busnetua\.it\/en/);
  assert.match(response.body, /https:\/\/www\.busnetua\.it\/it/);
});

test("featured endpoint returns at most three published articles for one locale", async () => {
  const featuredArticle = (locale, slug, status = "published", postDeleted = false) => ({
    ...article,
    locale,
    slug,
    status,
    postDeleted,
  });
  let requestedLocale;
  const route = createBlogHandler({
    async listFeaturedPublications(locale) {
      requestedLocale = locale;
      return [
        featuredArticle("uk", "first"),
        featuredArticle("uk", "second"),
        featuredArticle("uk", "third"),
        featuredArticle("uk", "draft", "draft"),
        featuredArticle("uk", "deleted", "published", true),
        featuredArticle("it", "italiano"),
      ];
    },
  });

  const response = await request({ kind: "featured", locale: "uk" }, route);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers["Content-Type"], "application/json; charset=utf-8");
  assert.equal(response.headers["Cache-Control"], "no-store");
  assert.equal(requestedLocale, "uk");
  assert.deepEqual(JSON.parse(response.body).articles.map((item) => item.slug), ["first", "second", "third"]);
});

test("featured endpoint rejects unsupported locales and reports repository errors", async () => {
  const route = createBlogHandler({
    async listFeaturedPublications() { throw new Error("database unavailable"); },
  });
  assert.equal((await request({ kind: "featured", locale: "fr" }, route)).statusCode, 404);
  const response = await request({ kind: "featured", locale: "it" }, route);
  assert.equal(response.statusCode, 503);
  assert.equal(response.headers["X-Robots-Tag"], "noindex, nofollow");
});

test("featured endpoint returns an empty list when no articles are published", async () => {
  const route = createBlogHandler({
    async listFeaturedPublications() { return []; },
  });
  const response = await request({ kind: "featured", locale: "uk" }, route);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), { articles: [] });
});

const article = {
  postId: "post-1",
  status: "published",
  postDeleted: false,
  locale: "uk",
  slug: "travel",
  title: "Test <script>alert(1)</script>",
  excerpt: "Travel information",
  publishedAt: "2026-11-30T12:00:00Z",
  updatedAt: "2026-11-30T13:00:00Z",
  content: [{ type: "heading", level: 2, runs: [{ text: "Information" }] }],
};
const draft = { ...article, locale: "it", slug: "draft", status: "draft" };
const deleted = { ...article, locale: "en", slug: "deleted", postDeleted: true };
const repository = {
  async findByPath(locale, slug) {
    const found = [article, draft, deleted].find((item) => item.locale === locale && item.slug === slug);
    return found ? { kind: "article", article: found } : null;
  },
  async listTranslations() { return [article, draft, deleted]; },
  async listPublications() { return [article, draft, deleted]; },
};

test("public HTML contains escaped content and published translations only", async () => {
  const response = await request({ kind: "article", locale: "uk", slug: "travel" }, createBlogHandler(repository));
  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<h1>Test &lt;script&gt;/);
  assert.doesNotMatch(response.body, /<script>alert/);
  assert.match(response.body, /"@type":"BlogPosting"/);
  assert.match(response.body, /hreflang="uk"/);
  assert.doesNotMatch(response.body, /hreflang="it"|hreflang="en"/);
  assert.equal(response.headers["Cache-Control"], "no-store");
});

test("language links and feeds include independent published translations", async () => {
  const italian = { ...article, locale: "it", slug: "viaggio", title: "Viaggio" };
  const route = createBlogHandler({
    ...repository,
    async listTranslations() { return [article, italian, deleted]; },
    async listPublications() { return [article, italian, draft, deleted]; },
  });
  const page = await request({ kind: "article", locale: "uk", slug: "travel" }, route);
  assert.match(page.body, /hreflang="it" href="https:\/\/www\.busnetua\.it\/blog\/it\/viaggio"/);
  const rss = await request({ kind: "rss" }, route);
  assert.match(rss.body, /\/blog\/uk\/travel/);
  assert.match(rss.body, /\/blog\/it\/viaggio/);
  assert.doesNotMatch(rss.body, /\/blog\/en\/deleted/);
});

test("drafts and deleted posts never appear in routes, sitemap or RSS", async () => {
  const route = createBlogHandler(repository);
  assert.equal((await request({ kind: "article", locale: "it", slug: "draft" }, route)).statusCode, 404);
  assert.equal((await request({ kind: "article", locale: "en", slug: "deleted" }, route)).statusCode, 404);
  for (const kind of ["sitemap", "rss"]) {
    const response = await request({ kind }, route);
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /travel/);
    assert.doesNotMatch(response.body, /draft|deleted/);
  }
});

test("old URLs redirect only while their translation is published", async () => {
  const redirect = createBlogHandler({
    ...repository,
    async findByPath() { return { kind: "redirect", article }; },
  });
  const response = await request({ kind: "article", locale: "uk", slug: "old-name" }, redirect);
  assert.equal(response.statusCode, 308);
  assert.equal(response.headers.Location, "/blog/uk/travel");

  const unpublished = createBlogHandler({
    ...repository,
    async findByPath() { return { kind: "redirect", article: { ...article, status: "draft" } }; },
  });
  assert.equal((await request({ kind: "article", locale: "uk", slug: "old-name" }, unpublished)).statusCode, 404);
});

test("structured data cannot break out of its script tag", async () => {
  const hostile = { ...article, author: "</script><script>alert(1)</script>" };
  const route = createBlogHandler({ ...repository, async findByPath() { return { kind: "article", article: hostile }; } });
  const response = await request({ kind: "article", locale: "uk", slug: "travel" }, route);
  const jsonLdScripts = [...response.body.matchAll(/<script type="application\/ld\+json">/gi)];
  const shareScripts = [...response.body.matchAll(/<script src="\/blog-share\.js" defer><\/script>/gi)];
  assert.equal(jsonLdScripts.length, 1);
  assert.equal(shareScripts.length, 1);
  assert.match(response.body, /\\u003c\/script\\u003e/);
  assert.match(response.body, /"@type":"BreadcrumbList"/);
  assert.match(response.body, /"@type":"WebSite"/);
});

test("unsafe links render unavailable content and storage failures return 503", async () => {
  for (const href of ["javascript:alert(1)", "/\\example.com"]) {
    const invalid = { ...article, content: [{ type: "paragraph", runs: [{ text: "link", href }] }] };
    const route = createBlogHandler({ ...repository, async findByPath() { return { kind: "article", article: invalid }; } });
    const response = await request({ kind: "article", locale: "uk", slug: "travel" }, route);
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /Частина статті тимчасово недоступна/);
    assert.doesNotMatch(response.body, /javascript:|example\.com/);
  }
  const broken = createBlogHandler({ ...repository, async listPublications() { throw new Error("storage unavailable"); } });
  assert.equal((await request({ kind: "sitemap" }, broken)).statusCode, 503);
});

test("service worker does not intercept blog pages or feeds", () => {
  const listeners = {};
  const self = {
    location: { origin: "https://example.test" },
    addEventListener(type, callback) { listeners[type] = callback; },
  };
  vm.runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), {
    self, URL,
  });
  for (const path of ["/blog", "/blog/uk/example", "/blog-media", "/blog-media/id/hash", "/admin/blog", "/admin/blog/preview", "/api/blog", "/api/blog-media", "/api/blog-preview", "/sitemap.xml", "/rss.xml"]) {
    let intercepted = false;
    listeners.fetch({
      request: { method: "GET", url: `https://example.test${path}` },
      respondWith() { intercepted = true; },
    });
    assert.equal(intercepted, false, path);
  }
});

test("Vercel routes localized and blog pages before SPA fallback and mark admin as noindex", () => {
  const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const fallback = config.rewrites.findIndex((entry) => entry.destination === "/index.html");
  for (const [source, destination] of [["/en", "/en.html"], ["/it", "/it.html"]]) {
    const index = config.rewrites.findIndex((entry) => entry.source === source);
    assert.ok(index >= 0 && index < fallback, source);
    assert.equal(config.rewrites[index].destination, destination);
  }
  for (const source of ["/blog", "/blog/:locale", "/blog/:locale/:slug", "/blog/:path*", "/blog-media/:publicId/:contentHash", "/blog-media/:path*", "/sitemap.xml", "/rss.xml"]) {
    const index = config.rewrites.findIndex((entry) => entry.source === source);
    assert.ok(index >= 0 && index < fallback, source);
  }
  for (const source of ["/admin/:path*", "/account/:path*", "/auth/:path*", "/login", "/register", "/booking"]) {
    const entry = config.headers.find((item) => item.source === source);
    assert.ok(entry?.headers.some((header) => header.key === "X-Robots-Tag" && header.value === "noindex, nofollow"), source);
  }
});
