import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const actor = "123e4567-e89b-12d3-a456-426614174099";
const post = "123e4567-e89b-12d3-a456-426614174000";
const path = `${post}/123e4567-e89b-12d3-a456-426614174001`;
const migrations = new URL("../supabase/migrations/", import.meta.url);

test("verified registration is service-only and authenticated users cannot replace objects", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create schema storage;
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      create policy "blog drafts editor delete" on storage.objects for delete to authenticated using (true);
      create table public.admin_profiles(user_id uuid, active boolean, role text);
      create table public.audit_logs(actor_id uuid, action text, target_type text, target_id text, metadata jsonb);
      create function public.blog_register_media(uuid,text,text,bigint,text) returns jsonb
        language sql as $$ select '{}'::jsonb $$;
      grant execute on function public.blog_register_media(uuid,text,text,bigint,text) to authenticated;
      insert into auth.users values ('${actor}');
      insert into public.admin_profiles values ('${actor}', true, 'admin');
    `);
    await db.exec(await readFile(new URL("20261130170000_blog_core.sql", migrations), "utf8"));
    await db.query("insert into public.blog_posts(id) values($1)", [post]);
    await db.query("insert into storage.objects(bucket_id,name) values('blog-drafts-private',$1)", [path]);
    await db.exec(await readFile(new URL("20261130182100_blog_trusted_media.sql", migrations), "utf8"));

    let result = await db.query(`select
      has_function_privilege('authenticated','public.blog_register_media(uuid,text,text,bigint,text)','execute') old_access,
      has_function_privilege('authenticated','public.blog_register_verified_media(uuid,uuid,text,text,bigint,text)','execute') new_access,
      has_function_privilege('service_role','public.blog_register_verified_media(uuid,uuid,text,text,bigint,text)','execute') service_access`);
    assert.deepEqual(result.rows[0], { old_access: false, new_access: false, service_access: true });
    result = await db.query("select count(*)::int count from pg_policies where schemaname='storage' and tablename='objects' and cmd in ('UPDATE','DELETE','ALL')");
    assert.equal(result.rows[0].count, 0);

    await db.exec("set role service_role");
    const args = [actor, post, path, "a".repeat(64), 10, "image/png"];
    result = await db.query("select public.blog_register_verified_media($1,$2,$3,$4,$5,$6) result", args);
    assert.ok(result.rows[0].result.id);
    await assert.rejects(db.query("select public.blog_register_verified_media($1,$2,$3,$4,$5,$6)", [
      "123e4567-e89b-12d3-a456-426614174098", ...args.slice(1),
    ]), /authorization denied/);
    await db.exec("reset role");
    result = await db.query("select state, sha256 from public.blog_media");
    assert.deepEqual(result.rows[0], { state: "verified", sha256: "a".repeat(64) });
  } finally {
    await db.close();
  }
});
