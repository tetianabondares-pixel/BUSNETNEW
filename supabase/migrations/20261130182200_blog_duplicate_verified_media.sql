alter table public.blog_media drop constraint blog_media_private_path_key;
alter table public.blog_media add constraint blog_media_owner_path_key unique (owner_post_id, private_path);

create or replace function public.blog_duplicate_post(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_actor uuid := auth.uid();
  v_new_post uuid;
  v_translation public.blog_translations%rowtype;
  v_media public.blog_media%rowtype;
  v_media_map jsonb := '{}'::jsonb;
  v_new_media uuid;
  v_block jsonb;
  v_content jsonb;
  v_cover uuid;
  v_seo jsonb;
  v_og text;
begin
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode = 'P0002'; end if;
  insert into public.blog_posts(created_by, updated_by) values (v_actor, v_actor) returning id into v_new_post;

  for v_media in select * from public.blog_media where owner_post_id = p_post_id and state = 'verified' loop
    insert into public.blog_media(owner_post_id, private_path, mime, size_bytes, sha256, state, created_by)
    values (v_new_post, v_media.private_path, v_media.mime, v_media.size_bytes, v_media.sha256, 'verified', v_actor)
    returning id into v_new_media;
    v_media_map := v_media_map || jsonb_build_object(v_media.id::text, v_new_media);
  end loop;

  for v_translation in select * from public.blog_translations where post_id = p_post_id loop
    v_cover := null;
    if v_translation.cover_media_id is not null then
      if not v_media_map ? v_translation.cover_media_id::text then
        raise exception 'blog cover media is unavailable' using errcode = '22023';
      end if;
      v_cover := (v_media_map->>v_translation.cover_media_id::text)::uuid;
    end if;
    v_content := '[]'::jsonb;
    for v_block in select value from jsonb_array_elements(v_translation.content) loop
      if v_block->>'type' = 'image' then
        if not (v_media_map ? (v_block->>'mediaId')) then
          raise exception 'blog image media is unavailable' using errcode = '22023';
        end if;
        v_block := jsonb_set(v_block, '{mediaId}', v_media_map->(v_block->>'mediaId'));
      end if;
      v_content := v_content || jsonb_build_array(v_block);
    end loop;
    v_seo := v_translation.seo;
    v_og := v_seo->>'ogImageId';
    if v_og is not null then
      if not (v_media_map ? v_og) then
        raise exception 'blog social image is unavailable' using errcode = '22023';
      end if;
      v_seo := jsonb_set(v_seo, '{ogImageId}', v_media_map->v_og);
    end if;
    insert into public.blog_translations(
      post_id, locale, slug, title, excerpt, content, cover_media_id, cover_alt,
      seo, categories, tags, previously_published, updated_by
    ) values (
      v_new_post, v_translation.locale, '', v_translation.title, v_translation.excerpt,
      v_content, v_cover, v_translation.cover_alt, v_seo,
      v_translation.categories, v_translation.tags, false, v_actor
    );
  end loop;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (v_actor, 'blog.duplicate', 'blog_post', v_new_post::text, jsonb_build_object('sourcePostId', p_post_id));
  return jsonb_build_object('postId', v_new_post);
end;
$function$;

revoke all on function public.blog_duplicate_post(uuid) from public, anon, authenticated;
grant execute on function public.blog_duplicate_post(uuid) to authenticated;
