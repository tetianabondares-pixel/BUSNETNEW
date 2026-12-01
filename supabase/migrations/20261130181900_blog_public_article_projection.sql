create or replace function public.blog_public_runs(p_runs jsonb)
returns jsonb
language plpgsql
immutable
set search_path = pg_catalog, public
as $function$
declare
  v_run jsonb;
  v_item jsonb;
  v_result jsonb := '[]'::jsonb;
  v_href text;
begin
  if jsonb_typeof(p_runs) is distinct from 'array' then
    raise exception 'invalid published text' using errcode = '22023';
  end if;
  for v_run in select value from jsonb_array_elements(p_runs) loop
    if jsonb_typeof(v_run) is distinct from 'object'
        or jsonb_typeof(v_run->'text') is distinct from 'string'
        or (v_run ? 'bold' and jsonb_typeof(v_run->'bold') is distinct from 'boolean')
        or (v_run ? 'italic' and jsonb_typeof(v_run->'italic') is distinct from 'boolean')
        or (v_run ? 'href' and jsonb_typeof(v_run->'href') is distinct from 'string') then
      raise exception 'invalid published text run' using errcode = '22023';
    end if;
    v_item := jsonb_build_object('text', v_run->'text');
    if v_run ? 'bold' then v_item := v_item || jsonb_build_object('bold', v_run->'bold'); end if;
    if v_run ? 'italic' then v_item := v_item || jsonb_build_object('italic', v_run->'italic'); end if;
    if v_run ? 'href' then
      v_href := v_run->>'href';
      if v_href ~ '[[:cntrl:]]' or position(chr(92) in v_href) > 0
          or not ((left(v_href, 1) = '/' and left(v_href, 2) <> '//')
            or v_href ~* '^https?://[^/[:space:]?#]+') then
        raise exception 'invalid published link' using errcode = '22023';
      end if;
      v_item := v_item || jsonb_build_object('href', v_run->'href');
    end if;
    v_result := v_result || jsonb_build_array(v_item);
  end loop;
  return v_result;
end;
$function$;

create or replace function public.blog_public_content(p_post_id uuid, p_locale text, p_content jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_block jsonb;
  v_item jsonb;
  v_list jsonb;
  v_list_item jsonb;
  v_public_id uuid;
  v_hash text;
  v_result jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_content) is distinct from 'array' then
    raise exception 'invalid published content' using errcode = '22023';
  end if;
  for v_block in select value from jsonb_array_elements(p_content) loop
    if jsonb_typeof(v_block) is distinct from 'object' then
      raise exception 'invalid published block' using errcode = '22023';
    end if;
    case v_block->>'type'
      when 'paragraph', 'quote' then
        v_item := jsonb_build_object(
          'type', v_block->'type',
          'runs', public.blog_public_runs(v_block->'runs')
        );
      when 'heading' then
        if jsonb_typeof(v_block->'level') is distinct from 'number'
            or v_block->>'level' not in ('2', '3') then
          raise exception 'invalid published heading' using errcode = '22023';
        end if;
        v_item := jsonb_build_object(
          'type', 'heading',
          'level', v_block->'level',
          'runs', public.blog_public_runs(v_block->'runs')
        );
      when 'separator' then
        v_item := jsonb_build_object('type', 'separator');
      when 'list' then
        if jsonb_typeof(v_block->'ordered') is distinct from 'boolean'
            or jsonb_typeof(v_block->'items') is distinct from 'array' then
          raise exception 'invalid published list' using errcode = '22023';
        end if;
        v_list := '[]'::jsonb;
        for v_list_item in select value from jsonb_array_elements(v_block->'items') loop
          v_list := v_list || jsonb_build_array(public.blog_public_runs(v_list_item));
        end loop;
        v_item := jsonb_build_object(
          'type', 'list',
          'ordered', v_block->'ordered',
          'items', v_list
        );
      when 'image' then
        if jsonb_typeof(v_block->'mediaId') is distinct from 'string'
            or jsonb_typeof(v_block->'alt') is distinct from 'string'
            or nullif(btrim(v_block->>'alt'), '') is null
            or jsonb_typeof(v_block->'caption') is distinct from 'string' then
          raise exception 'invalid published image' using errcode = '22023';
        end if;
        select m.public_id, m.content_hash into v_public_id, v_hash
        from public.blog_publication_media m
        where m.post_id = p_post_id
          and m.locale = p_locale
          and m.media_id = (v_block->>'mediaId')::uuid;
        if not found then
          raise exception 'published image is not attached' using errcode = '22023';
        end if;
        v_item := jsonb_build_object(
          'type', 'image',
          'url', 'https://www.busnetua.it/blog-media/' || v_public_id::text || '/' || v_hash,
          'alt', v_block->'alt',
          'caption', v_block->'caption'
        );
      else
        raise exception 'unsupported published block' using errcode = '22023';
    end case;
    v_result := v_result || jsonb_build_array(v_item);
  end loop;
  return v_result;
end;
$function$;

create or replace function public.blog_public_media_url(p_post_id uuid, p_locale text, p_url text)
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
begin
  if p_url is null then return null; end if;
  if not exists (
    select 1
    from public.blog_publication_media m
    where m.post_id = p_post_id
      and m.locale = p_locale
      and p_url = 'https://www.busnetua.it/blog-media/' || m.public_id::text || '/' || m.content_hash
  ) then
    raise exception 'published image URL is not attached' using errcode = '22023';
  end if;
  return p_url;
end;
$function$;

create or replace function public.blog_public_article_json(p_post_id uuid, p_locale text, p_full boolean)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select jsonb_build_object(
    'postId', pub.post_id,
    'status', 'published',
    'postDeleted', false,
    'locale', pub.locale,
    'slug', pub.slug,
    'title', pub.title,
    'excerpt', pub.excerpt,
    'publishedAt', pub.published_at,
    'updatedAt', pub.updated_at,
    'cover', case when pub.cover_url is null then null else jsonb_build_object(
      'url', public.blog_public_media_url(pub.post_id, pub.locale, pub.cover_url),
      'alt', pub.cover_alt
    ) end
  ) || case when p_full then jsonb_build_object(
    'content', public.blog_public_content(pub.post_id, pub.locale, pub.content),
    'metaTitle', pub.seo->>'metaTitle',
    'metaDescription', pub.seo->>'metaDescription',
    'ogTitle', pub.seo->>'ogTitle',
    'ogDescription', pub.seo->>'ogDescription',
    'ogImage', public.blog_public_media_url(pub.post_id, pub.locale, pub.og_image_url)
  ) else '{}'::jsonb end
  from public.blog_publications pub
  join public.blog_posts p on p.id = pub.post_id
  where pub.post_id = p_post_id
    and pub.locale = p_locale
    and pub.is_published
    and p.deleted_at is null;
$function$;

create or replace function public.blog_public_get(p_locale text, p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_post_id uuid;
  v_kind text;
  v_canonical text;
  v_article jsonb;
begin
  if p_locale is null or p_locale not in ('uk', 'en', 'it')
      or p_slug is null or char_length(p_slug) < 1 or char_length(p_slug) > 200 then
    raise exception 'invalid blog route' using errcode = '22023';
  end if;
  select route.post_id, route.kind, pub.slug
  into v_post_id, v_kind, v_canonical
  from public.blog_slug_routes route
  join public.blog_publications pub on pub.post_id = route.post_id and pub.locale = route.locale
  join public.blog_posts p on p.id = route.post_id
  where route.locale = p_locale
    and route.slug = p_slug
    and pub.is_published
    and p.deleted_at is null;
  if not found then return null; end if;
  if (v_kind = 'canonical' and p_slug <> v_canonical)
      or (v_kind = 'redirect' and p_slug = v_canonical)
      or not exists (
        select 1
        from public.blog_slug_routes canonical
        where canonical.post_id = v_post_id
          and canonical.locale = p_locale
          and canonical.kind = 'canonical'
          and canonical.slug = v_canonical
      ) then
    raise exception 'inconsistent published blog route' using errcode = '22023';
  end if;
  v_article := public.blog_public_article_json(v_post_id, p_locale, v_kind = 'canonical');
  return jsonb_build_object(
    'kind', case when v_kind = 'canonical' then 'article' else 'redirect' end,
    'article', v_article
  );
end;
$function$;

revoke all on function public.blog_public_runs(jsonb) from public, anon, authenticated;
revoke all on function public.blog_public_content(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.blog_public_media_url(uuid, text, text) from public, anon, authenticated;
revoke all on function public.blog_public_article_json(uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.blog_public_get(text, text) from public, anon, authenticated;
grant execute on function public.blog_public_get(text, text) to anon, authenticated;
