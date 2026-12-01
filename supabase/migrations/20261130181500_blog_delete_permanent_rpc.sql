create or replace function public.blog_delete_permanently(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null
      or not public.has_admin_role(array['super_admin','admin']) then
    raise exception 'blog authorization denied' using errcode='42501';
  end if;
  perform 1
  from public.blog_posts
  where id=p_post_id and deleted_at is not null
  for update;
  if not found then
    raise exception 'deleted blog post not found' using errcode='P0002';
  end if;
  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
  values(v_actor,'blog.delete_permanent','blog_post',p_post_id::text,'{}'::jsonb);
  delete from public.blog_posts where id=p_post_id;
  return jsonb_build_object('kind','ok');
end;
$function$;

revoke all on function public.blog_delete_permanently(uuid)
  from public, anon, authenticated;
grant execute on function public.blog_delete_permanently(uuid)
  to authenticated;
