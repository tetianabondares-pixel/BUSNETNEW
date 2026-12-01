create table public.blog_share_events (
  id bigint generated always as identity primary key,
  post_id uuid not null,
  locale text not null check (locale in ('uk', 'en', 'it')),
  action text not null check (action in ('share_click', 'copy_link', 'share_visit')),
  channel text not null check (channel in ('native', 'facebook', 'telegram', 'whatsapp', 'copy')),
  created_at timestamptz not null default now(),
  foreign key (post_id, locale)
    references public.blog_translations(post_id, locale) on delete cascade,
  check (
    (action = 'share_click' and channel in ('native', 'facebook', 'telegram', 'whatsapp'))
    or (action = 'copy_link' and channel = 'copy')
    or (action = 'share_visit' and channel in ('native', 'facebook', 'telegram', 'whatsapp'))
  )
);

create index blog_share_events_post_locale_channel_idx
  on public.blog_share_events (post_id, locale, channel, action);

alter table public.blog_share_events enable row level security;
revoke all on public.blog_share_events from public, anon, authenticated;

create function public.blog_track_share_event(
  p_locale text,
  p_slug text,
  p_action text,
  p_channel text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_post_id uuid;
begin
  if p_locale is null or p_locale not in ('uk', 'en', 'it')
      or p_slug is null or char_length(p_slug) < 1 or char_length(p_slug) > 200
      or p_action is null or p_channel is null
      or not (
        (p_action = 'share_click' and p_channel in ('native', 'facebook', 'telegram', 'whatsapp'))
        or (p_action = 'copy_link' and p_channel = 'copy')
        or (p_action = 'share_visit' and p_channel in ('native', 'facebook', 'telegram', 'whatsapp'))
      ) then
    raise exception 'invalid blog share event' using errcode = '22023';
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

  insert into public.blog_share_events (post_id, locale, action, channel)
  values (v_post_id, p_locale, p_action, p_channel);
  return true;
end;
$$;

revoke all on function public.blog_track_share_event(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.blog_track_share_event(text, text, text, text)
  to anon;

create function public.blog_admin_share_analytics(p_post_id uuid)
returns table (
  locale text,
  channel text,
  share_clicks bigint,
  copy_links bigint,
  visits bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not coalesce(
    public.has_admin_role(array['super_admin', 'admin', 'content_manager']),
    false
  ) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_post_id is null or not exists (
    select 1 from public.blog_posts post where post.id = p_post_id
  ) then
    raise exception 'blog post not found' using errcode = '22023';
  end if;

  return query
    select event.locale,
           event.channel,
           count(*) filter (where event.action = 'share_click'),
           count(*) filter (where event.action = 'copy_link'),
           count(*) filter (where event.action = 'share_visit')
      from public.blog_share_events event
     where event.post_id = p_post_id
     group by event.locale, event.channel
     order by event.locale, event.channel;
end;
$$;

revoke all on function public.blog_admin_share_analytics(uuid)
  from public, anon, authenticated;
grant execute on function public.blog_admin_share_analytics(uuid)
  to authenticated;
