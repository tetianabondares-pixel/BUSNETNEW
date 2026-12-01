import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationUrl = new URL("../supabase/migrations/20261201123214_blog_article_feedback.sql", import.meta.url);
const postId = "123e4567-e89b-12d3-a456-426614174000";

test("blog feedback RPC stores anonymous responses only for published articles", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create table public.blog_posts(id uuid primary key, deleted_at timestamptz);
      create table public.blog_translations(
        post_id uuid not null,
        locale text not null,
        primary key (post_id, locale)
      );
      create table public.blog_publications(
        post_id uuid not null,
        locale text not null,
        slug text not null,
        is_published boolean not null
      );
      insert into public.blog_posts values ('${postId}', null);
      insert into public.blog_translations values ('${postId}', 'uk');
      insert into public.blog_publications values ('${postId}', 'uk', 'trip-guide', true);
    `);
    await db.exec(await readFile(migrationUrl, "utf8"));

    const permissions = await db.query(`
      select
        has_table_privilege('anon', 'public.blog_article_feedback', 'INSERT') as can_insert,
        has_function_privilege('anon', 'public.blog_submit_article_feedback(text,text,boolean,text,text)', 'EXECUTE') as can_submit,
        has_function_privilege('authenticated', 'public.blog_submit_article_feedback(text,text,boolean,text,text)', 'EXECUTE') as authenticated_can_submit
    `);
    assert.equal(permissions.rows[0].can_insert, false);
    assert.equal(permissions.rows[0].can_submit, true);
    assert.equal(permissions.rows[0].authenticated_can_submit, false);

    await db.exec("set role anon");
    const saved = await db.query(
      "select public.blog_submit_article_feedback('uk', 'trip-guide', false, 'outdated', '  Update details  ') result",
    );
    assert.equal(saved.rows[0].result, true);
    const unpublished = await db.query(
      "select public.blog_submit_article_feedback('uk', 'missing', true, null, null) result",
    );
    assert.equal(unpublished.rows[0].result, false);
    await assert.rejects(
      db.query("select public.blog_submit_article_feedback('uk', 'trip-guide', false, 'unknown', null)"),
      /invalid blog feedback/,
    );
    await db.exec("reset role");

    const rows = await db.query(
      "select post_id, locale, helpful, reason, comment from public.blog_article_feedback",
    );
    assert.deepEqual(rows.rows, [{
      post_id: postId,
      locale: "uk",
      helpful: false,
      reason: "outdated",
      comment: "Update details",
    }]);
  } finally {
    await db.close();
  }
});
