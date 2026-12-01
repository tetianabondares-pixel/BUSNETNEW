create or replace function public.blog_admin_list(
  p_search text default '',
  p_locale text default 'all',
  p_status text default 'all',
  p_sort text default 'updated',
  p_limit integer default 50,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_result jsonb;
  v_search text;
begin
  if auth.uid() is null
      or not public.has_admin_role(array['super_admin', 'admin', 'content_manager']) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_search is null or char_length(p_search) > 200
      or p_locale is null or p_locale not in ('all', 'uk', 'en', 'it')
      or p_status is null or p_status not in ('all', 'published', 'draft', 'unpublished', 'deleted')
      or p_sort is null or p_sort not in ('newest', 'oldest', 'updated')
      or p_limit is null or p_limit < 1 or p_limit > 100
      or (p_cursor_at is null) <> (p_cursor_id is null) then
    raise exception 'invalid blog list request' using errcode = '22023';
  end if;
  v_search := btrim(p_search);

  with eligible as (
    select p.id,
      case when p_sort = 'updated' then p.updated_at else p.created_at end as sort_at
    from public.blog_posts p
    where ((p_status = 'deleted' and p.deleted_at is not null)
        or (p_status <> 'deleted' and p.deleted_at is null))
      and (
        (v_search = '' and p_locale = 'all' and p_status in ('all', 'deleted'))
        or exists (
          select 1
          from public.blog_translations t
          left join public.blog_publications pub
            on pub.post_id = t.post_id and pub.locale = t.locale
          where t.post_id = p.id
            and (p_locale = 'all' or t.locale = p_locale)
            and (v_search = ''
              or strpos(lower(t.title), lower(v_search)) > 0
              or strpos(lower(t.slug), lower(v_search)) > 0)
            and (p_status in ('all', 'deleted')
              or (p_status = 'published' and pub.is_published is true)
              or (p_status = 'draft' and pub.is_published is not true and not t.previously_published)
              or (p_status = 'unpublished' and pub.is_published is not true and t.previously_published))
        )
      )
  ), entries as materialized (
    select id, sort_at
    from eligible
    where p_cursor_at is null
      or (p_sort = 'oldest' and (sort_at, id) > (p_cursor_at, p_cursor_id))
      or (p_sort <> 'oldest' and (sort_at, id) < (p_cursor_at, p_cursor_id))
    order by
      case when p_sort = 'oldest' then sort_at end asc,
      case when p_sort <> 'oldest' then sort_at end desc,
      case when p_sort = 'oldest' then id end asc,
      case when p_sort <> 'oldest' then id end desc
    limit p_limit + 1
  ), page as materialized (
    select id, sort_at
    from entries
    order by
      case when p_sort = 'oldest' then sort_at end asc,
      case when p_sort <> 'oldest' then sort_at end desc,
      case when p_sort = 'oldest' then id end asc,
      case when p_sort <> 'oldest' then id end desc
    limit p_limit
  )
  select jsonb_build_object(
    'posts', coalesce((
      select jsonb_agg(public.blog_admin_post_json(id, true) order by
        case when p_sort = 'oldest' then sort_at end asc,
        case when p_sort <> 'oldest' then sort_at end desc,
        case when p_sort = 'oldest' then id end asc,
        case when p_sort <> 'oldest' then id end desc)
      from page
    ), '[]'::jsonb),
    'nextCursor', case when (select count(*) from entries) > p_limit then (
      select jsonb_build_object('sortAt', sort_at, 'id', id)
      from page
      order by
        case when p_sort = 'oldest' then sort_at end asc,
        case when p_sort <> 'oldest' then sort_at end desc,
        case when p_sort = 'oldest' then id end asc,
        case when p_sort <> 'oldest' then id end desc
      offset p_limit - 1
      limit 1
    ) else null end
  ) into v_result;
  return v_result;
end;
$function$;

revoke all on function public.blog_admin_list(text, text, text, text, integer, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.blog_admin_list(text, text, text, text, integer, timestamptz, uuid)
  to authenticated;
