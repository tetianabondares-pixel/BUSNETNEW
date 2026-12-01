create or replace function public.blog_remove_translation(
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
begin
  if v_actor is null
      or not public.has_admin_role(array['super_admin','admin','content_manager']) then
    raise exception 'blog authorization denied' using errcode='42501';
  end if;
  perform 1
  from public.blog_posts
  where id=p_post_id and deleted_at is null
  for update;
  if not found then
    raise exception 'blog post not found or deleted' using errcode='P0002';
  end if;
  if not public.blog_revision_matches(p_post_id,p_locale,p_expected) then
    return jsonb_build_object('kind','conflict');
  end if;
  if exists (
    select 1
    from public.blog_publications
    where post_id=p_post_id and locale=p_locale and is_published
  ) then
    return jsonb_build_object('kind','published');
  end if;
  delete from public.blog_translations
  where post_id=p_post_id and locale=p_locale;
  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
  values(
    v_actor,'blog.translation.delete','blog_post',p_post_id::text,
    jsonb_build_object('locale',p_locale)
  );
  return jsonb_build_object('kind','ok');
end;
$function$;

revoke all on function public.blog_remove_translation(uuid,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.blog_remove_translation(uuid,text,jsonb)
  to authenticated;
