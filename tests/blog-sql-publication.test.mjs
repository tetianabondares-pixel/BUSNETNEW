import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { parseQuickArticleJson } from "../src/features/blog/quick-article.mjs";
import { renderArticle } from "../src/features/blog/public-render.mjs";

const actor = "123e4567-e89b-12d3-a456-426614174099";
const post = "123e4567-e89b-12d3-a456-426614174000";
const media = "123e4567-e89b-12d3-a456-426614174001";
const migrations = new URL("../supabase/migrations/", import.meta.url);

test("publication uses the real schema, preserves routes and rolls back invalid changes", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select '${actor}'::uuid $$;
      create function public.has_admin_role(text[]) returns boolean language sql stable as $$ select true $$;
      create table public.audit_logs(id bigserial primary key, actor_id uuid, action text,
        target_type text, target_id text, metadata jsonb, created_at timestamptz default now());
      insert into auth.users values ('${actor}');
    `);
    for (const file of [
      "20261130170000_blog_core.sql",
      "20261130180000_blog_completion_rpc.sql",
      "20261130182300_blog_publication_revisions.sql",
      "20261201010114_blog_json_null_revision_guard_20261201005855.sql",
      "20261130181900_blog_public_article_projection.sql",
      "20261130182000_blog_publish_translation_validated.sql",
      "20261130181400_blog_remove_translation_rpc.sql",
      "20261130182200_blog_duplicate_verified_media.sql",
      "20261203121132_blog_structured_blocks_v2.sql",
    ]) await db.exec(await readFile(new URL(file, migrations), "utf8"));
    const adminRpc = await readFile(new URL("20261130170100_blog_rls_rpc.sql", migrations), "utf8");
    const createStart = adminRpc.indexOf("create function public.blog_create_post(");
    const saveEnd = adminRpc.indexOf("create function public.blog_add_translation(", createStart);
    assert.ok(createStart >= 0 && saveEnd > createStart);
    await db.exec(adminRpc.slice(createStart, saveEnd));

    const content = [
      { type: "image", mediaId: media, alt: "Bus", caption: "Route" },
      { type: "paragraph", runs: [{ text: "Details" }] },
    ];
    await db.query("insert into public.blog_posts(id, created_by) values ($1,$2)", [post, actor]);
    await db.query(
      "insert into public.blog_media(id,owner_post_id,private_path,mime,size_bytes,sha256,state,created_by) values ($1,$2,$3,'image/png',50,$4,'verified',$5)",
      [media, post, `${post}/${media}`, "a".repeat(64), actor],
    );
    await db.query(`insert into public.blog_translations
      (post_id,locale,slug,title,excerpt,content,cover_media_id,cover_alt,seo,categories,tags)
      values ($1,'uk','old-url','Title','Excerpt',$2,$3,'Bus cover',$4,'["category"]','["tag"]')`,
    [post, JSON.stringify(content), media, JSON.stringify({ ogImageId: media })]);

    const revision = async (id) => {
      const { rows } = await db.query(`select t.id, t.version, pub.revision from public.blog_translations t
        left join public.blog_publications pub on pub.post_id=t.post_id and pub.locale=t.locale
        where t.post_id=$1 and t.locale='uk'`, [id]);
      return { translationId: rows[0].id, draftVersion: rows[0].version, publicationRevision: rows[0].revision };
    };
    const revisions = {
      uk: await revision(post),
      en: null,
      it: null,
    };
    let revisionCheck = await db.query(
      "select public.blog_post_revisions_match($1, $2::jsonb) matches",
      [post, JSON.stringify(revisions)],
    );
    assert.equal(revisionCheck.rows[0].matches, true, "JSON null denotes an absent translation");

    const publish = async (id = post, expected = null) =>
      db.query("select public.blog_publish_translation($1,'uk',$2::jsonb) result", [id, JSON.stringify(expected ?? await revision(id))]);
    const formats = [
      [{ type: "paragraph", text: "Information" }],
      [{ type: "steps", items: ["Step"] }, { type: "callout", variant: "tip", text: "Tip" }],
      [{ type: "table", headers: ["Option"], rows: [["A"]] }],
      [{ type: "faq", items: [{ question: "Q?", answer: "A" }] }],
      [{ type: "checklist", items: ["Check"] }, { type: "list", ordered: false, items: ["Recommendation"] }],
      [{ type: "heading", level: 2, text: "Analysis" }, { type: "heading", level: 3, text: "Detail" }, { type: "highlight", text: "Finding" }],
    ];
    for (const [index, blocks] of formats.entries()) {
      const created = await db.query("select public.blog_create_post('uk') result");
      const id = created.rows[0].result.postId;
      const initial = await revision(id);
      const fields = parseQuickArticleJson(JSON.stringify({
        schemaVersion: 2, title: "Test", excerpt: "Summary", slug: `fixture-${index}`, content: blocks,
      }));
      const draft = { ...fields, translationId: initial.translationId, coverId: null, coverAlt: "" };
      const saved = await db.query("select public.blog_save_draft($1,'uk',$2,$3::jsonb) result",
        [id, initial.draftVersion, JSON.stringify(draft)]);
      assert.equal(saved.rows[0].result.kind, "saved");
      assert.deepEqual(saved.rows[0].result.draft.content, fields.content);
      const edited = { ...saved.rows[0].result.draft, title: "Edited" };
      const resaved = await db.query("select public.blog_save_draft($1,'uk',$2,$3::jsonb) result",
        [id, edited.version, JSON.stringify(edited)]);
      assert.equal(resaved.rows[0].result.draft.title, "Edited");
      await publish(id);
      const visible = await db.query("select public.blog_public_get('uk',$1) result", [fields.slug]);
      assert.deepEqual(visible.rows[0].result.article.content.map((block) => block.type), blocks.map((block) => block.type));
      assert.match(renderArticle(visible.rows[0].result.article, []), /<h1>Edited<\/h1>/);
    }
    let result = await publish();
    assert.equal(result.rows[0].result.kind, "published");
    result = await db.query("select public.blog_public_get('uk','old-url') result");
    assert.equal(result.rows[0].result.article.content[0].type, "image");
    assert.equal(result.rows[0].result.article.cover.alt, "Bus cover");
    result = await db.query("select taxonomy from public.blog_publications where post_id=$1", [post]);
    assert.deepEqual(result.rows[0].taxonomy, [{ categories: ["category"], tags: ["tag"] }]);

    const extended = [
      { type: "table", schemaVersion: 2, headers: [[{ text: "Option" }]], rows: [[[{ text: "A" }]]] },
      { type: "callout", schemaVersion: 2, variant: "warning", runs: [{ text: "Note" }] },
      { type: "faq", schemaVersion: 2, items: [{ question: [{ text: "Q?" }], answer: [{ text: "A" }] }] },
      { type: "steps", schemaVersion: 2, items: [[{ text: "Step" }]] },
      { type: "checklist", schemaVersion: 2, items: [[{ text: "Check" }]] },
      { type: "highlight", schemaVersion: 2, runs: [{ text: "Important" }] },
    ];
    for (const block of extended) {
      const { schemaVersion: _version, ...withoutVersion } = block;
      await assert.rejects(
        db.query("select public.blog_public_content($1,'uk',$2::jsonb) result", [post, JSON.stringify([withoutVersion])]),
        /invalid block schema version/,
      );
    }
    for (const block of [
      { type: "paragraph", runs: [] },
      { type: "heading", level: 2, runs: [{ text: " " }] },
      { type: "quote", runs: [] },
      { type: "list", ordered: false, items: [[]] },
    ]) {
      await assert.rejects(
        db.query("select public.blog_public_content($1,'uk',$2::jsonb) result", [post, JSON.stringify([block])]),
        /invalid block text/,
      );
    }
    await db.query("update public.blog_translations set content=$2 where post_id=$1", [post, JSON.stringify(extended)]);
    await publish();
    result = await db.query("select public.blog_public_get('uk','old-url') result");
    assert.deepEqual(result.rows[0].result.article.content.map((block) => block.type), extended.map((block) => block.type));
    await db.query("update public.blog_translations set content=$2 where post_id=$1", [post, JSON.stringify([
      extended[0], { type: "steps", schemaVersion: 2, items: [[]] },
    ])]);
    await assert.rejects(publish(), /invalid block text/);
    result = await db.query("select public.blog_public_get('uk','old-url') result");
    assert.equal(result.rows[0].result.article.content.length, extended.length);
    await db.query("update public.blog_publications set content=$2 where post_id=$1", [post, JSON.stringify([
      extended[0], { type: "future", schemaVersion: 3 }, extended[5],
    ])]);
    result = await db.query("select public.blog_public_get('uk','old-url') result");
    assert.deepEqual(result.rows[0].result.article.content.map((block) => block.type), ["table", "unavailable", "highlight"]);
    await db.query("update public.blog_publications set content=$2 where post_id=$1", [post, JSON.stringify([
      { type: "paragraph", runs: [] }, { type: "list", ordered: false, items: [] }, extended[5],
    ])]);
    result = await db.query("select public.blog_public_get('uk','old-url') result");
    assert.deepEqual(result.rows[0].result.article.content.map((block) => block.type), ["paragraph", "list", "highlight"]);
    assert.match(renderArticle(result.rows[0].result.article, []), /<p><\/p>/);
    await db.query("update public.blog_translations set content=$2 where post_id=$1", [post, JSON.stringify(content)]);
    await publish();

    result = await db.query("select public.blog_duplicate_post($1) result", [post]);
    const copy = result.rows[0].result.postId;
    result = await db.query("select cover_media_id, content, seo from public.blog_translations where post_id=$1", [copy]);
    const copyMedia = result.rows[0].cover_media_id;
    assert.notEqual(copyMedia, media);
    assert.equal(result.rows[0].content[0].mediaId, copyMedia);
    assert.equal(result.rows[0].seo.ogImageId, copyMedia);
    result = await db.query("select count(*)::int count from public.blog_publications where post_id=$1", [copy]);
    assert.equal(result.rows[0].count, 0);
    await db.query("update public.blog_translations set slug='copy-url' where post_id=$1", [copy]);
    result = await publish(copy);
    assert.equal(result.rows[0].result.kind, "published");
    result = await db.query("select public.blog_public_get('uk','copy-url') result");
    assert.equal(result.rows[0].result.article.content[0].type, "image");

    await db.query("update public.blog_translations set slug='new-url' where post_id=$1", [post]);
    await publish();
    result = await db.query("select public.blog_public_get('uk','old-url') result");
    assert.equal(result.rows[0].result.kind, "redirect");
    assert.equal(result.rows[0].result.article.slug, "new-url");

    const staleRevision = await revision(post);
    await db.query("update public.blog_publications set is_published=false, revision=revision+1 where post_id=$1", [post]);
    result = await publish(post, staleRevision);
    assert.equal(result.rows[0].result.kind, "conflict");
    result = await db.query("select public.blog_admin_post_json($1,false) result", [post]);
    assert.equal(result.rows[0].result.translations.uk.publication, null);
    assert.equal(result.rows[0].result.translations.uk.publicationRevision, staleRevision.publicationRevision + 1);
    await db.query("update public.blog_translations set slug='third-url' where post_id=$1", [post]);
    await publish();
    for (const slug of ["old-url", "new-url"]) {
      result = await db.query("select public.blog_public_get('uk',$1) result", [slug]);
      assert.equal(result.rows[0].result.kind, "redirect");
      assert.equal(result.rows[0].result.article.slug, "third-url");
    }

    await db.query("update public.blog_translations set slug='подорож-до-італії' where post_id=$1", [post]);
    await publish();
    result = await db.query("select public.blog_public_get('uk','third-url') result");
    assert.equal(result.rows[0].result.article.slug, "подорож-до-італії");

    result = await publish(post, { ...(await revision(post)), draftVersion: 999 });
    assert.equal(result.rows[0].result.kind, "conflict");
    await db.query("update public.blog_translations set slug='invalid--slug' where post_id=$1", [post]);
    await assert.rejects(publish(), /invalid blog publication draft/);
    await db.query("update public.blog_translations set slug='подорож-до-італії' where post_id=$1", [post]);
    await db.query(`update public.blog_translations set content='[{"type":"paragraph","runs":[{"text":"x","href":"javascript:alert(1)"}]}]' where post_id=$1`, [post]);
    await assert.rejects(publish(), /invalid published link/);
    result = await db.query("select public.blog_public_get('uk','подорож-до-італії') result");
    assert.equal(result.rows[0].result.article.content[0].type, "image");

    result = await db.query("select public.blog_remove_translation($1,'uk',$2::jsonb) result", [post, JSON.stringify(await revision(post))]);
    assert.equal(result.rows[0].result.kind, "published");
    await db.query("update public.blog_publications set is_published=false where post_id=$1", [post]);
    result = await db.query("select public.blog_remove_translation($1,'uk',$2::jsonb) result", [post, JSON.stringify(await revision(post))]);
    assert.equal(result.rows[0].result.kind, "ok");
    for (const table of ["blog_publications", "blog_slug_routes", "blog_publication_media"]) {
      result = await db.query(`select count(*)::int count from public.${table} where post_id=$1`, [post]);
      assert.equal(result.rows[0].count, 0, `cascade cleanup for ${table}`);
    }
  } finally {
    await db.close();
  }
});
