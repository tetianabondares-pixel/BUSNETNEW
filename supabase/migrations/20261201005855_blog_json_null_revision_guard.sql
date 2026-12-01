create or replace function public.blog_revision_match_or_null(p_post_id uuid, p_locale text, p_expected jsonb)
returns boolean
language sql
security definer
set search_path = pg_catalog, public
as $function$
  select case
    when p_expected is null or jsonb_typeof(p_expected) = 'null' then not exists (
      select 1
      from public.blog_translations
      where post_id = p_post_id and locale = p_locale
    )
    else public.blog_revision_matches(p_post_id, p_locale, p_expected)
  end;
$function$;

revoke all on function public.blog_revision_match_or_null(uuid, text, jsonb) from public, anon, authenticated;
