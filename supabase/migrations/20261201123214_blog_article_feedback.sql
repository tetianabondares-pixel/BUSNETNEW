create table public.blog_article_feedback (
  id bigint generated always as identity primary key,
  post_id uuid not null,
  locale text not null check (locale in ('uk', 'en', 'it')),
  helpful boolean not null,
  reason text,
  comment text,
  created_at timestamptz not null default now(),
  foreign key (post_id, locale)
    references public.blog_translations(post_id, locale) on delete cascade,
  check (
    (helpful and reason is null)
    or (not helpful and reason in ('missing_information', 'outdated', 'needs_examples', 'other'))
  ),
  check (comment is null or (char_length(btrim(comment)) between 1 and 1000))
);

create index blog_article_feedback_post_created_idx
  on public.blog_article_feedback (post_id, locale, created_at desc);

alter table public.blog_article_feedback enable row level security;
revoke all on public.blog_article_feedback from public, anon, authenticated;

create function public.blog_submit_article_feedback(
  p_locale text,
  p_slug text,
  p_helpful boolean,
  p_reason text,
  p_comment text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_post_id uuid;
  v_comment text;
begin
  if p_locale is null or p_locale not in ('uk', 'en', 'it')
      or p_slug is null or char_length(p_slug) < 1 or char_length(p_slug) > 200
      or p_helpful is null
      or (p_helpful and p_reason is not null)
      or (not p_helpful and (
        p_reason is null
        or p_reason not in ('missing_information', 'outdated', 'needs_examples', 'other')
      ))
      or (p_comment is not null and char_length(p_comment) > 1000) then
    raise exception 'invalid blog feedback' using errcode = '22023';
  end if;

  v_comment := nullif(btrim(p_comment), '');
  if v_comment is not null and char_length(v_comment) > 1000 then
    raise exception 'invalid blog feedback' using errcode = '22023';
  end if;

  select pub.post_id
    into v_post_id
    from public.blog_publications pub
    join public.blog_posts post on post.id = pub.post_id
   where pub.locale = p_locale
     and pub.slug = p_slug
     and pub.is_published
     and post.deleted_at is null;

  if not found then
    return false;
  end if;

  insert into public.blog_article_feedback (post_id, locale, helpful, reason, comment)
  values (v_post_id, p_locale, p_helpful, p_reason, v_comment);
  return true;
end;
$$;

revoke all on function public.blog_submit_article_feedback(text, text, boolean, text, text)
  from public, anon, authenticated;
grant execute on function public.blog_submit_article_feedback(text, text, boolean, text, text)
  to anon;
