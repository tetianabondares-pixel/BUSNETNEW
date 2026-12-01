create or replace function public.blog_public_list(
  p_locale text default 'all',
  p_limit integer default 50,
  p_before_at timestamptz default null,
  p_before_post uuid default null,
  p_before_locale text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_result jsonb;
begin
  if p_locale is null or p_locale not in ('all', 'uk', 'en', 'it')
      or p_limit is null or p_limit < 1 or p_limit > 100
      or ((p_before_at is null)::integer + (p_before_post is null)::integer
          + (p_before_locale is null)::integer) not in (0, 3)
      or (p_before_locale is not null and p_before_locale not in ('uk', 'en', 'it')) then
    raise exception 'invalid public blog list request' using errcode = '22023';
  end if;

  with eligible as materialized (
    select pub.post_id, pub.locale, pub.slug, pub.title, pub.excerpt,
      pub.published_at, pub.updated_at, pub.cover_url, pub.cover_alt
    from public.blog_publications pub
    join public.blog_posts p on p.id = pub.post_id
    join public.blog_slug_routes route
      on route.post_id = pub.post_id
      and route.locale = pub.locale
      and route.slug = pub.slug
      and route.kind = 'canonical'
    where pub.is_published
      and p.deleted_at is null
      and (p_locale = 'all' or pub.locale = p_locale)
      and nullif(btrim(pub.title), '') is not null
      and nullif(btrim(pub.excerpt), '') is not null
      and (p_before_at is null
        or (pub.published_at, pub.post_id, pub.locale)
          < (p_before_at, p_before_post, p_before_locale))
  ), entries as materialized (
    select *
    from eligible
    order by published_at desc, post_id desc, locale desc
    limit p_limit + 1
  ), page as materialized (
    select *
    from entries
    order by published_at desc, post_id desc, locale desc
    limit p_limit
  )
  select jsonb_build_object(
    'articles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'postId', post_id,
        'locale', locale,
        'slug', slug,
        'title', title,
        'excerpt', excerpt,
        'publishedAt', published_at,
        'updatedAt', updated_at,
        'cover', case when cover_url is null then null
          else jsonb_build_object('url', cover_url, 'alt', cover_alt) end
      ) order by published_at desc, post_id desc, locale desc)
      from page
    ), '[]'::jsonb),
    'nextCursor', case when (select count(*) from entries) > p_limit then (
      select jsonb_build_object('publishedAt', published_at, 'postId', post_id, 'locale', locale)
      from page
      order by published_at desc, post_id desc, locale desc
      offset p_limit - 1
      limit 1
    ) else null end
  ) into v_result;
  return v_result;
end;
$function$;

revoke all on function public.blog_public_list(text, integer, timestamptz, uuid, text)
  from public, anon, authenticated;
grant execute on function public.blog_public_list(text, integer, timestamptz, uuid, text)
  to anon, authenticated;
