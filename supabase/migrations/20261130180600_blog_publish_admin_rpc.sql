-- Publication and administrative read RPC for the BUSNET blog.

create or replace function public.blog_register_media(
  p_post_id uuid,
  p_private_path text,
  p_sha256 text,
  p_size_bytes bigint,
  p_mime text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_media public.blog_media%rowtype;
begin
  if v_actor is null or not public.has_admin_role(array['super_admin','admin','content_manager']) then
    raise exception 'blog authorization denied' using errcode='42501';
  end if;
  perform 1 from public.blog_posts where id=p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode='P0002'; end if;
  if p_private_path is null
      or char_length(p_private_path)>500
      or position(chr(92) in p_private_path)>0
      or left(p_private_path,char_length(p_post_id::text)+1)<>p_post_id::text||'/'
      or p_sha256 !~ '^[0-9a-f]{64}$'
      or p_size_bytes<1 or p_size_bytes>10485760
      or p_mime not in ('image/jpeg','image/png','image/webp') then
    raise exception 'invalid blog media registration' using errcode='22023';
  end if;
  insert into public.blog_media(owner_post_id,private_path,mime,size_bytes,sha256,state,created_by)
    values(p_post_id,p_private_path,p_mime,p_size_bytes,p_sha256,'verified',v_actor)
  returning * into v_media;
  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
    values(v_actor,'blog.media.register','blog_post',p_post_id::text,
      jsonb_build_object('mediaId',v_media.id,'mime',p_mime,'sizeBytes',p_size_bytes));
  return jsonb_build_object('id',v_media.id,'sha256',v_media.sha256);
end;
$$;
revoke all on function public.blog_register_media(uuid,text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.blog_register_media(uuid,text,text,bigint,text) to authenticated;

create or replace function public.blog_duplicate_post(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_new uuid;
  v_translation public.blog_translations%rowtype;
begin
  if v_actor is null or not public.has_admin_role(array['super_admin','admin','content_manager']) then
    raise exception 'blog authorization denied' using errcode='42501';
  end if;
  perform 1 from public.blog_posts where id=p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode='P0002'; end if;
  insert into public.blog_posts(created_by,updated_by) values(v_actor,v_actor) returning id into v_new;
  for v_translation in select * from public.blog_translations where post_id=p_post_id loop
    insert into public.blog_translations(
      post_id,locale,slug,title,excerpt,content,cover_media_id,cover_alt,
      seo,categories,tags,previously_published,updated_by
    ) values(
      v_new,v_translation.locale,'',v_translation.title,v_translation.excerpt,
      v_translation.content,v_translation.cover_media_id,v_translation.cover_alt,
      v_translation.seo,v_translation.categories,v_translation.tags,false,v_actor
    );
  end loop;
  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
    values(v_actor,'blog.duplicate','blog_post',v_new::text,jsonb_build_object('sourcePostId',p_post_id));
  return jsonb_build_object('postId',v_new);
end;
$$;
revoke all on function public.blog_duplicate_post(uuid) from public,anon,authenticated;
grant execute on function public.blog_duplicate_post(uuid) to authenticated;

create or replace function public.blog_publish_translation(
  p_post_id uuid,
  p_locale text,
  p_expected jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_draft public.blog_translations%rowtype;
  v_publication public.blog_publications%rowtype;
  v_old_slug text;
  v_media_id uuid;
begin
  if v_actor is null or not public.has_admin_role(array['super_admin','admin','content_manager']) then
    raise exception 'blog authorization denied' using errcode='42501';
  end if;
  if p_post_id is null or p_locale not in ('uk','en','it') or jsonb_typeof(p_expected)<> 'object' then
    raise exception 'invalid blog publication request' using errcode='22023';
  end if;
  perform 1 from public.blog_posts where id=p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode='P0002'; end if;
  if not public.blog_revision_matches(p_post_id,p_locale,p_expected) then
    return jsonb_build_object('kind','conflict');
  end if;

  select * into v_draft from public.blog_translations where post_id=p_post_id and locale=p_locale;
  if not found then raise exception 'blog translation not found' using errcode='P0002'; end if;
  if char_length(btrim(v_draft.title))<1 or char_length(v_draft.title)>300
      or char_length(btrim(v_draft.excerpt))<1 or char_length(v_draft.excerpt)>2000
      or v_draft.slug !~ '^[^[:space:]#?/\\\\]+(?:-[^[:space:]#?/\\\\]+)*$'
      or char_length(v_draft.slug)>200 then
    raise exception 'invalid blog publication draft' using errcode='22023';
  end if;
  if exists (
    select 1 from public.blog_slug_routes
    where locale=p_locale and slug=v_draft.slug and post_id<>p_post_id
  ) then raise exception 'blog slug is already in use' using errcode='23505'; end if;
  if v_draft.cover_media_id is not null
      and (char_length(btrim(v_draft.cover_alt))<1 or not exists (
        select 1 from public.blog_media
        where id=v_draft.cover_media_id and owner_post_id=p_post_id and state='verified'
      )) then
    raise exception 'invalid blog cover publication' using errcode='22023';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(v_draft.content) block
    where block->>'type'='heading' and (block->>'level') not in ('2','3')
  ) or exists (
    select 1
    from jsonb_array_elements(v_draft.content) block
    where block->>'type'='image'
      and (block->>'mediaId' is null or not exists (
        select 1 from public.blog_media
        where owner_post_id=p_post_id and state='verified'
          and id=(block->>'mediaId')::uuid
      ))
  ) then raise exception 'invalid blog publication content' using errcode='22023'; end if;

  select slug into v_old_slug
  from public.blog_publications
  where post_id=p_post_id and locale=p_locale and is_published;

  delete from public.blog_publication_media where post_id=p_post_id and locale=p_locale;

  for v_media_id in
    select distinct media_id
    from (
      select v_draft.cover_media_id as media_id
      union
      select nullif(v_draft.seo->>'ogImageId','')::uuid
      union
      select nullif(block->>'mediaId','')::uuid
      from jsonb_array_elements(v_draft.content) block
      where block->>'type'='image'
    ) ids
    where media_id is not null
  loop
    insert into public.blog_publication_media(post_id,locale,media_id,public_id,content_hash,published_path)
    select p_post_id,p_locale,m.id,gen_random_uuid(),m.sha256,m.private_path
    from public.blog_media m
    where m.id=v_media_id and m.owner_post_id=p_post_id and m.state='verified';
  end loop;

  insert into public.blog_publications(
    post_id,locale,slug,title,excerpt,content,seo,taxonomy,
    cover_url,cover_alt,og_image_url,published_draft_version,revision,
    is_published,published_at,updated_at,published_by
  )
  select
    p_post_id,p_locale,v_draft.slug,v_draft.title,v_draft.excerpt,v_draft.content,v_draft.seo,
    jsonb_build_object('categories',coalesce(v_draft.categories,'[]'::jsonb),'tags',coalesce(v_draft.tags,'[]'::jsonb)),
    case when v_draft.cover_media_id is null then null
      else 'https://www.busnetua.it/blog-media/'||
        (select pm.public_id::text||'/'||pm.content_hash
         from public.blog_publication_media pm
         where pm.post_id=p_post_id and pm.locale=p_locale and pm.media_id=v_draft.cover_media_id)
    end,
    nullif(v_draft.cover_alt,''),
    case when nullif(v_draft.seo->>'ogImageId','') is null then null
      else 'https://www.busnetua.it/blog-media/'||
        (select pm.public_id::text||'/'||pm.content_hash
         from public.blog_publication_media pm
         where pm.post_id=p_post_id and pm.locale=p_locale
           and pm.media_id=nullif(v_draft.seo->>'ogImageId','')::uuid)
    end,
    v_draft.version,
    coalesce((select max(revision)+1 from public.blog_publications pub
      where pub.post_id=p_post_id and pub.locale=p_locale),1),
    true,now(),now(),v_actor
  on conflict (post_id,locale) do update set
    slug=excluded.slug,title=excluded.title,excerpt=excluded.excerpt,content=excluded.content,
    seo=excluded.seo,taxonomy=excluded.taxonomy,cover_url=excluded.cover_url,
    cover_alt=excluded.cover_alt,og_image_url=excluded.og_image_url,
    published_draft_version=excluded.published_draft_version,revision=excluded.revision,
    is_published=true,published_at=public.blog_publications.published_at,
    updated_at=excluded.updated_at,published_by=excluded.published_by
  returning * into v_publication;

  insert into public.blog_slug_routes(locale,slug,post_id,kind)
    values(p_locale,v_draft.slug,p_post_id,'canonical')
  on conflict (locale,slug) do update set post_id=excluded.post_id,kind='canonical';
  if v_old_slug is not null and v_old_slug<>v_draft.slug then
    insert into public.blog_slug_routes(locale,slug,post_id,kind)
      values(p_locale,v_old_slug,p_post_id,'redirect')
    on conflict (locale,slug) do update set post_id=excluded.post_id,kind='redirect';
  end if;
  update public.blog_translations set previously_published=true,updated_by=v_actor,updated_at=now()
    where post_id=p_post_id and locale=p_locale;
  update public.blog_posts set updated_at=now(),updated_by=v_actor where id=p_post_id;
  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
    values(v_actor,'blog.publish','blog_post',p_post_id::text,
      jsonb_build_object('locale',p_locale,'slug',v_draft.slug,'revision',v_publication.revision));
  return jsonb_build_object(
    'kind','published',
    'publication',jsonb_build_object(
      'revision',v_publication.revision,'locale',p_locale,'slug',v_draft.slug,
      'title',v_draft.title,'excerpt',v_draft.excerpt,
      'publishedAt',v_publication.published_at,'updatedAt',v_publication.updated_at,
      'publishedDraftVersion',v_draft.version
    )
  );
end;
$$;
revoke all on function public.blog_publish_translation(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.blog_publish_translation(uuid,text,jsonb) to authenticated;
