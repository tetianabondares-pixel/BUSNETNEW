-- BUSNET blog completion RPC migration
-- Adds lifecycle, publication, admin reading, media registration and history.

create or replace function public.blog_revision_matches(p_post_id uuid, p_locale text, p_expected jsonb)
returns boolean
language sql
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    jsonb_typeof(p_expected) = 'object'
    and exists (
      select 1
      from public.blog_translations t
      left join public.blog_publications pub
        on pub.post_id = t.post_id and pub.locale = t.locale
      where t.post_id = p_post_id
        and t.locale = p_locale
        and t.id = nullif(p_expected->>'translationId', '')::uuid
        and t.version = (p_expected->>'draftVersion')::bigint
        and coalesce(pub.revision, 0) =
            coalesce(nullif(p_expected->>'publicationRevision', '')::bigint, 0)
        and (pub.is_published is true) = (p_expected->>'publicationRevision' is not null)
    ),
    false
  );
$$;

create or replace function public.blog_revision_match_or_null(p_post_id uuid, p_locale text, p_expected jsonb)
returns boolean
language sql
security definer
set search_path = pg_catalog, public
as $$
  select case
    when p_expected is null then not exists (
      select 1 from public.blog_translations where post_id = p_post_id and locale = p_locale
    )
    else public.blog_revision_matches(p_post_id, p_locale, p_expected)
  end;
$$;

create or replace function public.blog_post_revisions_match(p_post_id uuid, p_expected jsonb)
returns boolean
language sql
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    jsonb_typeof(p_expected) = 'object',
    false
  ) and public.blog_revision_match_or_null(p_post_id, 'uk', p_expected->'uk')
    and public.blog_revision_match_or_null(p_post_id, 'en', p_expected->'en')
    and public.blog_revision_match_or_null(p_post_id, 'it', p_expected->'it');
$$;

create or replace function public.blog_remove_translation(p_post_id uuid, p_locale text, p_expected jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.has_admin_role(array['super_admin', 'admin', 'content_manager']) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode = 'P0002'; end if;
  if not public.blog_revision_matches(p_post_id, p_locale, p_expected) then
    return jsonb_build_object('kind', 'conflict');
  end if;
  if exists (
    select 1 from public.blog_publications
    where post_id = p_post_id and locale = p_locale and is_published
  ) then
    return jsonb_build_object('kind', 'published');
  end if;
  delete from public.blog_translations where post_id = p_post_id and locale = p_locale;
  update public.blog_posts set updated_at = now(), updated_by = v_actor where id = p_post_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.translation.delete', 'blog_post', p_post_id::text,
      jsonb_build_object('locale', p_locale));
  return jsonb_build_object('kind', 'ok');
end;
$$;

create or replace function public.blog_unpublish_translation(p_post_id uuid, p_locale text, p_expected jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.has_admin_role(array['super_admin', 'admin', 'content_manager']) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode = 'P0002'; end if;
  if not public.blog_revision_matches(p_post_id, p_locale, p_expected) then
    return jsonb_build_object('kind', 'conflict');
  end if;
  update public.blog_publications
    set is_published = false, revision = revision + 1, updated_at = now()
    where post_id = p_post_id and locale = p_locale and is_published;
  if not found then return jsonb_build_object('kind', 'not_published'); end if;
  update public.blog_posts set updated_at = now(), updated_by = v_actor where id = p_post_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.unpublish', 'blog_post', p_post_id::text,
      jsonb_build_object('locale', p_locale));
  return jsonb_build_object('kind', 'ok');
end;
$$;

create or replace function public.blog_unpublish_all(p_post_id uuid, p_expected jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.has_admin_role(array['super_admin', 'admin', 'content_manager']) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode = 'P0002'; end if;
  if not public.blog_post_revisions_match(p_post_id, p_expected) then
    return jsonb_build_object('kind', 'conflict');
  end if;
  update public.blog_publications
    set is_published = false, revision = revision + 1, updated_at = now()
    where post_id = p_post_id and is_published;
  update public.blog_posts set updated_at = now(), updated_by = v_actor where id = p_post_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.unpublish_all', 'blog_post', p_post_id::text, '{}'::jsonb);
  return jsonb_build_object('kind', 'ok');
end;
$$;

create or replace function public.blog_move_to_trash(p_post_id uuid, p_expected jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.has_admin_role(array['super_admin', 'admin', 'content_manager']) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode = 'P0002'; end if;
  if not public.blog_post_revisions_match(p_post_id, p_expected) then
    return jsonb_build_object('kind', 'conflict');
  end if;
  update public.blog_publications
    set is_published = false, revision = revision + 1, updated_at = now()
    where post_id = p_post_id and is_published;
  update public.blog_posts
    set deleted_at = now(), deleted_by = v_actor, updated_at = now(), updated_by = v_actor
    where id = p_post_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.trash', 'blog_post', p_post_id::text, '{}'::jsonb);
  return jsonb_build_object('kind', 'ok');
end;
$$;

create or replace function public.blog_restore(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_post jsonb;
begin
  if v_actor is null or not public.has_admin_role(array['super_admin', 'admin', 'content_manager']) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is not null for update;
  if not found then raise exception 'deleted blog post not found' using errcode = 'P0002'; end if;
  update public.blog_posts
    set deleted_at = null, deleted_by = null, updated_at = now(), updated_by = v_actor
    where id = p_post_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.restore', 'blog_post', p_post_id::text, '{}'::jsonb);
  select public.blog_admin_get(p_post_id) into v_post;
  return v_post;
end;
$$;

create or replace function public.blog_delete_permanently(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.has_admin_role(array['super_admin', 'admin']) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is not null for update;
  if not found then raise exception 'deleted blog post not found' using errcode = 'P0002'; end if;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.delete_permanent', 'blog_post', p_post_id::text, '{}'::jsonb);
  delete from public.blog_posts where id = p_post_id;
  return jsonb_build_object('kind', 'ok');
end;
$$;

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
  if v_actor is null or not public.has_admin_role(array['super_admin', 'admin', 'content_manager']) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode = 'P0002'; end if;
  if p_private_path is null
      or char_length(p_private_path) > 500
      or position(chr(92) in p_private_path) > 0
      or left(p_private_path, char_length(p_post_id::text) + 1) <> p_post_id::text || '/'
      or p_sha256 !~ '^[0-9a-f]{64}$'
      or p_size_bytes < 1 or p_size_bytes > 10485760
      or p_mime not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'invalid blog media registration' using errcode = '22023';
  end if;
  insert into public.blog_media(owner_post_id, private_path, mime, size_bytes, sha256, state, created_by)
    values (p_post_id, p_private_path, p_mime, p_size_bytes, p_sha256, 'verified', v_actor)
    returning * into v_media;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.media.register', 'blog_post', p_post_id::text,
      jsonb_build_object('mediaId', v_media.id, 'mime', p_mime, 'sizeBytes', p_size_bytes));
  return jsonb_build_object('id', v_media.id, 'sha256', v_media.sha256);
end;
$$;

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
  if v_actor is null or not public.has_admin_role(array['super_admin', 'admin', 'content_manager']) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode = 'P0002'; end if;
  insert into public.blog_posts(created_by, updated_by) values (v_actor, v_actor) returning id into v_new;
  for v_translation in
    select * from public.blog_translations where post_id = p_post_id
  loop
    insert into public.blog_translations(
      post_id, locale, slug, title, excerpt, content, cover_media_id, cover_alt,
      seo, categories, tags, previously_published, updated_by
    )
    values (
      v_new, v_translation.locale, '', v_translation.title, v_translation.excerpt,
      v_translation.content, v_translation.cover_media_id, v_translation.cover_alt,
      v_translation.seo, v_translation.categories, v_translation.tags, false, v_actor
    );
  end loop;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.duplicate', 'blog_post', v_new::text,
      jsonb_build_object('sourcePostId', p_post_id));
  return jsonb_build_object('postId', v_new);
end;
$$;

create or replace function public.blog_history(
  p_post_id uuid,
  p_limit integer default 50,
  p_before_at timestamptz default null,
  p_before_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not public.has_admin_role(array['super_admin', 'admin', 'content_manager']) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_limit < 1 or p_limit > 100 then raise exception 'invalid history limit' using errcode = '22023'; end if;
  with entries as (
    select id, actor_id, action, created_at
    from public.audit_logs
    where target_type = 'blog_post'
      and target_id = p_post_id::text
      and action like 'blog.%'
      and (p_before_at is null or (created_at, id) < (p_before_at, p_before_id))
    order by created_at desc, id desc
    limit p_limit + 1
  ), page as (
    select * from entries order by created_at desc, id desc limit p_limit
  )
  select jsonb_build_object(
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id,
        'action', action,
        'actor', actor_id,
        'occurredAt', created_at,
        'result', 'success'
      ) order by created_at desc, id desc)
      from page
    ), '[]'::jsonb),
    'nextCursor', case
      when (select count(*) from entries) > p_limit then (
        select jsonb_build_object('occurredAt', created_at, 'id', id)
        from page order by created_at desc, id desc offset p_limit - 1 limit 1
      )
      else null
    end
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.blog_revision_matches(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.blog_revision_match_or_null(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.blog_post_revisions_match(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.blog_remove_translation(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.blog_unpublish_translation(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.blog_unpublish_all(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.blog_move_to_trash(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.blog_restore(uuid) from public, anon, authenticated;
revoke all on function public.blog_delete_permanently(uuid) from public, anon, authenticated;
revoke all on function public.blog_register_media(uuid, text, text, bigint, text) from public, anon, authenticated;
revoke all on function public.blog_duplicate_post(uuid) from public, anon, authenticated;
revoke all on function public.blog_history(uuid, integer, timestamptz, uuid) from public, anon, authenticated;

grant execute on function public.blog_remove_translation(uuid, text, jsonb) to authenticated;
grant execute on function public.blog_unpublish_translation(uuid, text, jsonb) to authenticated;
grant execute on function public.blog_unpublish_all(uuid, jsonb) to authenticated;
grant execute on function public.blog_move_to_trash(uuid, jsonb) to authenticated;
grant execute on function public.blog_restore(uuid) to authenticated;
grant execute on function public.blog_delete_permanently(uuid) to authenticated;
grant execute on function public.blog_register_media(uuid, text, text, bigint, text) to authenticated;
grant execute on function public.blog_duplicate_post(uuid) to authenticated;
grant execute on function public.blog_history(uuid, integer, timestamptz, uuid) to authenticated;
