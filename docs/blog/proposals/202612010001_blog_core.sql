-- REVIEW DRAFT ONLY. Do not apply to any environment before approval.
-- No RPC, grants, Storage, or public access are enabled by this draft.
-- Requires verified auth.users and gen_random_uuid() in the target environment.

create table public.blog_posts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  constraint blog_posts_deleted_actor_check check (deleted_at is not null or deleted_by is null)
);
create index blog_posts_deleted_updated_idx on public.blog_posts (deleted_at, updated_at desc);

create table public.blog_media (
  id uuid primary key default gen_random_uuid(),
  owner_post_id uuid not null references public.blog_posts(id) on delete cascade,
  private_path text not null unique,
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  state text not null check (state in ('uploaded', 'verified', 'retired')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id)
);
create index blog_media_owner_state_idx on public.blog_media (owner_post_id, state);

create table public.blog_translations (
  id uuid not null unique default gen_random_uuid(),
  post_id uuid not null references public.blog_posts(id) on delete cascade,
  locale text not null check (locale in ('uk', 'en', 'it')),
  version bigint not null default 1 check (version > 0),
  slug text not null default '',
  title text not null default '',
  excerpt text not null default '',
  content jsonb not null default '[]'::jsonb check (jsonb_typeof(content) = 'array'),
  cover_media_id uuid references public.blog_media(id) deferrable initially deferred,
  cover_alt text not null default '',
  seo jsonb not null default '{"metaTitle":"","metaDescription":"","ogTitle":"","ogDescription":"","ogImageId":null}'::jsonb check (jsonb_typeof(seo) = 'object'),
  categories jsonb not null default '[]'::jsonb check (jsonb_typeof(categories) = 'array'),
  tags jsonb not null default '[]'::jsonb check (jsonb_typeof(tags) = 'array'),
  previously_published boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  primary key (post_id, locale)
);
create index blog_translations_locale_updated_idx on public.blog_translations (locale, updated_at desc);

create table public.blog_publications (
  post_id uuid not null,
  locale text not null,
  slug text not null check (char_length(slug) between 1 and 200),
  title text not null check (length(btrim(title)) > 0),
  excerpt text not null check (length(btrim(excerpt)) > 0),
  content jsonb not null check (jsonb_typeof(content) = 'array'),
  seo jsonb not null check (jsonb_typeof(seo) = 'object'),
  taxonomy jsonb not null check (jsonb_typeof(taxonomy) = 'array'),
  cover_url text,
  cover_alt text,
  og_image_url text,
  published_draft_version bigint not null check (published_draft_version > 0),
  revision bigint not null default 1 check (revision > 0),
  is_published boolean not null default false,
  published_at timestamptz not null,
  updated_at timestamptz not null,
  published_by uuid references auth.users(id),
  primary key (post_id, locale),
  unique (locale, slug),
  foreign key (post_id, locale) references public.blog_translations(post_id, locale) on delete cascade,
  check (cover_url is null or (cover_alt is not null and length(btrim(cover_alt)) > 0))
);
create index blog_publications_locale_status_date_idx
  on public.blog_publications (locale, is_published, published_at desc);

create table public.blog_slug_routes (
  locale text not null check (locale in ('uk', 'en', 'it')),
  slug text not null check (char_length(slug) between 1 and 200),
  post_id uuid not null,
  kind text not null check (kind in ('canonical', 'redirect')),
  created_at timestamptz not null default now(),
  primary key (locale, slug),
  foreign key (post_id, locale) references public.blog_publications(post_id, locale) on delete cascade
);
create unique index blog_slug_routes_one_canonical_idx
  on public.blog_slug_routes (post_id, locale) where kind = 'canonical';

create table public.blog_publication_media (
  post_id uuid not null,
  locale text not null,
  media_id uuid not null references public.blog_media(id) deferrable initially deferred,
  public_id uuid not null unique default gen_random_uuid(),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  published_path text not null,
  created_at timestamptz not null default now(),
  primary key (post_id, locale, media_id),
  foreign key (post_id, locale) references public.blog_publications(post_id, locale) on delete cascade
);

create table public.blog_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name jsonb not null check (jsonb_typeof(name) = 'object'),
  created_at timestamptz not null default now()
);
create table public.blog_tags (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name jsonb not null check (jsonb_typeof(name) = 'object'),
  created_at timestamptz not null default now()
);
create table public.blog_post_categories (
  post_id uuid not null references public.blog_posts(id) on delete cascade,
  category_id uuid not null references public.blog_categories(id) on delete restrict,
  primary key (post_id, category_id)
);
create index blog_post_categories_reverse_idx on public.blog_post_categories (category_id, post_id);
create table public.blog_post_tags (
  post_id uuid not null references public.blog_posts(id) on delete cascade,
  tag_id uuid not null references public.blog_tags(id) on delete restrict,
  primary key (post_id, tag_id)
);
create index blog_post_tags_reverse_idx on public.blog_post_tags (tag_id, post_id);

alter table public.blog_posts enable row level security;
alter table public.blog_media enable row level security;
alter table public.blog_translations enable row level security;
alter table public.blog_publications enable row level security;
alter table public.blog_slug_routes enable row level security;
alter table public.blog_publication_media enable row level security;
alter table public.blog_categories enable row level security;
alter table public.blog_tags enable row level security;
alter table public.blog_post_categories enable row level security;
alter table public.blog_post_tags enable row level security;

revoke all on public.blog_posts, public.blog_media, public.blog_translations,
  public.blog_publications, public.blog_slug_routes, public.blog_publication_media,
  public.blog_categories, public.blog_tags, public.blog_post_categories, public.blog_post_tags
  from public, anon, authenticated;
