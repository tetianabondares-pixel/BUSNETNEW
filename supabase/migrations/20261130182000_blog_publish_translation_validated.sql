-- Requires trusted media verification and compatible publication revision handling.
create or replace function public.blog_publish_translation(
  p_post_id uuid,
  p_locale text,
  p_expected jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_actor uuid := auth.uid();
  v_draft public.blog_translations%rowtype;
  v_publication public.blog_publications%rowtype;
  v_old_canonical text;
  v_media public.blog_media%rowtype;
  v_public_id uuid;
  v_media_id uuid;
begin
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_post_id is null or p_locale is null or p_locale not in ('uk', 'en', 'it')
      or jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'invalid blog publication request' using errcode = '22023';
  end if;

  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode = 'P0002'; end if;
  if not public.blog_revision_matches(p_post_id, p_locale, p_expected) then
    return jsonb_build_object('kind', 'conflict');
  end if;

  select * into v_draft
  from public.blog_translations
  where post_id = p_post_id and locale = p_locale;
  if not found then raise exception 'blog translation not found' using errcode = 'P0002'; end if;
  if char_length(btrim(v_draft.title)) < 1 or char_length(v_draft.title) > 300
      or char_length(btrim(v_draft.excerpt)) < 1 or char_length(v_draft.excerpt) > 2000
      or v_draft.slug !~ '^[[:alnum:]]+(-[[:alnum:]]+)*$'
      or char_length(v_draft.slug) > 200 then
    raise exception 'invalid blog publication draft' using errcode = '22023';
  end if;
  if jsonb_typeof(v_draft.content) is distinct from 'array'
      or jsonb_array_length(v_draft.content) = 0 then
    raise exception 'blog publication content is empty or invalid' using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.blog_publications other
    where other.post_id <> p_post_id
      and other.locale = p_locale
      and other.slug = v_draft.slug
      and other.is_published
  ) or exists (
    select 1
    from public.blog_slug_routes route
    where route.locale = p_locale
      and route.slug = v_draft.slug
      and route.post_id <> p_post_id
  ) then
    raise exception 'blog slug is already in use' using errcode = '23505';
  end if;

  if v_draft.cover_media_id is not null then
    select * into v_media
    from public.blog_media
    where id = v_draft.cover_media_id
      and owner_post_id = p_post_id
      and state = 'verified';
    if not found or nullif(btrim(v_draft.cover_alt), '') is null then
      raise exception 'invalid blog cover publication' using errcode = '22023';
    end if;
  end if;

  if exists (
    select 1
    from jsonb_array_elements(v_draft.content) block
    where block->>'type' = 'image'
      and (
        block->>'mediaId' is null
        or not exists (
          select 1
          from public.blog_media m
          where m.owner_post_id = p_post_id
            and m.state = 'verified'
            and m.id = (block->>'mediaId')::uuid
        )
      )
  ) then
    raise exception 'invalid blog content media' using errcode = '22023';
  end if;

  select pub.slug into v_old_canonical
  from public.blog_publications pub
  where pub.post_id = p_post_id
    and pub.locale = p_locale;

  select coalesce(max(pub.revision), 0) + 1 into v_publication.revision
  from public.blog_publications pub
  where pub.post_id = p_post_id and pub.locale = p_locale;

  insert into public.blog_publications(
    post_id, locale, slug, title, excerpt, content, seo, taxonomy,
    cover_url, cover_alt, og_image_url, published_draft_version, revision,
    is_published, published_at, updated_at, published_by
  )
  values (
    p_post_id, p_locale, v_draft.slug, v_draft.title, v_draft.excerpt, v_draft.content, v_draft.seo,
    jsonb_build_array(jsonb_build_object(
      'categories', coalesce(v_draft.categories, '[]'::jsonb),
      'tags', coalesce(v_draft.tags, '[]'::jsonb)
    )),
    null, nullif(v_draft.cover_alt, ''), null,
    v_draft.version, v_publication.revision, true, now(), now(), v_actor
  )
  on conflict (post_id, locale) do update set
    slug = excluded.slug,
    title = excluded.title,
    excerpt = excluded.excerpt,
    content = excluded.content,
    seo = excluded.seo,
    taxonomy = excluded.taxonomy,
    cover_url = excluded.cover_url,
    cover_alt = excluded.cover_alt,
    og_image_url = excluded.og_image_url,
    published_draft_version = excluded.published_draft_version,
    revision = excluded.revision,
    is_published = true,
    published_at = public.blog_publications.published_at,
    updated_at = excluded.updated_at,
    published_by = excluded.published_by
  returning * into v_publication;

  delete from public.blog_publication_media
  where post_id = p_post_id and locale = p_locale;

  for v_media_id in
    select distinct media_id
    from (
      select v_draft.cover_media_id as media_id
      union
      select (v_draft.seo->>'ogImageId')::uuid
      where v_draft.seo->>'ogImageId' is not null
      union
      select (block->>'mediaId')::uuid
      from jsonb_array_elements(v_draft.content) block
      where block->>'type' = 'image'
    ) ids
    where media_id is not null
  loop
    select * into v_media
    from public.blog_media
    where id = v_media_id
      and owner_post_id = p_post_id
      and state = 'verified';
    if not found then raise exception 'invalid blog publication media' using errcode = '22023'; end if;
    v_public_id := gen_random_uuid();
    insert into public.blog_publication_media(post_id, locale, media_id, public_id, content_hash, published_path)
    values (p_post_id, p_locale, v_media.id, v_public_id, v_media.sha256, v_media.private_path);
  end loop;

  perform public.blog_public_content(p_post_id, p_locale, v_draft.content);

  update public.blog_publications set
    cover_url = case when v_draft.cover_media_id is null then null else
      (select 'https://www.busnetua.it/blog-media/' || pm.public_id::text || '/' || pm.content_hash
       from public.blog_publication_media pm
       where pm.post_id = p_post_id and pm.locale = p_locale and pm.media_id = v_draft.cover_media_id)
    end,
    og_image_url = case when v_draft.seo->>'ogImageId' is null then null else
      (select 'https://www.busnetua.it/blog-media/' || pm.public_id::text || '/' || pm.content_hash
       from public.blog_publication_media pm
       where pm.post_id = p_post_id and pm.locale = p_locale
         and pm.media_id = (v_draft.seo->>'ogImageId')::uuid)
    end
  where post_id = p_post_id and locale = p_locale;

  update public.blog_slug_routes
  set kind = 'redirect'
  where post_id = p_post_id and locale = p_locale and kind = 'canonical'
    and slug <> v_draft.slug;

  insert into public.blog_slug_routes(locale, slug, post_id, kind)
  values (p_locale, v_draft.slug, p_post_id, 'canonical')
  on conflict (locale, slug) do update set kind = 'canonical'
    where public.blog_slug_routes.post_id = excluded.post_id;
  if not found then raise exception 'blog slug is already in use' using errcode = '23505'; end if;
  if v_old_canonical is not null and v_old_canonical <> v_draft.slug then
    insert into public.blog_slug_routes(locale, slug, post_id, kind)
    values (p_locale, v_old_canonical, p_post_id, 'redirect')
    on conflict (locale, slug) do update set kind = 'redirect'
      where public.blog_slug_routes.post_id = excluded.post_id;
    if not found then raise exception 'blog slug is already in use' using errcode = '23505'; end if;
  end if;

  update public.blog_translations
  set previously_published = true, updated_at = now(), updated_by = v_actor
  where post_id = p_post_id and locale = p_locale;
  update public.blog_posts set updated_at = now(), updated_by = v_actor where id = p_post_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (
    v_actor, 'blog.publish', 'blog_post', p_post_id::text,
    jsonb_build_object('locale', p_locale, 'slug', v_draft.slug, 'revision', v_publication.revision)
  );
  return jsonb_build_object('kind', 'published', 'publication', jsonb_build_object(
    'revision', v_publication.revision,
    'locale', p_locale,
    'slug', v_draft.slug,
    'title', v_draft.title,
    'excerpt', v_draft.excerpt,
    'publishedAt', v_publication.published_at,
    'updatedAt', v_publication.updated_at,
    'publishedDraftVersion', v_draft.version
  ));
end;
$function$;

revoke all on function public.blog_publish_translation(uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.blog_publish_translation(uuid, text, jsonb)
  to authenticated;
