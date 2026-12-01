-- Deploy the authenticated verifier before applying this migration.
-- Existing media must be independently reverified rather than trusted.
lock table public.blog_media in share row exclusive mode;

do $$
begin
  if exists (select 1 from public.blog_media) then
    raise exception 'Existing blog media must be independently reverified';
  end if;
  if exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and cmd in ('ALL', 'UPDATE', 'DELETE')
      and (roles && array['public', 'authenticated']::name[])
      and policyname <> 'blog drafts editor delete'
  ) then
    raise exception 'Review existing Storage write policies before securing blog media';
  end if;
end;
$$;

revoke all on function public.blog_register_media(uuid, text, text, bigint, text)
  from public, anon, authenticated;

drop policy "blog drafts editor delete" on storage.objects;

create or replace function public.blog_register_verified_media(
  p_actor uuid, p_post_id uuid, p_private_path text,
  p_sha256 text, p_size_bytes bigint, p_mime text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_media_id uuid;
begin
  if p_actor is null or not exists (
    select 1 from public.admin_profiles
    where user_id = p_actor and active = true
      and role in ('super_admin', 'admin', 'content_manager')
  ) then raise exception 'blog authorization denied' using errcode = '42501'; end if;
  if p_post_id is null or p_private_path is null
      or p_private_path !~ ('^' || p_post_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
      or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
      or p_size_bytes is null or p_size_bytes < 1 or p_size_bytes > 10485760
      or p_mime is null or p_mime not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'invalid verified blog media' using errcode = '22023';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode = 'P0002'; end if;
  if not exists (
    select 1 from storage.objects where bucket_id = 'blog-drafts-private' and name = p_private_path
  ) then raise exception 'blog media object not found' using errcode = 'P0002'; end if;
  insert into public.blog_media(owner_post_id, private_path, mime, size_bytes, sha256, state, created_by)
  values (p_post_id, p_private_path, p_mime, p_size_bytes, p_sha256, 'verified', p_actor)
  returning id into v_media_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (p_actor, 'blog.media.register', 'blog_post', p_post_id::text,
    jsonb_build_object('mediaId', v_media_id, 'mime', p_mime, 'sizeBytes', p_size_bytes));
  return jsonb_build_object('id', v_media_id);
end;
$function$;

revoke all on function public.blog_register_verified_media(uuid, uuid, text, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.blog_register_verified_media(uuid, uuid, text, text, bigint, text)
  to service_role;
