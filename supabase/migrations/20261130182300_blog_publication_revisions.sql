create or replace function public.blog_revision_matches(p_post_id uuid, p_locale text, p_expected jsonb)
returns boolean
language sql
security definer
set search_path = pg_catalog, public
as $function$
  select coalesce(
    jsonb_typeof(p_expected) = 'object'
    and exists (
      select 1
      from public.blog_translations t
      left join public.blog_publications pub on pub.post_id = t.post_id and pub.locale = t.locale
      where t.post_id = p_post_id and t.locale = p_locale
        and t.id = nullif(p_expected->>'translationId', '')::uuid
        and t.version = (p_expected->>'draftVersion')::bigint
        and pub.revision is not distinct from nullif(p_expected->>'publicationRevision', '')::bigint
    ), false
  );
$function$;

-- A published snapshot keeps its latest revision after unpublishing. Return it
-- to the admin client so the next publish/unpublish action can match it.
create or replace function public.blog_admin_post_json(p_post_id uuid, p_summary boolean)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select jsonb_build_object(
    'id', p.id, 'createdAt', p.created_at, 'updatedAt', p.updated_at,
    'deletedAt', p.deleted_at, 'lastEditedBy', p.updated_by,
    'translations', coalesce((
      select jsonb_object_agg(t.locale, jsonb_build_object(
        'draft', case when p_summary then jsonb_build_object(
          'translationId', t.id, 'version', t.version, 'title', t.title, 'slug', t.slug,
          'coverId', t.cover_media_id, 'coverAlt', t.cover_alt
        ) else jsonb_build_object(
          'translationId', t.id, 'locale', t.locale, 'slug', t.slug, 'title', t.title,
          'excerpt', t.excerpt, 'content', t.content, 'coverId', t.cover_media_id,
          'coverAlt', t.cover_alt, 'seo', t.seo, 'categories', t.categories,
          'tags', t.tags, 'version', t.version, 'updatedAt', t.updated_at,
          'updatedBy', t.updated_by
        ) end,
        'publication', case when pub.is_published then jsonb_build_object(
          'revision', pub.revision, 'locale', pub.locale, 'slug', pub.slug,
          'title', pub.title, 'excerpt', pub.excerpt, 'publishedAt', pub.published_at,
          'updatedAt', pub.updated_at, 'publishedDraftVersion', pub.published_draft_version
        ) else null end,
        'publicationRevision', pub.revision,
        'previouslyPublished', t.previously_published
      ))
      from public.blog_translations t
      left join public.blog_publications pub on pub.post_id = t.post_id and pub.locale = t.locale
      where t.post_id = p.id
    ), '{}'::jsonb)
  )
  from public.blog_posts p where p.id = p_post_id;
$function$;

revoke all on function public.blog_revision_matches(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.blog_admin_post_json(uuid, boolean) from public, anon, authenticated;
