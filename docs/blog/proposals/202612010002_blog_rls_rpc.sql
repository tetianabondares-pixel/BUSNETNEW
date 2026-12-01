-- PARTIAL REVIEW DRAFT ONLY. Do not apply to any environment before approval.
-- Partial only: publication, upload, permanent deletion and real adapters
-- are NOT implemented. Never expose this draft as a complete CMS.
-- Requires verified public.has_admin_role(text[]) and public.audit_logs.

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'blog_posts', 'blog_media', 'blog_translations', 'blog_publications',
    'blog_slug_routes', 'blog_publication_media', 'blog_categories',
    'blog_tags', 'blog_post_categories', 'blog_post_tags'
  ] loop
    execute format('create policy %I on public.%I for select to authenticated using (public.has_admin_role(array[''super_admin'', ''admin'', ''content_manager'']))',
      table_name || '_editor_read', table_name);
    execute format('grant select on public.%I to authenticated', table_name);
  end loop;
end;
$$;

-- Call only after locking the parent post. The helper is not client-callable.
create function public.blog_revision_matches(p_post_id uuid, p_locale text, p_expected jsonb)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actual jsonb;
begin
  select jsonb_build_object(
    'translationId', t.id, 'draftVersion', t.version,
    'publicationRevision', case when p.is_published then p.revision else null end
  ) into v_actual
  from public.blog_translations t
  left join public.blog_publications p on p.post_id = t.post_id and p.locale = t.locale
  where t.post_id = p_post_id and t.locale = p_locale;
  if not found then
    v_actual := 'null'::jsonb;
  end if;
  return coalesce(v_actual = p_expected, false);
end;
$$;

create function public.blog_post_revisions_match(p_post_id uuid, p_expected jsonb)
returns boolean
language sql
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    jsonb_typeof(p_expected) = 'object'
    and (select count(*) from jsonb_object_keys(p_expected)) = 3
    and p_expected ?& array['uk', 'en', 'it']
    and public.blog_revision_matches(p_post_id, 'uk', p_expected->'uk')
    and public.blog_revision_matches(p_post_id, 'en', p_expected->'en')
    and public.blog_revision_matches(p_post_id, 'it', p_expected->'it'),
    false
  );
$$;

create function public.blog_create_post(p_locale text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_post_id uuid;
begin
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_locale is null or p_locale not in ('uk', 'en', 'it') then
    raise exception 'invalid blog locale' using errcode = '22023';
  end if;
  insert into public.blog_posts(created_by, updated_by)
    values (v_actor, v_actor) returning id into v_post_id;
  insert into public.blog_translations(post_id, locale, updated_by)
    values (v_post_id, p_locale, v_actor);
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.create', 'blog_post', v_post_id::text, jsonb_build_object('locale', p_locale));
  return jsonb_build_object('postId', v_post_id, 'locale', p_locale);
end;
$$;

create function public.blog_save_draft(
  p_post_id uuid,
  p_locale text,
  p_expected_version bigint,
  p_draft jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_cover_id uuid;
  v_translation_id uuid;
  v_saved public.blog_translations%rowtype;
  v_kind text := 'saved';
  v_now timestamptz := now();
begin
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_post_id is null or p_locale is null or p_locale not in ('uk', 'en', 'it')
      or p_expected_version is null or p_expected_version < 1
      or jsonb_typeof(p_draft) is distinct from 'object'
      or jsonb_typeof(p_draft->'title') is distinct from 'string'
      or jsonb_typeof(p_draft->'translationId') is distinct from 'string'
      or jsonb_typeof(p_draft->'slug') is distinct from 'string'
      or jsonb_typeof(p_draft->'excerpt') is distinct from 'string'
      or jsonb_typeof(p_draft->'coverAlt') is distinct from 'string'
      or jsonb_typeof(p_draft->'content') is distinct from 'array'
      or jsonb_typeof(p_draft->'seo') is distinct from 'object'
      or jsonb_typeof(p_draft->'categories') is distinct from 'array'
      or jsonb_typeof(p_draft->'tags') is distinct from 'array'
      or jsonb_typeof(p_draft->'coverId') not in ('string', 'null')
      or not (p_draft ? 'coverId')
      or char_length(p_draft->>'title') > 300
      or char_length(p_draft->>'slug') > 200
      or char_length(p_draft->>'excerpt') > 2000
      or char_length(p_draft->>'coverAlt') > 500
      or pg_column_size(p_draft) > 1048576 then
    raise exception 'invalid blog draft' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_draft->'categories') entry where jsonb_typeof(entry) <> 'string')
      or exists (select 1 from jsonb_array_elements(p_draft->'tags') entry where jsonb_typeof(entry) <> 'string') then
    raise exception 'invalid blog taxonomy' using errcode = '22023';
  end if;
  v_translation_id := (p_draft->>'translationId')::uuid;
  v_cover_id := (p_draft->>'coverId')::uuid;
  if v_cover_id is not null and not exists (
    select 1 from public.blog_media m
    where m.id = v_cover_id and m.owner_post_id = p_post_id and m.state = 'verified'
  ) then
    raise exception 'invalid blog cover' using errcode = '22023';
  end if;

  perform 1 from public.blog_posts p where p.id = p_post_id and p.deleted_at is null for update;
  if not found then
    raise exception 'blog post not found or deleted' using errcode = 'P0002';
  end if;
  update public.blog_translations t
    set title = p_draft->>'title', slug = p_draft->>'slug', excerpt = p_draft->>'excerpt',
        cover_media_id = v_cover_id, cover_alt = p_draft->>'coverAlt',
        content = p_draft->'content', seo = p_draft->'seo',
        categories = p_draft->'categories', tags = p_draft->'tags',
        version = t.version + 1, updated_at = v_now, updated_by = v_actor
    where t.post_id = p_post_id and t.locale = p_locale
      and t.id = v_translation_id and t.version = p_expected_version
    returning t.* into v_saved;

  if not found then
    select t.* into v_saved from public.blog_translations t
      where t.post_id = p_post_id and t.locale = p_locale;
    if not found then
      raise exception 'blog translation not found' using errcode = 'P0002';
    end if;
    v_kind := 'conflict';
  else
    update public.blog_posts set updated_at = v_now, updated_by = v_actor where id = p_post_id;
    insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
      values (v_actor, 'blog.save', 'blog_post', p_post_id::text,
        jsonb_build_object('locale', p_locale, 'version', v_saved.version));
  end if;

  return jsonb_build_object(
    'kind', v_kind,
    case when v_kind = 'saved' then 'draft' else 'current' end,
    jsonb_build_object(
      'translationId', v_saved.id, 'locale', v_saved.locale, 'slug', v_saved.slug, 'title', v_saved.title,
      'excerpt', v_saved.excerpt, 'content', v_saved.content, 'coverId', v_saved.cover_media_id,
      'coverAlt', v_saved.cover_alt, 'seo', v_saved.seo, 'categories', v_saved.categories,
      'tags', v_saved.tags, 'version', v_saved.version, 'updatedAt', v_saved.updated_at,
      'updatedBy', v_saved.updated_by
    )
  );
end;
$$;

create function public.blog_add_translation(p_post_id uuid, p_locale text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_draft public.blog_translations%rowtype;
begin
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_post_id is null or p_locale is null or p_locale not in ('uk', 'en', 'it') then
    raise exception 'invalid blog locale' using errcode = '22023';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then
    raise exception 'blog post not found or deleted' using errcode = 'P0002';
  end if;
  insert into public.blog_translations(post_id, locale, updated_by)
    values (p_post_id, p_locale, v_actor) returning * into v_draft;
  update public.blog_posts set updated_at = now(), updated_by = v_actor where id = p_post_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.translation.create', 'blog_post', p_post_id::text, jsonb_build_object('locale', p_locale));
  return jsonb_build_object(
    'draft', jsonb_build_object(
      'translationId', v_draft.id, 'locale', v_draft.locale, 'slug', v_draft.slug, 'title', v_draft.title,
      'excerpt', v_draft.excerpt, 'content', v_draft.content, 'coverId', v_draft.cover_media_id,
      'coverAlt', v_draft.cover_alt, 'seo', v_draft.seo, 'categories', v_draft.categories,
      'tags', v_draft.tags, 'version', v_draft.version, 'updatedAt', v_draft.updated_at,
      'updatedBy', v_draft.updated_by
    ),
    'publication', null, 'previouslyPublished', false
  );
end;
$$;

create function public.blog_remove_translation(p_post_id uuid, p_locale text, p_expected jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_post_id is null or p_locale is null or p_locale not in ('uk', 'en', 'it')
      or jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'invalid blog revision' using errcode = '22023';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then
    raise exception 'blog post not found or deleted' using errcode = 'P0002';
  end if;
  if not public.blog_revision_matches(p_post_id, p_locale, p_expected) then
    return jsonb_build_object('kind', 'conflict');
  end if;
  delete from public.blog_translations where post_id = p_post_id and locale = p_locale;
  if not found then
    raise exception 'blog translation not found' using errcode = 'P0002';
  end if;
  update public.blog_posts set updated_at = now(), updated_by = v_actor where id = p_post_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.translation.delete', 'blog_post', p_post_id::text, jsonb_build_object('locale', p_locale));
  return jsonb_build_object('kind', 'ok');
end;
$$;

create function public.blog_unpublish_translation(p_post_id uuid, p_locale text, p_expected jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_post_id is null or p_locale is null or p_locale not in ('uk', 'en', 'it')
      or jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'invalid blog revision' using errcode = '22023';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then
    raise exception 'blog post not found or deleted' using errcode = 'P0002';
  end if;
  if not public.blog_revision_matches(p_post_id, p_locale, p_expected) then
    return jsonb_build_object('kind', 'conflict');
  end if;
  update public.blog_publications
    set is_published = false, revision = revision + 1, updated_at = now()
    where post_id = p_post_id and locale = p_locale and is_published;
  if not found then
    raise exception 'blog translation is not published' using errcode = 'P0002';
  end if;
  update public.blog_posts set updated_at = now(), updated_by = v_actor where id = p_post_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.unpublish', 'blog_post', p_post_id::text, jsonb_build_object('locale', p_locale));
  return jsonb_build_object('kind', 'ok');
end;
$$;

create function public.blog_unpublish_all(p_post_id uuid, p_expected jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_post_id is null or jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'invalid blog revisions' using errcode = '22023';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then
    raise exception 'blog post not found or deleted' using errcode = 'P0002';
  end if;
  if not public.blog_post_revisions_match(p_post_id, p_expected) then
    return jsonb_build_object('kind', 'conflict');
  end if;
  update public.blog_publications
    set is_published = false, revision = revision + 1, updated_at = now()
    where post_id = p_post_id and is_published;
  if not found then
    raise exception 'blog post has no published translations' using errcode = 'P0002';
  end if;
  update public.blog_posts set updated_at = now(), updated_by = v_actor where id = p_post_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.unpublish_all', 'blog_post', p_post_id::text, '{}'::jsonb);
  return jsonb_build_object('kind', 'ok');
end;
$$;

create function public.blog_move_to_trash(p_post_id uuid, p_expected jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_post_id is null or jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'invalid blog revisions' using errcode = '22023';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then
    raise exception 'blog post not found or deleted' using errcode = 'P0002';
  end if;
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

create function public.blog_restore(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is not null for update;
  if not found then
    raise exception 'deleted blog post not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.blog_publications where post_id = p_post_id and is_published) then
    raise exception 'deleted blog post has active publications' using errcode = '23514';
  end if;
  update public.blog_posts
    set deleted_at = null, deleted_by = null, updated_at = now(), updated_by = v_actor
    where id = p_post_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.restore', 'blog_post', p_post_id::text, '{}'::jsonb);
  return jsonb_build_object('kind', 'ok');
end;
$$;

create function public.blog_history(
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
  if auth.uid() is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_post_id is null or p_limit is null or p_limit < 1 or p_limit > 100
      or (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid blog history request' using errcode = '22023';
  end if;
  if not exists (select 1 from public.blog_posts where id = p_post_id) then
    raise exception 'blog post not found' using errcode = 'P0002';
  end if;

  with entries as materialized (
    select id, actor_id, action, created_at
    from public.audit_logs
    where target_type = 'blog_post' and target_id = p_post_id::text
      and action like 'blog.%'
      and (p_before_at is null or (created_at, id) < (p_before_at, p_before_id))
    order by created_at desc, id desc
    limit p_limit + 1
  ), page as materialized (
    select * from entries order by created_at desc, id desc limit p_limit
  )
  select jsonb_build_object(
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'actor', actor_id, 'action', action,
        'occurredAt', created_at, 'result', 'success'
      ) order by created_at desc, id desc) from page
    ), '[]'::jsonb),
    'nextCursor', case when (select count(*) from entries) > p_limit then (
      select jsonb_build_object('occurredAt', created_at, 'id', id)
      from page order by created_at asc, id asc limit 1
    ) else null end
  ) into v_result;
  return v_result;
end;
$$;

create function public.blog_admin_post_json(p_post_id uuid, p_summary boolean)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', p.id, 'createdAt', p.created_at, 'updatedAt', p.updated_at,
    'deletedAt', p.deleted_at, 'lastEditedBy', p.updated_by,
    'translations', coalesce((
      select jsonb_object_agg(t.locale, jsonb_build_object(
        'draft', case when p_summary then jsonb_build_object(
          'translationId', t.id, 'version', t.version, 'title', t.title, 'slug', t.slug,
          'coverId', t.cover_media_id, 'coverAlt', t.cover_alt
        ) else jsonb_build_object(
          'translationId', t.id, 'locale', t.locale, 'slug', t.slug, 'title', t.title,
          'excerpt', t.excerpt, 'content', t.content, 'coverId', t.cover_media_id,
          'coverAlt', t.cover_alt, 'seo', t.seo, 'categories', t.categories,
          'tags', t.tags, 'version', t.version, 'updatedAt', t.updated_at,
          'updatedBy', t.updated_by
        ) end,
        'publication', case when pub.is_published then jsonb_build_object(
          'revision', pub.revision, 'locale', pub.locale, 'slug', pub.slug,
          'title', pub.title, 'excerpt', pub.excerpt, 'publishedAt', pub.published_at,
          'updatedAt', pub.updated_at, 'publishedDraftVersion', pub.published_draft_version
        ) else null end,
        'previouslyPublished', t.previously_published
      ))
      from public.blog_translations t
      left join public.blog_publications pub on pub.post_id = t.post_id and pub.locale = t.locale
      where t.post_id = p.id
    ), '{}'::jsonb)
  )
  from public.blog_posts p where p.id = p_post_id;
$$;

create function public.blog_admin_get(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_post_id is null then
    raise exception 'invalid blog post' using errcode = '22023';
  end if;
  v_result := public.blog_admin_post_json(p_post_id, false);
  if v_result is null then
    raise exception 'blog post not found' using errcode = 'P0002';
  end if;
  return v_result;
end;
$$;

create function public.blog_admin_list(
  p_search text default '',
  p_locale text default 'all',
  p_status text default 'all',
  p_sort text default 'updated',
  p_limit integer default 50,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_result jsonb;
  v_search text;
begin
  if auth.uid() is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_search is null or char_length(p_search) > 200
      or p_locale is null or p_locale not in ('all', 'uk', 'en', 'it')
      or p_status is null or p_status not in ('all', 'published', 'draft', 'unpublished', 'deleted')
      or p_sort is null or p_sort not in ('newest', 'oldest', 'updated')
      or p_limit is null or p_limit < 1 or p_limit > 100
      or (p_cursor_at is null) <> (p_cursor_id is null) then
    raise exception 'invalid blog list request' using errcode = '22023';
  end if;
  v_search := btrim(p_search);

  with eligible as (
    select p.id, case when p_sort = 'updated' then p.updated_at else p.created_at end as sort_at
    from public.blog_posts p
    where ((p_status = 'deleted' and p.deleted_at is not null)
       or (p_status <> 'deleted' and p.deleted_at is null))
      and (
        (v_search = '' and p_locale = 'all' and p_status in ('all', 'deleted'))
        or exists (
          select 1 from public.blog_translations t
          left join public.blog_publications pub on pub.post_id = t.post_id and pub.locale = t.locale
          where t.post_id = p.id and (p_locale = 'all' or t.locale = p_locale)
            and (v_search = '' or strpos(lower(t.title), lower(v_search)) > 0
              or strpos(lower(t.slug), lower(v_search)) > 0)
            and (p_status in ('all', 'deleted')
              or (p_status = 'published' and pub.is_published is true)
              or (p_status = 'draft' and pub.is_published is not true and not t.previously_published)
              or (p_status = 'unpublished' and pub.is_published is not true and t.previously_published))
        )
      )
  ), entries as materialized (
    select id, sort_at from eligible
    where p_cursor_at is null
      or (p_sort = 'oldest' and (sort_at, id) > (p_cursor_at, p_cursor_id))
      or (p_sort <> 'oldest' and (sort_at, id) < (p_cursor_at, p_cursor_id))
    order by case when p_sort = 'oldest' then sort_at end asc,
      case when p_sort <> 'oldest' then sort_at end desc,
      case when p_sort = 'oldest' then id end asc,
      case when p_sort <> 'oldest' then id end desc
    limit p_limit + 1
  ), page as materialized (
    select id, sort_at from entries
    order by case when p_sort = 'oldest' then sort_at end asc,
      case when p_sort <> 'oldest' then sort_at end desc,
      case when p_sort = 'oldest' then id end asc,
      case when p_sort <> 'oldest' then id end desc
    limit p_limit
  )
  select jsonb_build_object(
    'posts', coalesce((
      select jsonb_agg(public.blog_admin_post_json(id, true) order by
        case when p_sort = 'oldest' then sort_at end asc,
        case when p_sort <> 'oldest' then sort_at end desc,
        case when p_sort = 'oldest' then id end asc,
        case when p_sort <> 'oldest' then id end desc)
      from page
    ), '[]'::jsonb),
    'nextCursor', case when (select count(*) from entries) > p_limit then (
      select jsonb_build_object('sortAt', sort_at, 'id', id) from page
      order by case when p_sort = 'oldest' then sort_at end asc,
        case when p_sort <> 'oldest' then sort_at end desc,
        case when p_sort = 'oldest' then id end asc,
        case when p_sort <> 'oldest' then id end desc
      offset p_limit - 1 limit 1
    ) else null end
  ) into v_result;
  return v_result;
end;
$$;

create function public.blog_public_runs(p_runs jsonb)
returns jsonb
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  v_run jsonb;
  v_item jsonb;
  v_result jsonb := '[]'::jsonb;
  v_href text;
begin
  if jsonb_typeof(p_runs) is distinct from 'array' then
    raise exception 'invalid published text' using errcode = '22023';
  end if;
  for v_run in select value from jsonb_array_elements(p_runs) loop
    if jsonb_typeof(v_run) is distinct from 'object'
        or jsonb_typeof(v_run->'text') is distinct from 'string'
        or (v_run ? 'bold' and jsonb_typeof(v_run->'bold') is distinct from 'boolean')
        or (v_run ? 'italic' and jsonb_typeof(v_run->'italic') is distinct from 'boolean')
        or (v_run ? 'href' and jsonb_typeof(v_run->'href') is distinct from 'string') then
      raise exception 'invalid published text run' using errcode = '22023';
    end if;
    v_item := jsonb_build_object('text', v_run->'text');
    if v_run ? 'bold' then v_item := v_item || jsonb_build_object('bold', v_run->'bold'); end if;
    if v_run ? 'italic' then v_item := v_item || jsonb_build_object('italic', v_run->'italic'); end if;
    if v_run ? 'href' then
      v_href := v_run->>'href';
      if v_href ~ '[[:cntrl:]]' or position(chr(92) in v_href) > 0
          or not ((left(v_href, 1) = '/' and left(v_href, 2) <> '//')
            or v_href ~* '^https?://[^/[:space:]?#]+') then
        raise exception 'invalid published link' using errcode = '22023';
      end if;
      v_item := v_item || jsonb_build_object('href', v_run->'href');
    end if;
    v_result := v_result || jsonb_build_array(v_item);
  end loop;
  return v_result;
end;
$$;

create function public.blog_public_content(p_post_id uuid, p_locale text, p_content jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_block jsonb;
  v_item jsonb;
  v_list jsonb;
  v_list_item jsonb;
  v_public_id uuid;
  v_hash text;
  v_result jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_content) is distinct from 'array' then
    raise exception 'invalid published content' using errcode = '22023';
  end if;
  for v_block in select value from jsonb_array_elements(p_content) loop
    if jsonb_typeof(v_block) is distinct from 'object' then
      raise exception 'invalid published block' using errcode = '22023';
    end if;
    case v_block->>'type'
      when 'paragraph', 'quote' then
        v_item := jsonb_build_object('type', v_block->'type', 'runs', public.blog_public_runs(v_block->'runs'));
      when 'heading' then
        if jsonb_typeof(v_block->'level') is distinct from 'number' or v_block->>'level' not in ('2', '3') then
          raise exception 'invalid published heading' using errcode = '22023';
        end if;
        v_item := jsonb_build_object('type', 'heading', 'level', v_block->'level', 'runs', public.blog_public_runs(v_block->'runs'));
      when 'separator' then
        v_item := jsonb_build_object('type', 'separator');
      when 'list' then
        if jsonb_typeof(v_block->'ordered') is distinct from 'boolean'
            or jsonb_typeof(v_block->'items') is distinct from 'array' then
          raise exception 'invalid published list' using errcode = '22023';
        end if;
        v_list := '[]'::jsonb;
        for v_list_item in select value from jsonb_array_elements(v_block->'items') loop
          v_list := v_list || jsonb_build_array(public.blog_public_runs(v_list_item));
        end loop;
        v_item := jsonb_build_object('type', 'list', 'ordered', v_block->'ordered', 'items', v_list);
      when 'image' then
        if jsonb_typeof(v_block->'mediaId') is distinct from 'string'
            or jsonb_typeof(v_block->'alt') is distinct from 'string'
            or length(btrim(v_block->>'alt')) = 0
            or jsonb_typeof(v_block->'caption') is distinct from 'string' then
          raise exception 'invalid published image' using errcode = '22023';
        end if;
        select m.public_id, m.content_hash into v_public_id, v_hash
          from public.blog_publication_media m
          where m.post_id = p_post_id and m.locale = p_locale and m.media_id = (v_block->>'mediaId')::uuid;
        if not found then
          raise exception 'published image is not attached' using errcode = '22023';
        end if;
        v_item := jsonb_build_object(
          'type', 'image', 'url', 'https://www.busnetua.it/blog-media/' || v_public_id::text || '/' || v_hash,
          'alt', v_block->'alt', 'caption', v_block->'caption'
        );
      else
        raise exception 'unsupported published block' using errcode = '22023';
    end case;
    v_result := v_result || jsonb_build_array(v_item);
  end loop;
  return v_result;
end;
$$;

create function public.blog_public_media_url(p_post_id uuid, p_locale text, p_url text)
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_url is null then return null; end if;
  if not exists (
    select 1 from public.blog_publication_media m
    where m.post_id = p_post_id and m.locale = p_locale
      and p_url = 'https://www.busnetua.it/blog-media/' || m.public_id::text || '/' || m.content_hash
  ) then
    raise exception 'published image URL is not attached' using errcode = '22023';
  end if;
  return p_url;
end;
$$;

create function public.blog_public_article_json(p_post_id uuid, p_locale text, p_full boolean)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'postId', pub.post_id, 'status', 'published', 'postDeleted', false,
    'locale', pub.locale, 'slug', pub.slug, 'title', pub.title, 'excerpt', pub.excerpt,
    'publishedAt', pub.published_at, 'updatedAt', pub.updated_at,
    'cover', case when pub.cover_url is null then null else jsonb_build_object(
      'url', public.blog_public_media_url(pub.post_id, pub.locale, pub.cover_url),
      'alt', pub.cover_alt
    ) end
  ) || case when p_full then jsonb_build_object(
    'content', public.blog_public_content(pub.post_id, pub.locale, pub.content),
    'metaTitle', pub.seo->>'metaTitle', 'metaDescription', pub.seo->>'metaDescription',
    'ogTitle', pub.seo->>'ogTitle', 'ogDescription', pub.seo->>'ogDescription',
    'ogImage', public.blog_public_media_url(pub.post_id, pub.locale, pub.og_image_url)
  ) else '{}'::jsonb end
  from public.blog_publications pub
  join public.blog_posts p on p.id = pub.post_id
  where pub.post_id = p_post_id and pub.locale = p_locale
    and pub.is_published and p.deleted_at is null;
$$;

create function public.blog_public_get(p_locale text, p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_post_id uuid;
  v_kind text;
  v_canonical text;
  v_article jsonb;
begin
  if p_locale is null or p_locale not in ('uk', 'en', 'it')
      or p_slug is null or char_length(p_slug) < 1 or char_length(p_slug) > 200 then
    raise exception 'invalid blog route' using errcode = '22023';
  end if;
  select route.post_id, route.kind, pub.slug into v_post_id, v_kind, v_canonical
    from public.blog_slug_routes route
    join public.blog_publications pub on pub.post_id = route.post_id and pub.locale = route.locale
    join public.blog_posts p on p.id = route.post_id
    where route.locale = p_locale and route.slug = p_slug and pub.is_published and p.deleted_at is null;
  if not found then return null; end if;
  if (v_kind = 'canonical' and p_slug <> v_canonical)
      or (v_kind = 'redirect' and p_slug = v_canonical)
      or not exists (
        select 1 from public.blog_slug_routes canonical
        where canonical.post_id = v_post_id and canonical.locale = p_locale
          and canonical.kind = 'canonical' and canonical.slug = v_canonical
      ) then
    raise exception 'inconsistent published blog route' using errcode = '22023';
  end if;
  v_article := public.blog_public_article_json(v_post_id, p_locale, v_kind = 'canonical');
  return jsonb_build_object('kind', case when v_kind = 'canonical' then 'article' else 'redirect' end, 'article', v_article);
end;
$$;

create function public.blog_public_translations(p_post_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_post_id is null then raise exception 'invalid blog post' using errcode = '22023'; end if;
  if exists (
    select 1 from public.blog_publications pub join public.blog_posts p on p.id = pub.post_id
    where pub.post_id = p_post_id and pub.is_published and p.deleted_at is null
      and not exists (
        select 1 from public.blog_slug_routes route
        where route.post_id = pub.post_id and route.locale = pub.locale
          and route.kind = 'canonical' and route.slug = pub.slug
      )
  ) then raise exception 'missing canonical blog route' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(public.blog_public_article_json(pub.post_id, pub.locale, false) order by pub.locale)
    from public.blog_publications pub
    join public.blog_posts p on p.id = pub.post_id
    where pub.post_id = p_post_id and pub.is_published and p.deleted_at is null
  ), '[]'::jsonb);
end;
$$;

create function public.blog_public_list(
  p_locale text default 'all',
  p_limit integer default 50,
  p_before_at timestamptz default null,
  p_before_post uuid default null,
  p_before_locale text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_result jsonb;
begin
  if p_locale is null or p_locale not in ('all', 'uk', 'en', 'it')
      or p_limit is null or p_limit < 1 or p_limit > 100
      or (p_before_at is null) <> (p_before_post is null)
      or (p_before_at is null) <> (p_before_locale is null)
      or (p_before_locale is not null and p_before_locale not in ('uk', 'en', 'it')) then
    raise exception 'invalid public blog list request' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.blog_publications pub join public.blog_posts p on p.id = pub.post_id
    where pub.is_published and p.deleted_at is null and (p_locale = 'all' or pub.locale = p_locale)
      and not exists (
        select 1 from public.blog_slug_routes route
        where route.post_id = pub.post_id and route.locale = pub.locale
          and route.kind = 'canonical' and route.slug = pub.slug
      )
  ) then raise exception 'missing canonical blog route' using errcode = '22023'; end if;
  with entries as materialized (
    select pub.post_id, pub.locale, pub.published_at
    from public.blog_publications pub
    join public.blog_posts p on p.id = pub.post_id
    where pub.is_published and p.deleted_at is null and (p_locale = 'all' or pub.locale = p_locale)
      and (p_before_at is null or (pub.published_at, pub.post_id, pub.locale) < (p_before_at, p_before_post, p_before_locale))
    order by pub.published_at desc, pub.post_id desc, pub.locale desc
    limit p_limit + 1
  ), page as materialized (
    select * from entries order by published_at desc, post_id desc, locale desc limit p_limit
  )
  select jsonb_build_object(
    'articles', coalesce((
      select jsonb_agg(public.blog_public_article_json(post_id, locale, false)
        order by published_at desc, post_id desc, locale desc) from page
    ), '[]'::jsonb),
    'nextCursor', case when (select count(*) from entries) > p_limit then (
      select jsonb_build_object('publishedAt', published_at, 'postId', post_id, 'locale', locale)
      from page order by published_at desc, post_id desc, locale desc
      offset p_limit - 1 limit 1
    ) else null end
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.blog_public_runs(jsonb) from public, anon, authenticated;
revoke all on function public.blog_public_content(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.blog_public_media_url(uuid, text, text) from public, anon, authenticated;
revoke all on function public.blog_public_article_json(uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.blog_admin_post_json(uuid, boolean) from public, anon, authenticated;
revoke all on function public.blog_revision_matches(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.blog_post_revisions_match(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.blog_create_post(text) from public, anon, authenticated;
revoke all on function public.blog_save_draft(uuid, text, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.blog_add_translation(uuid, text) from public, anon, authenticated;
revoke all on function public.blog_remove_translation(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.blog_unpublish_translation(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.blog_unpublish_all(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.blog_move_to_trash(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.blog_restore(uuid) from public, anon, authenticated;
revoke all on function public.blog_history(uuid, integer, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.blog_admin_get(uuid) from public, anon, authenticated;
revoke all on function public.blog_admin_list(text, text, text, text, integer, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.blog_public_get(text, text) from public, anon, authenticated;
revoke all on function public.blog_public_translations(uuid) from public, anon, authenticated;
revoke all on function public.blog_public_list(text, integer, timestamptz, uuid, text) from public, anon, authenticated;
grant execute on function public.blog_create_post(text) to authenticated;
grant execute on function public.blog_save_draft(uuid, text, bigint, jsonb) to authenticated;
grant execute on function public.blog_add_translation(uuid, text) to authenticated;
grant execute on function public.blog_remove_translation(uuid, text, jsonb) to authenticated;
grant execute on function public.blog_unpublish_translation(uuid, text, jsonb) to authenticated;
grant execute on function public.blog_unpublish_all(uuid, jsonb) to authenticated;
grant execute on function public.blog_move_to_trash(uuid, jsonb) to authenticated;
grant execute on function public.blog_restore(uuid) to authenticated;
grant execute on function public.blog_history(uuid, integer, timestamptz, uuid) to authenticated;
grant execute on function public.blog_admin_get(uuid) to authenticated;
grant execute on function public.blog_admin_list(text, text, text, text, integer, timestamptz, uuid) to authenticated;
grant execute on function public.blog_public_get(text, text) to anon, authenticated;
grant execute on function public.blog_public_translations(uuid) to anon, authenticated;
grant execute on function public.blog_public_list(text, integer, timestamptz, uuid, text) to anon, authenticated;

create function public.blog_register_media(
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
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  perform 1 from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode = 'P0002'; end if;
  if p_private_path is null or char_length(p_private_path) > 500
      or position(chr(92) in p_private_path) > 0
      or left(p_private_path, char_length(p_post_id::text) + 1) <> p_post_id::text || '/'
      or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
      or p_size_bytes is null or p_size_bytes < 1 or p_size_bytes > 10485760
      or p_mime not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'invalid blog media registration' using errcode = '22023';
  end if;
  insert into public.blog_media(owner_post_id, private_path, mime, size_bytes, sha256, state, created_by)
    values (p_post_id, p_private_path, p_mime, p_size_bytes, p_sha256, 'verified', v_actor)
  returning * into v_media;
  update public.blog_posts set updated_at = now(), updated_by = v_actor where id = p_post_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values (v_actor, 'blog.media.register', 'blog_post', p_post_id::text,
      jsonb_build_object('mediaId', v_media.id, 'mime', p_mime, 'sizeBytes', p_size_bytes));
  return jsonb_build_object('id', v_media.id, 'sha256', v_media.sha256);
end;
$$;

create function public.blog_duplicate_post(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_new_post uuid;
  v_source public.blog_posts%rowtype;
  v_translation public.blog_translations%rowtype;
  v_media public.blog_media%rowtype;
  v_media_map jsonb := '{}'::jsonb;
  v_cover_id uuid;
  v_block jsonb;
  v_content jsonb := '[]'::jsonb;
  v_old_id uuid;
begin
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin', 'admin', 'content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  select * into v_source from public.blog_posts where id = p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode = 'P0002'; end if;

  insert into public.blog_posts(created_by, updated_by) values(v_actor, v_actor) returning * into v_source;
  v_new_post := v_source.id;

  for v_media in
    select m.* from public.blog_media m
    where m.owner_post_id = p_post_id and m.state = 'verified'
  loop
    insert into public.blog_media(owner_post_id, private_path, mime, size_bytes, sha256, state, created_by)
      values(v_new_post, v_media.private_path, v_media.mime, v_media.size_bytes, v_media.sha256, 'verified', v_actor)
    returning id into v_old_id;
    v_media_map := v_media_map || jsonb_build_object(v_media.id::text, v_old_id);
  end loop;

  for v_translation in
    select * from public.blog_translations where post_id = p_post_id
  loop
    v_cover_id := null;
    if v_translation.cover_media_id is not null then
      v_cover_id := (v_media_map->>(v_translation.cover_media_id::text))::uuid;
    end if;
    v_content := '[]'::jsonb;
    for v_block in select value from jsonb_array_elements(v_translation.content) loop
      if v_block->>'type' = 'image' and v_media_map ? (v_block->>'mediaId') then
        v_block := v_block || jsonb_build_object('mediaId', v_media_map->>(v_block->>'mediaId'));
      elsif v_block->>'type' = 'image' then
        continue;
      end if;
      v_content := v_content || jsonb_build_array(v_block);
    end loop;
    insert into public.blog_translations(
      post_id, locale, slug, title, excerpt, content, cover_media_id, cover_alt,
      seo, categories, tags, previously_published, updated_by
    ) values(
      v_new_post, v_translation.locale, '', v_translation.title, v_translation.excerpt,
      v_content, v_cover_id, v_translation.cover_alt, v_translation.seo,
      v_translation.categories, v_translation.tags, false, v_actor
    );
  end loop;

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
    values(v_actor, 'blog.duplicate', 'blog_post', v_new_post::text,
      jsonb_build_object('sourcePostId', p_post_id));
  return jsonb_build_object('postId', v_new_post);
end;
$$;

create function public.blog_publish_translation(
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
  v_old_canonical text;
  v_media public.blog_media%rowtype;
  v_public_id uuid;
  v_media_id uuid;
begin
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin','admin','content_manager']), false) then
    raise exception 'blog authorization denied' using errcode = '42501';
  end if;
  if p_post_id is null or p_locale not in ('uk','en','it')
      or jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'invalid blog publication request' using errcode = '22023';
  end if;

  perform 1 from public.blog_posts where id=p_post_id and deleted_at is null for update;
  if not found then raise exception 'blog post not found or deleted' using errcode='P0002'; end if;
  if not public.blog_revision_matches(p_post_id,p_locale,p_expected) then
    return jsonb_build_object('kind','conflict');
  end if;

  select * into v_draft from public.blog_translations where post_id=p_post_id and locale=p_locale;
  if not found then raise exception 'blog translation not found' using errcode='P0002'; end if;
  if char_length(btrim(v_draft.title)) < 1 or char_length(v_draft.title)>300
      or char_length(btrim(v_draft.excerpt)) < 1 or char_length(v_draft.excerpt)>2000
      or v_draft.slug !~ '^[^[:space:]#?/\\]+(?:-[^[:space:]#?/\\]+)*$'
      or char_length(v_draft.slug)>200 then
    raise exception 'invalid blog publication draft' using errcode='22023';
  end if;

  if exists (
    select 1 from public.blog_publications other
    where other.post_id<>p_post_id and other.locale=p_locale and other.slug=v_draft.slug and other.is_published
  ) or exists (
    select 1 from public.blog_slug_routes route
    where route.locale=p_locale and route.slug=v_draft.slug
      and route.post_id<>p_post_id
  ) then raise exception 'blog slug is already in use' using errcode='23505'; end if;

  if v_draft.cover_media_id is not null then
    select * into v_media from public.blog_media
      where id=v_draft.cover_media_id and owner_post_id=p_post_id and state='verified';
    if not found or char_length(btrim(v_draft.cover_alt))<1 then
      raise exception 'invalid blog cover publication' using errcode='22023';
    end if;
  end if;
  if exists (
    select 1
    from jsonb_array_elements(v_draft.content) block
    where block->>'type'='image'
      and (
        block->>'mediaId' is null
        or not exists (
          select 1 from public.blog_media m
          where m.owner_post_id=p_post_id and m.state='verified'
            and m.id=(block->>'mediaId')::uuid
        )
      )
  ) then raise exception 'invalid blog content media' using errcode='22023'; end if;

  select pub.slug into v_old_canonical
    from public.blog_publications pub
    where pub.post_id=p_post_id and pub.locale=p_locale and pub.is_published;

  select coalesce(max(pub.revision),0)+1 into v_publication.revision
  from public.blog_publications pub
  where pub.post_id=p_post_id and pub.locale=p_locale;

  delete from public.blog_publication_media where post_id=p_post_id and locale=p_locale;
  for v_media_id in
    select distinct media_id from (
      select v_draft.cover_media_id media_id
      union
      select (v_draft.seo->>'ogImageId')::uuid
      where (v_draft.seo->>'ogImageId') is not null
      union
      select (block->>'mediaId')::uuid
      from jsonb_array_elements(v_draft.content) block
      where block->>'type'='image'
    ) ids where media_id is not null
  loop
    select * into v_media from public.blog_media where id=v_media_id and owner_post_id=p_post_id and state='verified';
    if not found then raise exception 'invalid blog publication media' using errcode='22023'; end if;
    v_public_id:=gen_random_uuid();
    insert into public.blog_publication_media(post_id,locale,media_id,public_id,content_hash,published_path)
      values(p_post_id,p_locale,v_media.id,v_public_id,v_media.sha256,v_media.private_path);
  end loop;

  insert into public.blog_publications(
    post_id,locale,slug,title,excerpt,content,seo,taxonomy,cover_url,cover_alt,og_image_url,
    published_draft_version,revision,is_published,published_at,updated_at,published_by
  )
  values(
    p_post_id,p_locale,v_draft.slug,v_draft.title,v_draft.excerpt,v_draft.content,v_draft.seo,
    jsonb_build_object('categories',coalesce(v_draft.categories,'[]'::jsonb),
      'tags',coalesce(v_draft.tags,'[]'::jsonb)),
    case when v_draft.cover_media_id is null then null
      else 'https://www.busnetua.it/blog-media/' ||
        (select pm.public_id::text||'/'||pm.content_hash
         from public.blog_publication_media pm
         where pm.post_id=p_post_id and pm.locale=p_locale and pm.media_id=v_draft.cover_media_id)
    end,
    nullif(v_draft.cover_alt,''),
    case when v_draft.seo->>'ogImageId' is null then null
      else 'https://www.busnetua.it/blog-media/' ||
        (select pm.public_id::text||'/'||pm.content_hash
         from public.blog_publication_media pm
         where pm.post_id=p_post_id and pm.locale=p_locale
           and pm.media_id=(v_draft.seo->>'ogImageId')::uuid)
    end,
    v_draft.version,v_publication.revision,true,now(),now(),v_actor
  )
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
  if v_old_canonical is not null and v_old_canonical<>v_draft.slug then
    insert into public.blog_slug_routes(locale,slug,post_id,kind)
      values(p_locale,v_old_canonical,p_post_id,'redirect')
    on conflict (locale,slug) do update set post_id=excluded.post_id,kind='redirect';
  end if;

  update public.blog_translations set previously_published=true,updated_at=now(),updated_by=v_actor
    where post_id=p_post_id and locale=p_locale;
  update public.blog_posts set updated_at=now(),updated_by=v_actor where id=p_post_id;
  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
    values(v_actor,'blog.publish','blog_post',p_post_id::text,
      jsonb_build_object('locale',p_locale,'slug',v_draft.slug,'revision',v_publication.revision));
  return jsonb_build_object('kind','published','publication',jsonb_build_object(
    'revision',v_publication.revision,'locale',p_locale,'slug',v_draft.slug,
    'title',v_draft.title,'excerpt',v_draft.excerpt,
    'publishedAt',v_publication.published_at,'updatedAt',v_publication.updated_at,
    'publishedDraftVersion',v_draft.version));
end;
$$;

create function public.blog_delete_permanently(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not coalesce(public.has_admin_role(array['super_admin','admin']), false) then
    raise exception 'blog authorization denied' using errcode='42501';
  end if;
  perform 1 from public.blog_posts where id=p_post_id and deleted_at is not null for update;
  if not found then raise exception 'deleted blog post not found' using errcode='P0002'; end if;
  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
    values(v_actor,'blog.delete_permanent','blog_post',p_post_id::text,'{}'::jsonb);
  delete from public.blog_posts where id=p_post_id;
  return jsonb_build_object('kind','ok');
end;
$$;

revoke all on function public.blog_register_media(uuid, text, text, bigint, text) from public, anon, authenticated;
revoke all on function public.blog_duplicate_post(uuid) from public, anon, authenticated;
revoke all on function public.blog_publish_translation(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.blog_delete_permanently(uuid) from public, anon, authenticated;
grant execute on function public.blog_register_media(uuid, text, text, bigint, text) to authenticated;
grant execute on function public.blog_duplicate_post(uuid) to authenticated;
grant execute on function public.blog_publish_translation(uuid, text, jsonb) to authenticated;
grant execute on function public.blog_delete_permanently(uuid) to authenticated;
