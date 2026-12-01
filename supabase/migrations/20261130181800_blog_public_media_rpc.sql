-- Requires trusted media verification and review of existing Storage policies.
create or replace function public.blog_public_storage_media_visible(p_name text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select exists (
    select 1
    from public.blog_publication_media pm
    join public.blog_publications pub
      on pub.post_id = pm.post_id and pub.locale = pm.locale
    join public.blog_posts p on p.id = pm.post_id
    join public.blog_media m on m.id = pm.media_id
    where pm.published_path = p_name
      and pm.content_hash = m.sha256
      and m.private_path = pm.published_path
      and m.state = 'verified'
      and pub.is_published
      and p.deleted_at is null
  );
$function$;

revoke all on function public.blog_public_storage_media_visible(text)
  from public, anon, authenticated;
grant execute on function public.blog_public_storage_media_visible(text)
  to anon;

create policy "blog published media public select"
  on storage.objects
  for select
  to anon
  using (
    bucket_id = 'blog-drafts-private'
    and public.blog_public_storage_media_visible(name)
  );

create or replace function public.blog_public_media(
  p_public_id uuid,
  p_content_hash text
)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select jsonb_build_object(
    'publicId', pm.public_id,
    'contentHash', pm.content_hash,
    'bucket', 'blog-drafts-private',
    'path', pm.published_path,
    'mime', m.mime,
    'sizeBytes', m.size_bytes,
    'isPublished', true,
    'postDeleted', false
  )
  from public.blog_publication_media pm
  join public.blog_publications pub
    on pub.post_id = pm.post_id and pub.locale = pm.locale
  join public.blog_posts p on p.id = pm.post_id
  join public.blog_media m on m.id = pm.media_id
  where pm.public_id = p_public_id
    and pm.content_hash = p_content_hash
    and p_content_hash ~ '^[0-9a-f]{64}$'
    and pm.content_hash = m.sha256
    and m.private_path = pm.published_path
    and m.state = 'verified'
    and pub.is_published
    and p.deleted_at is null
  limit 1;
$function$;

revoke all on function public.blog_public_media(uuid, text)
  from public, anon, authenticated;
grant execute on function public.blog_public_media(uuid, text)
  to anon, authenticated;
