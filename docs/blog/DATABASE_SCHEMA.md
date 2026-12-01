# Проект схемы Supabase

## Проверенное состояние

2026-12-01 production blog tables, RPC, RLS/grants и два private Storage buckets были созданы/обновлены миграциями; migration definitions/grants прочитаны обратно. Блог production пуст (0 posts/media/publications). Также read-only проверялись `admin_profiles`, `audit_logs` и `has_admin_role`; глобальная сверка всех grants, индексов и зависимостей не завершена.

Локальная и production-истории миграций отличаются по именам и версиям; нельзя предполагать полное совпадение или запускать `supabase db push` до reconciliation. Локальный `public_content` предназначен для элементов лендинга и не обеспечивает независимые публикации; повторно использовать его для статей небезопасно. Существующий `audit_logs` предназначен для аудита; вторую таблицу успешных событий не создавать без отдельной причины.

## Проект таблиц

`PK` — первичный ключ; `FK` — внешний ключ. Время — `timestamptz`; `now()` означает серверное время. Все UUID, даты и названия ниже — тестовые примеры.

### `blog_posts`

| Поле | Тип и ограничения | Назначение |
|---|---|---|
| `id` | uuid PK DEFAULT `gen_random_uuid()` | общая статья |
| `created_at`, `updated_at` | timestamptz NOT NULL DEFAULT `now()` | даты |
| `created_by`, `updated_by` | uuid FK `auth.users(id)` | автор и последний редактор |
| `deleted_at` | timestamptz NULL | корзина |
| `deleted_by` | uuid NULL FK `auth.users(id)` | удаливший |

Индекс `(deleted_at, updated_at DESC)` для списка. Клиент не изменяет строки напрямую. При перемещении в корзину RPC в одной транзакции отключает все опубликованные переводы и маршруты. Восстановление только очищает `deleted_at/deleted_by`, не публикует.

Пример: `{"id":"00000000-0000-4000-8000-000000000001","created_at":"2026-01-01T10:00:00Z","updated_at":"2026-01-02T10:00:00Z","created_by":"00000000-0000-4000-8000-000000000010","updated_by":"00000000-0000-4000-8000-000000000010","deleted_at":null,"deleted_by":null}`.

### `blog_translations`

| Поле | Тип и ограничения |
|---|---|
| `id` | uuid NOT NULL UNIQUE DEFAULT `gen_random_uuid()`; новый при повторном создании перевода |
| `post_id` | uuid NOT NULL FK `blog_posts(id) ON DELETE CASCADE` |
| `locale` | text NOT NULL CHECK IN (`uk`,`en`,`it`) |
| `version` | bigint NOT NULL DEFAULT 1 CHECK > 0 |
| `slug`, `title`, `excerpt` | text NOT NULL DEFAULT `''`; проверка slug при публикации |
| `content` | jsonb NOT NULL DEFAULT `[]`; CHECK `jsonb_typeof(content) = 'array'` |
| `cover_media_id` | uuid NULL FK `blog_media(id)`, DEFERRABLE INITIALLY DEFERRED |
| `cover_alt` | text NOT NULL DEFAULT `''` |
| `seo` | jsonb NOT NULL DEFAULT object с пустыми SEO-полями и `ogImageId: null`; CHECK object |
| `categories`, `tags` | jsonb NOT NULL DEFAULT `[]`; CHECK array; метки рабочей версии языка |
| `previously_published` | boolean NOT NULL DEFAULT false |
| `updated_at` | timestamptz NOT NULL DEFAULT `now()` |
| `updated_by` | uuid NULL FK `auth.users(id)` |

PK `(post_id, locale)`; индекс `(locale, updated_at DESC)`. Черновой slug может быть незаполнен или совпадать: уникальность маршрута проверяется при публикации в `blog_slug_routes`. Версия изменяется только RPC с ожидаемой версией. Для опубликованной статьи хранится отдельный снимок.

Пример UK: `{"post_id":"00000000-0000-4000-8000-000000000001","locale":"uk","version":2,"slug":"podorozh-do-italii","title":"Подорож до Італії","excerpt":"Поради пасажирам","content":[{"id":"00000000-0000-4000-8000-000000000020","type":"paragraph","runs":[{"text":"Приклад."}]}],"cover_media_id":null,"cover_alt":"","seo":{},"categories":["Маршрути"],"tags":["Італія"],"previously_published":false,"updated_at":"2026-01-02T10:00:00Z","updated_by":"00000000-0000-4000-8000-000000000010"}`. EN и IT — другие строки с тем же `post_id`, собственными `locale`, `slug`, текстом, медиа, SEO и версией; они не публикуются автоматически.

### `blog_publications`

| Поле | Тип и ограничения |
|---|---|
| `post_id`, `locale` | составной PK и FK `(post_id, locale)` → `blog_translations` ON DELETE CASCADE |
| `slug`, `title`, `excerpt` | text NOT NULL; непустые при публикации |
| `content`, `seo`, `taxonomy` | jsonb NOT NULL; снимки, с проверкой допустимой структуры |
| `cover_url`, `cover_alt`, `og_image_url` | text NULL; URL только проверенного публичного media endpoint |
| `published_draft_version` | bigint NOT NULL CHECK > 0 |
| `revision` | bigint NOT NULL DEFAULT 1 CHECK > 0; меняется при каждой публикации и снятии |
| `is_published` | boolean NOT NULL DEFAULT false |
| `published_at`, `updated_at` | timestamptz NOT NULL |
| `published_by` | uuid NULL FK `auth.users(id)` |

UNIQUE `(locale, slug)`; индекс `(locale, is_published, published_at DESC)`. Снимок не обновляется автосохранением. RPC должны увеличивать `revision` при каждом изменении состояния или содержимого публикации и сохранять строку при снятии с публикации, чтобы повторная публикация не вернула старую ревизию. Публичный SELECT допускается исключительно для `is_published=true`; прямые записи запрещены. RPC корзины обязан в той же транзакции отключить снимки до фиксации `deleted_at`, иначе RLS снимка недостаточна. Роль автора не следует отдавать публично без подтверждённых данных.

Пример: `{"post_id":"00000000-0000-4000-8000-000000000001","locale":"uk","slug":"podorozh-do-italii","title":"Подорож до Італії","excerpt":"Поради пасажирам","content":[],"seo":{},"taxonomy":[],"cover_url":null,"cover_alt":null,"og_image_url":null,"published_draft_version":2,"is_published":true,"published_at":"2026-01-03T10:00:00Z","updated_at":"2026-01-03T10:00:00Z","published_by":"00000000-0000-4000-8000-000000000010"}`.

### `blog_slug_routes`

Единый реестр канонических и старых адресов необходим, чтобы старый slug одной статьи нельзя было занять другой статьёй. `locale text NOT NULL CHECK IN (...)`, `slug text NOT NULL`, `post_id uuid NOT NULL`, `kind text NOT NULL CHECK IN ('canonical','redirect')`, `created_at timestamptz NOT NULL DEFAULT now()`. PK `(locale, slug)`; FK `(post_id,locale)` → `blog_publications(post_id,locale) ON DELETE CASCADE`; частичный UNIQUE `(post_id,locale) WHERE kind='canonical'`. Публичный SELECT только если соответствующий снимок опубликован. При смене slug RPC атомарно резервирует новый путь, старый переводит в redirect; цикл/перенаправление на тот же slug запрещён. При снятии с публикации записи можно сохранить, но публичный SELECT должен скрывать их.

Пример: `{"locale":"uk","slug":"staryi-shliakh","post_id":"00000000-0000-4000-8000-000000000001","kind":"redirect","created_at":"2026-01-04T10:00:00Z"}`.

### `blog_media`

`id uuid PK DEFAULT gen_random_uuid()`, `owner_post_id uuid NOT NULL FK blog_posts(id) ON DELETE CASCADE`, `private_path text NOT NULL UNIQUE`, `mime text NOT NULL CHECK IN ('image/jpeg','image/png','image/webp')`, `size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760)`, `sha256 text NOT NULL CHECK длина 64`, `state text NOT NULL CHECK IN ('uploaded','verified','retired')`, `created_at timestamptz NOT NULL DEFAULT now()`, `created_by uuid FK auth.users(id)`. Индекс `(owner_post_id,state)`. MIME и расширение сами по себе не доказывают содержимое: сервер декодирует файл и проверяет формат и размеры. Размер 10 MiB — проектное ограничение, требует согласования.

Пример: `{"id":"00000000-0000-4000-8000-000000000030","owner_post_id":"00000000-0000-4000-8000-000000000001","private_path":"posts/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000030","mime":"image/webp","size_bytes":120000,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","state":"verified","created_at":"2026-01-02T10:00:00Z","created_by":"00000000-0000-4000-8000-000000000010"}`.

### `blog_publication_media`

`post_id uuid`, `locale text`, `media_id uuid`, `public_id uuid DEFAULT gen_random_uuid()`, `content_hash text`, `published_path text`, `created_at timestamptz DEFAULT now()`, все NOT NULL; PK `(post_id,locale,media_id)`, UNIQUE `public_id`, FK `(post_id,locale)` → `blog_publications` ON DELETE CASCADE, FK `media_id` → `blog_media` NO ACTION DEFERRABLE INITIALLY DEFERRED. Это приватное соответствие к проверенной копии. Публичный endpoint раскрывает байты только после проверки активной публикации; прямого публичного доступа к путям нет. При удалении снимка либо отключении публикации endpoint перестаёт отдавать файл.

Пример: `{"post_id":"00000000-0000-4000-8000-000000000001","locale":"uk","media_id":"00000000-0000-4000-8000-000000000030","public_id":"00000000-0000-4000-8000-000000000040","content_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","published_path":"publications/00000000-0000-4000-8000-000000000040","created_at":"2026-01-03T10:00:00Z"}`.

### Категории и теги

Проект: `blog_categories(id uuid PK DEFAULT gen_random_uuid(), slug text NOT NULL UNIQUE, name jsonb NOT NULL CHECK object, created_at timestamptz NOT NULL DEFAULT now())` и `blog_tags` с теми же полями. Названия `name` — подтверждённые переводы `{"uk":"Маршрути","en":"Routes","it":"Percorsi"}`; конкретные правила пустых названий подлежат проверке.

Связи: `blog_post_categories(post_id uuid FK blog_posts ON DELETE CASCADE, category_id uuid FK blog_categories ON DELETE RESTRICT, PRIMARY KEY(post_id,category_id))`; `blog_post_tags` аналогично с `tag_id`. Обратные индексы `(category_id,post_id)` и `(tag_id,post_id)`. Пример категории: `{"id":"00000000-0000-4000-8000-000000000050","slug":"routes","name":{"uk":"Маршрути","en":"Routes","it":"Percorsi"},"created_at":"2026-01-01T10:00:00Z"}`. Пример тега: `{"id":"00000000-0000-4000-8000-000000000051","slug":"italy","name":{"uk":"Італія","en":"Italy","it":"Italia"},"created_at":"2026-01-01T10:00:00Z"}`. Связь: `{"post_id":"00000000-0000-4000-8000-000000000001","category_id":"00000000-0000-4000-8000-000000000050"}` либо `{"post_id":"00000000-0000-4000-8000-000000000001","tag_id":"00000000-0000-4000-8000-000000000051"}`. Публичный снимок хранит названия на момент публикации, а не читает неопубликованные изменения таксономии.

Открытый вопрос: текущий UI принимает свободные текстовые категории и теги для каждого языка, а нормализованные таблицы предполагают общие ID статьи. Нельзя автоматически считать похожие строки переводами одной сущности. До внедрения нужен согласованный механизм сопоставления и тесты; черновые массивы выше сохраняют введённый текст без потерь.

`audit_logs` существующая: `id uuid PK`, `actor_id uuid FK auth.users`, `action text`, `target_type text`, `target_id text`, `metadata jsonb DEFAULT '{}'`, `created_at timestamptz DEFAULT now()`. Пример: `{"id":"00000000-0000-4000-8000-000000000060","actor_id":"00000000-0000-4000-8000-000000000010","action":"blog.publish","target_type":"blog_post","target_id":"00000000-0000-4000-8000-000000000001","metadata":{"locale":"uk","version":2},"created_at":"2026-01-03T10:00:00Z"}`.

RLS и права production blog tables описаны в [RLS_SECURITY.md](RLS_SECURITY.md) и применены миграциями. Локальные SQL regressions проверяют ограничения и конкурентные операции в PGlite; admin JWT tests против production остаются незавершёнными.
