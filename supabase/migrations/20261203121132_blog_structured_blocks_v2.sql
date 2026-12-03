-- Keep the existing image and legacy block projection unchanged.
alter function public.blog_public_content(uuid, text, jsonb) rename to blog_public_content_v1;

create function public.blog_required_runs(p_runs jsonb)
returns jsonb language plpgsql immutable
set search_path = pg_catalog, public
as $function$
declare
  v_runs jsonb;
  v_text text;
begin
  v_runs := public.blog_public_runs(p_runs);
  select string_agg(value->>'text', '') into v_text from jsonb_array_elements(v_runs);
  if nullif(btrim(v_text), '') is null or char_length(v_text) > 100000 then
    raise exception 'invalid block text' using errcode = '22023';
  end if;
  return v_runs;
end;
$function$;

create function public.blog_public_content(p_post_id uuid, p_locale text, p_content jsonb)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $function$
declare
  b jsonb;
  item jsonb;
  cell jsonb;
  result jsonb := '[]'::jsonb;
  items jsonb;
  headers jsonb;
  rows jsonb;
  cells jsonb;
  projected jsonb;
begin
  if jsonb_typeof(p_content) is distinct from 'array' then
    raise exception 'invalid published content' using errcode = '22023';
  end if;
  for b in select value from jsonb_array_elements(p_content) loop
    if jsonb_typeof(b) is distinct from 'object' or jsonb_typeof(b->'type') is distinct from 'string' or
        (b ? 'schemaVersion' and b->'schemaVersion' not in ('1'::jsonb, '2'::jsonb)) then
      raise exception 'invalid block schema version' using errcode = '22023';
    end if;
    if b->>'type' not in ('table', 'callout', 'faq', 'steps', 'checklist', 'highlight') then
      if b->>'type' in ('paragraph', 'heading', 'quote') then
        perform public.blog_required_runs(b->'runs');
      elsif b->>'type' = 'list' then
        if jsonb_typeof(b->'items') is distinct from 'array' or jsonb_array_length(b->'items') = 0 then
          raise exception 'invalid list items' using errcode = '22023';
        end if;
        for item in select value from jsonb_array_elements(b->'items') loop
          perform public.blog_required_runs(item);
        end loop;
      end if;
      result := result || public.blog_public_content_v1(p_post_id, p_locale, jsonb_build_array(b));
      continue;
    end if;
    if b->'schemaVersion' is distinct from '2'::jsonb then
      raise exception 'invalid block schema version' using errcode = '22023';
    end if;
    case b->>'type'
      when 'callout' then
        if b->>'variant' not in ('info', 'warning', 'tip') or jsonb_typeof(b->'variant') is distinct from 'string' then
          raise exception 'invalid callout variant' using errcode = '22023';
        end if;
        projected := jsonb_build_object('type', 'callout', 'schemaVersion', 2, 'variant', b->'variant', 'runs', public.blog_required_runs(b->'runs'));
      when 'highlight' then
        projected := jsonb_build_object('type', 'highlight', 'schemaVersion', 2, 'runs', public.blog_required_runs(b->'runs'));
      when 'steps', 'checklist' then
        if jsonb_typeof(b->'items') is distinct from 'array' or jsonb_array_length(b->'items') = 0 then
          raise exception 'invalid block items' using errcode = '22023';
        end if;
        items := '[]'::jsonb;
        for item in select value from jsonb_array_elements(b->'items') loop
          items := items || jsonb_build_array(public.blog_required_runs(item));
        end loop;
        projected := jsonb_build_object('type', b->'type', 'schemaVersion', 2, 'items', items);
      when 'faq' then
        if jsonb_typeof(b->'items') is distinct from 'array' or jsonb_array_length(b->'items') = 0 then
          raise exception 'invalid faq items' using errcode = '22023';
        end if;
        items := '[]'::jsonb;
        for item in select value from jsonb_array_elements(b->'items') loop
          if jsonb_typeof(item) is distinct from 'object' then raise exception 'invalid faq item' using errcode = '22023'; end if;
          items := items || jsonb_build_array(jsonb_build_object('question', public.blog_required_runs(item->'question'), 'answer', public.blog_required_runs(item->'answer')));
        end loop;
        projected := jsonb_build_object('type', 'faq', 'schemaVersion', 2, 'items', items);
      when 'table' then
        if jsonb_typeof(b->'headers') is distinct from 'array' or jsonb_array_length(b->'headers') = 0 or
            jsonb_typeof(b->'rows') is distinct from 'array' or jsonb_array_length(b->'rows') = 0 then
          raise exception 'invalid table' using errcode = '22023';
        end if;
        headers := '[]'::jsonb;
        for cell in select value from jsonb_array_elements(b->'headers') loop
          headers := headers || jsonb_build_array(public.blog_required_runs(cell));
        end loop;
        rows := '[]'::jsonb;
        for item in select value from jsonb_array_elements(b->'rows') loop
          if jsonb_typeof(item) is distinct from 'array' or jsonb_array_length(item) <> jsonb_array_length(headers) then
            raise exception 'invalid table row' using errcode = '22023';
          end if;
          cells := '[]'::jsonb;
          for cell in select value from jsonb_array_elements(item) loop
            cells := cells || jsonb_build_array(public.blog_required_runs(cell));
          end loop;
          rows := rows || jsonb_build_array(cells);
        end loop;
        projected := jsonb_build_object('type', 'table', 'schemaVersion', 2, 'headers', headers, 'rows', rows);
    end case;
    result := result || jsonb_build_array(projected);
  end loop;
  return result;
end;
$function$;

create function public.blog_public_content_read(p_post_id uuid, p_locale text, p_content jsonb)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $function$
declare
  b jsonb;
  result jsonb := '[]'::jsonb;
  position integer := 0;
begin
  if jsonb_typeof(p_content) is distinct from 'array' then
    raise exception 'invalid published content' using errcode = '22023';
  end if;
  for b in select value from jsonb_array_elements(p_content) loop
    position := position + 1;
    begin
      if jsonb_typeof(b) = 'object'
          and b->>'type' in ('paragraph', 'heading', 'quote', 'separator', 'list', 'image')
          and (not (b ? 'schemaVersion') or b->'schemaVersion' in ('1'::jsonb, '2'::jsonb)) then
        result := result || public.blog_public_content_v1(p_post_id, p_locale, jsonb_build_array(b));
      else
        result := result || public.blog_public_content(p_post_id, p_locale, jsonb_build_array(b));
      end if;
    exception when sqlstate '22023' or invalid_text_representation then
      raise warning 'Invalid published blog block at position %', position;
      result := result || jsonb_build_array(jsonb_build_object('type', 'unavailable'));
    end;
  end loop;
  return result;
end;
$function$;

create or replace function public.blog_public_article_json(p_post_id uuid, p_locale text, p_full boolean)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $function$
  select jsonb_build_object(
    'postId', pub.post_id, 'status', 'published', 'postDeleted', false,
    'locale', pub.locale, 'slug', pub.slug, 'title', pub.title, 'excerpt', pub.excerpt,
    'publishedAt', pub.published_at, 'updatedAt', pub.updated_at,
    'cover', case when pub.cover_url is null then null else jsonb_build_object(
      'url', public.blog_public_media_url(pub.post_id, pub.locale, pub.cover_url), 'alt', pub.cover_alt
    ) end
  ) || case when p_full then jsonb_build_object(
    'content', public.blog_public_content_read(pub.post_id, pub.locale, pub.content),
    'metaTitle', pub.seo->>'metaTitle', 'metaDescription', pub.seo->>'metaDescription',
    'ogTitle', pub.seo->>'ogTitle', 'ogDescription', pub.seo->>'ogDescription',
    'ogImage', public.blog_public_media_url(pub.post_id, pub.locale, pub.og_image_url)
  ) else '{}'::jsonb end
  from public.blog_publications pub join public.blog_posts p on p.id = pub.post_id
  where pub.post_id = p_post_id and pub.locale = p_locale and pub.is_published and p.deleted_at is null;
$function$;

revoke all on function public.blog_public_content_v1(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.blog_required_runs(jsonb) from public, anon, authenticated;
revoke all on function public.blog_public_content(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.blog_public_content_read(uuid, text, jsonb) from public, anon, authenticated;
