# RPC блога

Ниже кратко описан production contract. Blog RPC применены, definitions/grants проверены; [частичный SQL-черновик](proposals/202612010002_blog_rls_rpc.sql) — историческая версия, не применять. Административные функции требуют JWT, `auth.uid()`, активный `admin_profiles` и разрешённую blog role; `blog_delete_permanently` ограничена `super_admin`/`admin`. Grants проверялись read-back, но реальный admin JWT flow ещё не smoke-tested.

| RPC | Вход | Результат | Проверки и аудит |
|---|---|---|---|
| `blog_create_post` | `p_locale text` | `{postId, locale}`; draft запрашивается отдельно | locale; атомарно создать статью и перевод; `blog.create` |
| `blog_duplicate_post` | `p_post_id uuid` | новая статья и черновики | источник не в корзине; новые ID; `is_published=false`; `blog.duplicate` |
| `blog_add_translation` | `p_post_id uuid, p_locale text` | draft | статья не удалена, язык отсутствует; `blog.translation.create` |
| `blog_remove_translation` | `p_post_id uuid, p_locale text, p_expected jsonb` | успех/конфликт | проверить identity и ревизии, удалить только выбранный язык; `blog.translation.delete` |
| `blog_save_draft` | `p_post_id uuid, p_locale text, p_expected_version bigint, p_draft jsonb` | `{kind:'saved',draft}` или `{kind:'conflict',current}` | `UPDATE ... WHERE id=p_draft.translationId AND version=p_expected_version`, валидация полей и медиа, version + 1; `blog.save` только при успехе |
| `blog_publish_translation` | `p_post_id uuid, p_locale text, p_expected jsonb, p_prepared_media jsonb` | `{kind:'published',publication}` или `{kind:'conflict',current}` | блокировка статьи/перевода, проверка identity, ревизий, slug, снимка, медиа и их хеша; реестр URL, снимок и `blog.publish` атомарны |
| `blog_unpublish_translation` | `p_post_id uuid, p_locale text, p_expected jsonb` | успех/конфликт | identity и ревизии выбранного языка; `is_published=false`; `blog.unpublish` |
| `blog_unpublish_all` | `p_post_id uuid, p_expected jsonb` | успех/конфликт | проверить точный набор языков и их ревизии до изменения; `blog.unpublish_all` |
| `blog_move_to_trash` | `p_post_id uuid, p_expected jsonb` | успех/конфликт | блокировать статью и переводы, проверить точный набор языков и их ревизии, отключить публикации; `blog.trash` |
| `blog_restore` | `p_post_id uuid` | восстановленная статья | только из корзины; публикации остаются выключенными; `blog.restore` |
| `blog_delete_permanently` | `p_post_id uuid` | успех | ограниченная роль, только корзина; безопасный план очистки файлов; `blog.delete_permanent` |
| `blog_history` | `p_post_id uuid, p_limit integer, p_before_at timestamptz, p_before_id uuid` | `{events,nextCursor}` | role, только события блога этого поста, без metadata и расширения global audit policy; курсор содержит время и ID |
| `blog_admin_list`, `blog_admin_get` | фильтры и курсор/`p_post_id` | страница карточек/полная статья | role, поисковые фильтры, сортировки и лимит 100; список без содержимого и SEO |
| `blog_admin_share_analytics` | `p_post_id uuid` | агрегаты по языку/каналу: клики, копирования, переходы | только `super_admin`, `admin`, `content_manager`; без пользовательских идентификаторов |
| `blog_register_verified_media` | verified metadata | media ID | вызывается только доверенным verifier через `service_role`; прямой client registration закрыт |

Публичные RPC `blog_public_list`, `blog_public_get` и `blog_public_translations` возвращают только активные снимки неудалённых статей и ограниченный набор полей. Список использует keyset-pagination; старый slug перенаправляется только пока translation опубликован. Отдельная `blog_public_routes()` не реализована. Production blog сейчас пуст, поэтому ответы с реальными публикациями ещё не проверены.

Публичный endpoint `POST /api/blog-share` принимает только `share_click`, `copy_link` и `share_visit` для опубликованных статей. Он вызывает `blog_track_share_event`; прямой доступ к таблице закрыт. Share URL размечаются фиксированными UTM-параметрами для определения фактических переходов, а клики и успешное копирование считаются отдельными событиями. Схема Supabase описана в `20261201130305_blog_share_analytics.sql` и применена к связанному Supabase-проекту (версия миграции `20261201130305`).

Доступ к внутренним helper-функциям и таблицам для анонима закрыт. В публичных блоках оставляются только разрешённые поля, заголовки H2–H3 и ссылки с ограничением схемы; изображения сопоставляются с опубликованными медиа и не раскрывают приватные пути. Адрес медиа жёстко привязан к `https://www.busnetua.it`. SQL-regression tests и публичные HTTP smoke tests проходят; реальные admin upload/publish сценарии не проверены.

При смене slug единый PK `(locale,slug)` таблицы `blog_slug_routes` блокирует конфликт с уже занятым canonical **или** старым redirect. Операция проверяет резервирование и обновляет маршрут/снимок в той же транзакции; откат оставляет прежний адрес.

`p_prepared_media` — не доверенный клиентский список путей. Сервер обязан независимо проверить заранее подготовленные приватные объекты, их хеш, привязку к посту и права; затем RPC под блокировкой подтверждает подготовленный набор. Физическое копирование не является частью SQL-транзакции.

## Расхождения с текущим интерфейсом

`SupabaseBlogRepository` передаёт `translationId`, `draftVersion` и `publicationRevision` для операций с переводом. Для действий над всей статьёй передаётся полный набор UK/EN/IT с `null` для отсутствующих языков. Сервер проверяет токен; конфликт показывается редактору и не считается успехом. `uploadMedia` также получает `postId` и использует trusted verifier. Авторизованный preview черновика пока отсутствует.

Ошибки авторизации, валидации, конфликта маршрута и сбоя хранилища должны иметь различимые коды; исключения нельзя превращать в успешный пустой результат. Логи ошибок вне транзакции очищать от токенов и содержимого статей.

`blog_save_draft` и `blog_publish_translation` проверяют ожидаемую версию и содержимое по production contract; опубликованные блоки/медиа дополнительно проверяются перед публикацией. Эти проверки покрыты PGlite regression tests, но не реальными admin JWT запросами к production.

`blog_history` сейчас возвращает только успешные транзакционные события; неудачи требуют отдельного защищённого журнала. В production у `audit_logs` на момент read-only проверки был только первичный индекс: перед запуском необходимо оценить объём и подготовить безопасное индексирование `(target_type, target_id, created_at, id)` без блокировки существующей работы.
