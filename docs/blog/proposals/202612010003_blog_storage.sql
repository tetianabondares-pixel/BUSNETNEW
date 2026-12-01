-- PARTIAL REVIEW DRAFT ONLY. Do not apply to any environment before approval.
-- Private bucket definitions only: upload authorization, verification,
-- publication preparation, media proxy integration and cleanup are NOT built.
-- Do not apply until Storage policies and the complete workflow are reviewed.

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'storage' and c.relname = 'objects' and c.relrowsecurity
  ) then
    raise exception 'Storage objects RLS must be enabled';
  end if;
  if exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'storage' and tablename = 'objects'
  ) then
    raise exception 'Review existing Storage object policies before adding blog buckets';
  end if;
  if exists (
    select 1 from storage.buckets
    where id in ('blog-drafts-private', 'blog-published-private')
       or name in ('blog-drafts-private', 'blog-published-private')
  ) then
    raise exception 'A proposed blog bucket already exists; review it instead of overwriting';
  end if;

  insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
    values
      ('blog-drafts-private', 'blog-drafts-private', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp']),
      ('blog-published-private', 'blog-published-private', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp']);
end;
$$;
