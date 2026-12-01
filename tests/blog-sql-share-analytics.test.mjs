import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationUrl = new URL("../supabase/migrations/20261201130305_blog_share_analytics.sql", import.meta.url);
const postId = "123e4567-e89b-12d3-a456-426614174000";

test("blog share analytics records only published events and protects admin aggregates", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select '123e4567-e89b-12d3-a456-426614174099'::uuid
      $$;
      create function public.has_admin_role(text[]) returns boolean language sql stable as $$
        select true
      $$;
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
        has_table_privilege('anon', 'public.blog_share_events', 'INSERT') as can_insert,
        has_function_privilege('anon', 'public.blog_track_share_event(text,text,text,text)', 'EXECUTE') as can_track,
        has_function_privilege('authenticated', 'public.blog_track_share_event(text,text,text,text)', 'EXECUTE') as authenticated_can_track,
        has_function_privilege('anon', 'public.blog_admin_share_analytics(uuid)', 'EXECUTE') as anon_can_read,
        has_function_privilege('authenticated', 'public.blog_admin_share_analytics(uuid)', 'EXECUTE') as admin_can_read
    `);
    assert.deepEqual(permissions.rows[0], {
      can_insert: false,
      can_track: true,
      authenticated_can_track: false,
      anon_can_read: false,
      admin_can_read: true,
    });

    await db.exec("set role anon");
    assert.equal((await db.query(
      "select public.blog_track_share_event('uk', 'trip-guide', 'share_click', 'facebook') result",
    )).rows[0].result, true);
    assert.equal((await db.query(
      "select public.blog_track_share_event('uk', 'trip-guide', 'copy_link', 'copy') result",
    )).rows[0].result, true);
    assert.equal((await db.query(
      "select public.blog_track_share_event('uk', 'missing', 'share_visit', 'native') result",
    )).rows[0].result, false);
    await assert.rejects(
      db.query("select public.blog_track_share_event('uk', 'trip-guide', 'copy_link', 'facebook')"),
      /invalid blog share event/,
    );
    await assert.rejects(
      db.query(`select * from public.blog_admin_share_analytics('${postId}')`),
      /permission denied/,
    );
    await db.exec("reset role");

    await db.exec("set role authenticated");
    const analytics = await db.query(`select * from public.blog_admin_share_analytics('${postId}')`);
    await db.exec("reset role");
    assert.deepEqual(analytics.rows, [
      { locale: "uk", channel: "copy", share_clicks: 0, copy_links: 1, visits: 0 },
      { locale: "uk", channel: "facebook", share_clicks: 1, copy_links: 0, visits: 0 },
    ]);

    await db.exec("update public.blog_publications set is_published = false");
    await db.exec("set role anon");
    assert.equal((await db.query(
      "select public.blog_track_share_event('uk', 'trip-guide', 'share_visit', 'native') result",
    )).rows[0].result, false);
    await db.exec("reset role");
  } finally {
    await db.close();
  }
});
