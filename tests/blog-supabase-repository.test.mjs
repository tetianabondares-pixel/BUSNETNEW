import assert from "node:assert/strict";
import test from "node:test";
import { createSupabaseBlogRepository } from "../server/supabase-blog-repository.mjs";

test("public publication listing follows every cursor page", async () => {
  const calls = [];
  const client = {
    async rpc(name, args) {
      calls.push({ name, args });
      if (calls.length === 1) {
        return {
          data: {
            articles: [{
              postId: "first",
              locale: "uk",
              slug: "first",
              title: "First article",
              excerpt: "First excerpt",
              publishedAt: "2026-01-02T00:00:00Z",
              updatedAt: "2026-01-02T00:00:00Z",
            }],
            nextCursor: { publishedAt: "2026-01-02T00:00:00Z", postId: "first", locale: "uk" },
          },
          error: null,
        };
      }
      return {
        data: {
          articles: [{
            postId: "second",
            locale: "it",
            slug: "second",
            title: "Second article",
            excerpt: "Second excerpt",
            publishedAt: "2026-01-01T00:00:00Z",
            updatedAt: "2026-01-01T00:00:00Z",
          }],
          nextCursor: null,
        },
        error: null,
      };
    },
  };
  const repository = createSupabaseBlogRepository(client);

  assert.deepEqual(await repository.listPublications(), [
    { postId: "first", locale: "uk", slug: "first", title: "First article", excerpt: "First excerpt", publishedAt: "2026-01-02T00:00:00Z", updatedAt: "2026-01-02T00:00:00Z", status: "published", postDeleted: false },
    { postId: "second", locale: "it", slug: "second", title: "Second article", excerpt: "Second excerpt", publishedAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", status: "published", postDeleted: false },
  ]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].args.p_before_post, null);
  assert.equal(calls[1].args.p_before_post, "first");
});

test("featured publication listing queries only the selected locale and caps results at three", async () => {
  let call;
  const article = (locale, slug) => ({
    postId: `${locale}-${slug}`,
    locale,
    slug,
    title: `Title ${slug}`,
    excerpt: `Excerpt ${slug}`,
    publishedAt: "2026-01-02T00:00:00Z",
    updatedAt: "2026-01-02T00:00:00Z",
  });
  const repository = createSupabaseBlogRepository({
    async rpc(name, args) {
      call = { name, args };
      return {
        data: {
          articles: [
            article("uk", "first"),
            article("uk", "second"),
            article("uk", "third"),
            article("uk", "fourth"),
            article("it", "italian"),
          ],
          nextCursor: { publishedAt: "2026-01-01T00:00:00Z", postId: "uk-fourth", locale: "uk" },
        },
        error: null,
      };
    },
  });

  const result = await repository.listFeaturedPublications("uk");
  assert.equal(call.name, "blog_public_list");
  assert.deepEqual(call.args, {
    p_locale: "uk",
    p_limit: 3,
    p_before_at: null,
    p_before_post: null,
    p_before_locale: null,
  });
  assert.deepEqual(result.map((item) => item.slug), ["first", "second", "third"]);
  assert.ok(result.every((item) => item.status === "published" && item.postDeleted === false));
});

test("featured publication listing rejects an unsupported locale before querying", async () => {
  let called = false;
  const repository = createSupabaseBlogRepository({
    async rpc() { called = true; return { data: { articles: [] }, error: null }; },
  });

  await assert.rejects(repository.listFeaturedPublications("fr"), /Invalid blog locale/);
  assert.equal(called, false);
});

test("server repository accepts the existing Vite-prefixed public Supabase environment", () => {
  const keys = [
    "SUPABASE_URL",
    "VITE_SUPABASE_URL",
    "SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_ANON_KEY",
    "VITE_SUPABASE_PUBLISHABLE_KEY",
    "VITE_SUPABASE_ANON_KEY",
  ];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    process.env.VITE_SUPABASE_URL = "https://example.supabase.co";
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
    assert.doesNotThrow(() => createSupabaseBlogRepository());
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test("public publication listing rejects a repeated pagination cursor", async () => {
  const cursor = { publishedAt: "2026-01-02T00:00:00Z", postId: "first", locale: "uk" };
  const client = {
    async rpc() {
      return {
        data: {
          articles: [{
            postId: "first",
            locale: "uk",
            slug: "first",
            title: "First article",
            excerpt: "First excerpt",
            publishedAt: "2026-01-02T00:00:00Z",
            updatedAt: "2026-01-02T00:00:00Z",
          }],
          nextCursor: cursor,
        },
        error: null,
      };
    },
  };
  const repository = createSupabaseBlogRepository(client);

  await assert.rejects(repository.listPublications(), /cursor did not advance/);
});

test("public publication listing skips an invalid row without failing the page", async () => {
  const client = {
    async rpc() {
      return {
        data: {
          articles: [
            {
              postId: "broken",
              locale: "uk",
              slug: "broken",
              title: "Broken cover",
              excerpt: "Invalid cover URL",
              publishedAt: "2026-01-02T00:00:00Z",
              updatedAt: "2026-01-02T00:00:00Z",
              cover: { url: "javascript:alert(1)", alt: "unsafe" },
            },
            {
              postId: "valid",
              locale: "it",
              slug: "valid",
              title: "Valid article",
              excerpt: "Valid excerpt",
              publishedAt: "2026-01-01T00:00:00Z",
              updatedAt: "2026-01-01T00:00:00Z",
            },
          ],
          nextCursor: null,
        },
        error: null,
      };
    },
  };
  const originalError = console.error;
  console.error = () => {};
  try {
    const repository = createSupabaseBlogRepository(client);
    const articles = await repository.listPublications();
    assert.deepEqual(articles.map((article) => article.postId), ["valid"]);
  } finally {
    console.error = originalError;
  }
});

test("published media is fetched only through the public membership RPC and anon Storage", async () => {
  const image = new Uint8Array([1, 2, 3]);
  const calls = [];
  const client = {
    async rpc(name, args) {
      calls.push({ name, args });
      return {
        data: {
          publicId: args.p_public_id,
          contentHash: args.p_content_hash,
          bucket: "blog-drafts-private",
          path: "123e4567-e89b-12d3-a456-426614174000/123e4567-e89b-12d3-a456-426614174001",
          mime: "image/png",
          sizeBytes: image.byteLength,
          isPublished: true,
          postDeleted: false,
        },
        error: null,
      };
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, "blog-drafts-private");
        return {
          async download(path) {
            assert.equal(path, "123e4567-e89b-12d3-a456-426614174000/123e4567-e89b-12d3-a456-426614174001");
            return { data: new Blob([image]), error: null };
          },
        };
      },
    },
  };
  const repository = createSupabaseBlogRepository(client);
  const media = await repository.findPublishedMedia(
    "123e4567-e89b-12d3-a456-426614174002",
    "a".repeat(64),
  );

  assert.equal(calls[0].name, "blog_public_media");
  assert.deepEqual([...media.bytes], [...image]);
  assert.equal(media.isPublished, true);
  assert.equal(media.postDeleted, false);
});

test("published media returns not found when the membership RPC has no active result", async () => {
  const client = {
    async rpc() { return { data: null, error: null }; },
  };
  const repository = createSupabaseBlogRepository(client);

  assert.equal(await repository.findPublishedMedia("public-id", "hash"), null);
});

test("article feedback is submitted through the public feedback RPC", async () => {
  let call;
  const repository = createSupabaseBlogRepository({
    async rpc(name, args) {
      call = { name, args };
      return { data: true, error: null };
    },
  });

  const saved = await repository.submitArticleFeedback({
    locale: "uk",
    slug: "trip-guide",
    helpful: false,
    reason: "outdated",
    comment: null,
  });

  assert.equal(saved, true);
  assert.equal(call.name, "blog_submit_article_feedback");
  assert.deepEqual(call.args, {
    p_locale: "uk",
    p_slug: "trip-guide",
    p_helpful: false,
    p_reason: "outdated",
    p_comment: null,
  });
});

test("blog share events are recorded through the public tracking RPC", async () => {
  let call;
  const repository = createSupabaseBlogRepository({
    async rpc(name, args) {
      call = { name, args };
      return { data: true, error: null };
    },
  });

  const saved = await repository.trackArticleShareEvent({
    locale: "it",
    slug: "guida-viaggio",
    action: "share_visit",
    channel: "whatsapp",
  });

  assert.equal(saved, true);
  assert.equal(call.name, "blog_track_share_event");
  assert.deepEqual(call.args, {
    p_locale: "it",
    p_slug: "guida-viaggio",
    p_action: "share_visit",
    p_channel: "whatsapp",
  });
});
