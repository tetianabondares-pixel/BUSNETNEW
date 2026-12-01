# Роли и политики

## Установлено

Production read-only SQL подтвердил, что `admin_profiles` содержит `user_id`, `role`, `active`, `created_at`, а роли ограничены `super_admin`, `admin`, `content_manager`, `support`, `provider_operator`. Действующая `public.has_admin_role(text[])` — `SECURITY DEFINER`, владелец `postgres`, проверяет `auth.uid()`, активный профиль и указанную роль. EXECUTE есть у `anon` и `authenticated`, но CREATE в схеме `public` у этих ролей нет. Проверки отдельных RPC и общей конфигурации прав это не заменяет. Локальная `is_admin()` слишком широка для блога: принимает любую активную роль.

Действующая policy `audit_logs` разрешает чтение `super_admin`, `admin`, `support`; `content_manager` в неё не входит. Не расширять эту policy ради блога: отдельный `blog_history` должен выдавать только разрешённую проекцию после проверки роли.

Доступ к маршруту защищает существующий `RequireAdminAuth`, а меню дополнительно ограничено тремя ролями. Это UI-контроль, не защита базы; серверные проверки всё равно обязательны.

## Blog production policies

Блоговые таблицы и policies применены в production. Прямые клиентские записи закрыты, публичное чтение выполняется ограниченными RPC, а `blog_register_verified_media` доступна только `service_role`. `blog_publish_translation`, `blog_remove_translation` и `blog_delete_permanently` проверены по grants: доступны `authenticated`, не `anon`. Проверка function definitions/grants не заменяет smoke-test с реальным admin JWT.

| Таблица | Предлагаемая policy | SELECT | Запись |
|---|---|---|---|
| `blog_posts` | `blog_posts_editor_read` | authenticated, три роли | только RPC |
| `blog_translations` | `blog_translations_editor_read` | authenticated, три роли | только RPC |
| `blog_publications` | `blog_publications_editor_read` | authenticated, три роли | только RPC |
| `blog_slug_routes` | `blog_slug_routes_editor_read` | authenticated, три роли | только RPC |
| `blog_media` | `blog_media_editor_read` | authenticated, три роли | только проверенный сервер/RPC |
| `blog_publication_media` | `blog_publication_media_editor_read` | authenticated, три роли | только проверенный сервер/RPC |
| `blog_categories`, `blog_tags` | `blog_categories_editor_read`, `blog_tags_editor_read` | authenticated, три роли | только RPC |
| `blog_post_categories`, `blog_post_tags` | `blog_post_categories_editor_read`, `blog_post_tags_editor_read` | authenticated, три роли | только RPC |

Все policies SELECT используют `public.has_admin_role(ARRAY['super_admin','admin','content_manager'])` после проверки фактической функции. Включить RLS и отозвать прямые INSERT/UPDATE/DELETE у `PUBLIC`, `anon`, `authenticated`; RLS не заменяет SQL grants. Ни черновик, ни приватные пути не выдаются анонимно.

Для посетителей используются ограниченные `blog_public_list`, `blog_public_get`, `blog_public_translations` RPC с безопасной проекцией только активных публикаций, без `published_by`, приватных путей и служебных полей. `blog_public_routes` отдельной функцией не реализована. Не выдавать анониму SELECT всей строки публикации или приватной таблицы медиа.

`SECURITY DEFINER` использует минимального владельца, фиксированный `search_path`, квалифицированные имена, явные проверки `auth.uid()`/active/role и `REVOKE EXECUTE FROM PUBLIC`; параметры валидируются до изменения. Запретить вызов административных RPC через `anon`. Ограничение окончательного удаления `super_admin`/`admin` реализуется сервером, а не только отключённой кнопкой.

При публикации из опубликованных разрешены только допустимые H2/H3, `http/https` и безопасные внутренние пути, действительные медиа; HTML и произвольный JSON нельзя доверять. Все пользовательские значения экранируются рендерером.

## Предпросмотр

Авторизованный endpoint preview черновика пока не реализован. Он должен проверять bearer/session и текущую активную роль на каждый запрос, а также POST/GET-доступ к нужной статье. Не использовать угадываемую ссылку или `noindex` как авторизацию. Ответ и изображения: `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow`; никаких записей в sitemap. В браузере не хранится сервисный ключ.

## Аудит

Успешные действия и публикация записываются непосредственно в существующий `audit_logs` в той же транзакции. `content_manager` не обязательно может читать весь `audit_logs`: отдельный `blog_history` RPC должен фильтровать только события статьи и минимальную проекцию после проверки роли. Нельзя расширять глобальную policy журнала без анализа.

Откат транзакции откатывает и запись в неё; ошибки отдельно регистрируются в серверном защищённом журнале без текста черновиков, токенов и персональных данных. Такой журнал не выдаётся за атомарный аудит.
