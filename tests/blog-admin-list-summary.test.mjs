import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const postId = "123e4567-e89b-12d3-a456-426614174000";
const migrations = new URL("../supabase/migrations/", import.meta.url);

test("admin list summary includes the excerpt and taxonomy without draft body content", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create table public.blog_posts (
        id uuid primary key,
        created_at timestamptz not null,
        updated_at timestamptz not null,
        deleted_at timestamptz,
        updated_by uuid
      );
      create table public.blog_translations (
        id uuid,
        post_id uuid,
        locale text,
        version bigint,
        title text,
        slug text,
        cover_media_id uuid,
        cover_alt text,
        excerpt text,
        content jsonb,
        categories jsonb,
        tags jsonb,
        seo jsonb,
        updated_at timestamptz,
        updated_by uuid,
        previously_published boolean
      );
      create table public.blog_publications (
        post_id uuid,
        locale text,
        revision bigint,
        slug text,
        title text,
        excerpt text,
        published_at timestamptz,
        updated_at timestamptz,
        published_draft_version bigint,
        is_published boolean
      );
    `);
    await db.exec(await readFile(new URL("20261201121613_blog_admin_list_summary_fields.sql", migrations), "utf8"));
    await db.query(
      "insert into public.blog_posts values ($1, now(), now(), null, null)",
      [postId],
    );
    await db.query(
      `insert into public.blog_translations
        (id, post_id, locale, version, title, slug, cover_alt, excerpt, content, categories, tags, seo, updated_at, previously_published)
       values ($1, $2, 'uk', 3, 'Title', 'title', 'Cover', 'Short summary',
         '[{"type":"paragraph","runs":[{"text":"Body"}]}]'::jsonb, '["Travel"]'::jsonb,
         '["Europe","Bus"]'::jsonb, '{}'::jsonb, now(), true)`,
      ["123e4567-e89b-12d3-a456-426614174001", postId],
    );

    const { rows } = await db.query("select public.blog_admin_post_json($1, true) as post", [postId]);
    const draft = rows[0].post.translations.uk.draft;
    assert.equal(draft.excerpt, "Short summary");
    assert.deepEqual(draft.categories, ["Travel"]);
    assert.deepEqual(draft.tags, ["Europe", "Bus"]);
    assert.equal("content" in draft, false);
  } finally {
    await db.close();
  }
});
