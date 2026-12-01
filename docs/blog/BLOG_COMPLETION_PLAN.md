# План завершения CMS блога BUSNET

Статус: владелец разрешил production без подтверждённого backup. Production SQL, Edge verifier, Git push и Vercel deploy завершены; публичные smoke tests пройдены.

## 1. Текущее состояние

В production уже применены:

- 10 таблиц блога с RLS.
- Два приватных Storage bucket:
  - `blog-drafts-private`.
  - `blog-published-private`.
- Ограниченные policy загрузки и чтения draft-медиа.
- RPC:
  - `blog_create_post`.
  - `blog_save_draft`.
  - `blog_add_translation`.
- Публичные RPC чтения:
  - `blog_public_list`.
  - `blog_public_get`.
  - `blog_public_translations`.

Production SQL теперь содержит все перечисленные RPC блога, включая publication, trusted media registration, removal и permanent deletion. Приложение опубликовано в Vercel, публичные smoke tests пройдены; сценарии с реальной администраторской сессией ещё требуют проверки.

### 1.2 Фактический production-progress

- Применены lifecycle helpers и RPC:
  - `blog_unpublish_translation`.
  - `blog_unpublish_all`.
  - `blog_move_to_trash`.
  - `blog_restore`.
  - `blog_duplicate_post`.
  - `blog_register_media`.
  - `blog_history`.
- Дополнительно применён и прочитан из production:
  - `blog_admin_get`.
  - `blog_admin_list`.
- 2026-11-30 применены точечные миграции:
  - исправлены фильтры поиска, языка и статуса `blog_admin_list`;
  - добавлена keyset-пагинация `blog_public_list` с отбором только canonical опубликованных URL.
- Для публичного adapter добавлены пагинация и проверка формы строк; `npm test` проходит.
- Production блог пока пуст: проверка показала `0` статей и `0` опубликованных языков.
- 30 ноября дополнительно применены и прочитаны обратно production migrations `blog_trusted_media_20261130`, `blog_duplicate_verified_media_20261130`, `blog_public_media_20261130` и `blog_public_article_projection_20261130`. Их production versions отличаются от имён локальных файлов; reconciliation истории остаётся необходимой.
- Edge Function `blog-verify-media` развёрнута с проверкой JWT. Анонимный HTTP запрос вернул 401. Регистрация media из `authenticated` отозвана; новый RPC доступен только `service_role`, а UPDATE/DELETE Storage policy для authenticated отсутствуют.
- 1 декабря применены и прочитаны обратно production migrations `blog_publication_revisions_20261201`, `blog_publish_translation_20261201`, `blog_remove_translation_20261201` и `blog_delete_permanently_20261201`.
- Проверены grants: publish/remove/delete доступны только `authenticated`, publish недоступна `anon`; `blog_register_verified_media` недоступна `authenticated`/`anon` и выдана только `service_role`. Production-блог пуст.
- Все три локальные миграции проверены в PGlite; publish RPC дополнительно проверена на успешную публикацию/публичное чтение, отказ небезопасной ссылки с rollback и ответ-конфликт при устаревшей версии. Это не заменяет проверку на реальном Supabase.
- Миграция 820 исправлена и повторно проверена с ограничениями локальной схемы: запись публикации предшествует media membership, taxonomy соответствует ограничению массива; старые slug становятся redirect и после снятия публикации. Клиент корректно обрабатывает `conflict` без `current`.
- Уточнение предыдущего аудита: локальная core-схема задаёт каскадные внешние ключи от перевода к снимку, маршрутам и публикационным media memberships; тест подтверждает их удаление. Требуется сверить реальные production constraints, прежде чем считать это поведение проверенным там. Сами файлы Storage каскад не удаляет.

### 1.1 Уточнения по уже применённому состоянию

- Development-ветка недоступна на текущем тарифе; владелец разрешил осторожную работу в единственном production-проекте.
- Migration history и определения двух изменённых RPC сверены после применения.
- В PostgreSQL `archive_mode=on`, но это не подтверждает PITR, backup или успешный restore. Владелец отдельно разрешил продолжать без подтверждённого восстановления, понимая риск.
- Реальное production поведение функций с JWT администраторами ещё не проверено; database function definition/readback не заменяет smoke-тест.
- Доверенный Edge verifier скачивает файл, проверяет размер и сигнатуру, вычисляет SHA-256 и вызывает service-only RPC; локальные тесты и анонимный HTTP проверены, но реальный upload с JWT администратора ещё не проверен. Неиспользуемые Storage-объекты пока требуют отдельной очистки.
- Реальный admin JWT flow, публикация статьи с настоящим изображением и Storage download ещё не проверены.
- Free-тариф не предоставляет автоматический backup/PITR; наличие внешней копии и работоспособного восстановления неизвестно. Для Storage нужна отдельная копия файлов.
- Production `blog_public_get`, public-media и publication RPC обновлены. Код развёрнут на Vercel; `/blog/uk`, sitemap, RSS, robots и admin noindex проверены live. Публикаций нет, поэтому реальную статью и медиа пока не проверяли.

## 2. Основной принцип публикации

Черновик и опубликованная версия должны существовать отдельно.

Для каждого языка UK/EN/IT отдельно:

- сохраняются изменения черновика;
- создаётся или обновляется публикационный снимок;
- после публикации посетитель видит снимок старой версии до подтверждения новых изменений;
- черновик и публикация получают независимые ревизии;
- снятие с публикации работает только для выбранного языка;
- перемещение всей статьи в корзину выключает все активные языки;
- восстановление не включает публикации автоматически;
- H1 создаётся из заголовка статьи, а H2/H3 используются только внутри текста.

## 3. Этап A — завершение SQL и миграций

### A1. Зафиксировать и проверить финальную migration-базу

- Завершить миграции в `supabase/migrations`.
- Не использовать файлы из `docs/blog/proposals` как production-файлы.
- Для каждой migration проверить:
  - Supabase migration history;
  - совместимость с production-функциями;
  - синтаксис PGlite;
  - откат только из backup или целевого down-плана.

### A2. Завершить административные RPC

Создать или заменить безопасные RPC:

- `blog_duplicate_post`.
- `blog_remove_translation`.
- `blog_register_media`.
- `blog_publish_translation`.
- `blog_unpublish_translation`.
- `blog_unpublish_all`.
- `blog_move_to_trash`.
- `blog_restore`.
- `blog_delete_permanently`.
- `blog_history`.
- `blog_admin_list`.
- `blog_admin_get`.

Для каждой RPC требуется:

- проверка JWT и активной роли;
- блокировка записи надлежащей строки;
- проверка ожидаемой версии или identity;
- различимые коды конфликта;
- атомарная операция с audit record;
- точная выдача прав;
- успешные операции записывать в `audit_logs`;
- для отказов выбрать один из двух контрактов до реализации:
  - вернуть `{kind:'denied', code:'...'}` или `{kind:'conflict', ...}` без исключения;
  - либо писать отказ во внешний механизм вне основной транзакции.
- Не создавать audit-запись отказа обычным `insert` в той же транзакции перед `raise exception`: исключение откатит всю транзакцию, включая audit-запись.

### A3. Правила удаления и восстановления

- `blog_remove_translation` запрещать для опубликованного языка.
- Требовать сначала `blog_unpublish_translation`.
- Не освобождать slug до снятия публикации и согласованного удаления снимка.
- `blog_restore` должен возвращать восстановленную карточку или полный `BlogPost`, а не только `{kind:'ok'}`.
- Восстановление никогда не включает публикацию автоматически.
- Контракт restore должен совпадать с `BlogAdminRepository.restore()` и интерфейсом.

### A3. Завершить публикационную RPC

`blog_publish_translation` должна атомарно:

- проверить slug выбранного языка;
- проверить H2/H3 и запретить H1 в теле;
- проверить обязательные поля;
- проверить, что медиа принадлежит статье и зарегистрировано как verified;
- отдельно подтвердить проверку фактических байтов/MIME/SHA-256 доверенным сервером — текущая регистрация всё ещё принимает эти сведения от браузера;
- создать `blog_publication_media`;
- создать снимок в `blog_publications`;
- обновить canonical и old-slug redirect routes;
- сохранить публикацию только выбранного языка;
- записать успешный аудит.

Не публиковать, если хотя бы один шаг проверки не прошёл.

### A3.1 Отказоустойчивость публичного чтения

- `blog_public_list` должен пропускать статью с отсутствующим canonical route или невалидным published-блоком.
- `blog_public_get` должен пропускать/возвращать not found только для отсутствующего или снятого маршрута.
- Нестабильная одна строка не должна ронять весь blog list или sitemap.
- Неотдаваемая строка должна отправляться в безопасный server-side лог с post ID, locale, slug и кодом ошибки без содержимого статьи или приватных путей.
- Битую публикацию не использовать для sitemap/RSS и не считать это success-запросом.
- Для sitemap и RSS ошибка отдельной строки не должна превращаться в пустую или ложную успешную страницу: пропускать строку с журналом или отдавать server unavailable после установленного порога ошибок.

### A4. Закончить Storage

- Ограничить upload-путь форматом `{postId}/{uuid}`.
- Проверять реальный MIME и сигнатуру файла.
- Ограничить размер 10 MiB.
- Вычислять SHA-256 на сервере или доверенной Edge Function.
- Не считать upload успешным до записи `blog_media`.
- При ошибке сохранять временный файл не в опубликованном bucket.
- Подготовить cleanup orphaned и retired медиа.
- Не удалять физический файл как часть SQL-транзакции до отдельной проверки.

## 4. Этап B — завершение приложений

### B1. Реальный Supabase repository

- Подключить `SupabaseBlogRepository` ко всем операциям панели.
- Добавить обработку RPC-кодов конфликтов.
- Подключить preview для черновиков с авторизацией.
- Подключить загрузку cover и inline-media.
- Показать реальное время последнего сохранения.
- Не переключать язык до завершения debounce flush.

### B2. Административный интерфейс

Завершить реальные действия:

- создать;
- открыть;
- сохранить;
- добавить перевод;
- удалить перевод;
- копировать текст;
- preview;
- publish;
- publish changes;
- unpublish;
- duplicate;
- move to trash;
- restore;
- permanent delete с ограниченной ролью;
- history.

Каждая функция должна иметь нормальное состояние loading/error/success.
Никакая кнопка не должна оставаться декоративной.

### B3. Public server adapter

Создать server repository через `SUPABASE_URL` и publishable/anon-ключ:

- publishable или anon-ключ допускается для вызова публичных RPC;
- не использовать `SUPABASE_SERVICE_ROLE_KEY` в публичном adapter;
- любые server-only credentials добавлять только после отдельного threat model и для операций, которые действительно требуют elevated access;
- не создавать серверный путь с broad secret ключом для обычного чтения блога.

Адаптер обязан:

- читать только публичные RPC;
- не читать direct draft/media tables в публичном handler;
- выдавать готовый HTML;
- исключать drafts из sitemap/RSS;
- отдавать preview только с авторизацией и noindex;
- кешировать только опубликованные ресурсы;
- выполнять redirect для old slug;
- валидировать canonical hreflang.

Не помещать service-role key или другие privileged credentials в `VITE_*`, браузерный bundle или public endpoint.

## 5. Этап C — SEO и AI Search

### C1. robots.txt

Разрешить поисковые crawlers:

- Googlebot.
- Bingbot.
- OAI-SearchBot.
- Claude-SearchBot.
- PerplexityBot.

Отдельно закрыть или оставить закрытыми по утверждённой политики:

- GPTBot.
- ClaudeBot.
- Google-Extended.

Проверить отсутствие конфликтов WAF, CDN, middleware и Vercel.

### C1.1 Требование бизнес-утверждения

Перед изменением `robots.txt` владелец должен явно подтвердить набор разрешённых и закрытых ботов. Разрешение/запрет GPTBot, ClaudeBot, Google-Extended и AI-Search ботов является продуктово-правовым решением, а не техническим дефолтом.

### C2. Публичная SEO-архитектура

- Уникальный title и description на странице.
- Canonical и hreflang UK/EN/IT.
- `sitemap.xml` только опубликованных URL.
- RSS/Atom новых публикаций.
- `llms.txt` как дополнительное описание ресурса.
- JSON-LD Organization, WebSite, Blog, BlogPosting, BreadcrumbList.
- Даты publication/update и авторство.
- Серверный HTML вместо SPA-only контента.
- Без нескольких H1 и H1 внутри текста.

### C3. Preview

- Требовать авторизованную admin-сессию.
- Добавить `noindex, nofollow`.
- Исключить preview из sitemap и RSS.
- Не допускать cache для preview.
- Не раскрывать draft URL анонимным клиентам.

## 6. Этап D — тестирование перед production

### D1. SQL тесты

- Все таблицы и RLS.
- Все роли: super_admin, admin, content_manager, support, anon.
- Конфликты translation revision.
- Конфликты publication revision.
- Параллельное сохранение.
- Параллельная публикация одного slug.
- Удалённые и восстановленные статьи.
- Публикация по одному языку.
- Отсутствующий и устаревший canonical route.
- Прямой доступ к drafts не должен работать.
- Public RPC не должны возвращать drafts/deleted/private paths.

### D2. Browser тесты

- Create/edit/save.
- Debounce.
- Switch languages только после сохранения.
- Publish/unpublish каждого языка.
- Draft after published article updates.
- Conflict resolution keep-local/use-server.
- Upload cover/inline image.
- Duplicate, trash, restore, permanent delete.
- History pagination.
- Mobile admin editor.
- Preview auth and noindex.

### D3. Production route тесты

- `/blog`.
- `/blog/uk`, `/blog/en`, `/blog/it`.
- Article route.
- Old slug redirect.
- `/sitemap.xml`.
- `/rss.xml`.
- `/llms.txt`.
- `/robots.txt`.
- `/blog-media/{publicId}/{hash}`.
- `/admin/blog`.
- HTTP status, cache, robots headers, canonical, hreflang.

## 7. Этап E — backup и controlled production rollout

Обязательная последовательность production rollout:

1. Создать Supabase development-ветку на основе production migration state.
2. Протестировать migration, RPC, RLS и Storage только на branch.
3. Проверить PITR production-проекта или другой подтверждённый restore-механизм.
4. Перед каждым write-миграционным шагом зафиксировать snapshot/backup и точный migration name.
5. Выполнить миграцию через approved migration channel.
6. Проверить RPC/table/role grants.
7. Выполнить read-only smoke test.
8. Только после успеха перейти к следующему шагу.

Не считать записью backup фразу «backup сохранён». Нужно подтвердить реальную возможность restore/snapshot перед production write step.

Откат production:

- Не удалять таблицы с данными.
- Не удалять Storage bucket с объектами.
- Не откатывать публичные публикации автоматически.
- При неудаче отключить blog adapter и оставить страницу блога unavailable, пока не восстановлена целостность данных.

## 8. Этапы migration в production

Рекомендуемый порядок:

1. Сверить применённые migration/RPC/grants с локальными migration-файлами.
2. Использовать development-ветку, если она доступна; на текущем тарифе её нет, поэтому production-изменения отложены до подтверждения PITR/restore и выполняются только по одному шагу с readback.
3. Завершить lifecycle RPC.
4. Завершить publish/duplicate/media/history RPC.
5. Проверить grants и RLS.
6. Улучшить публичные RPC до отказоустойчивой семантики.
7. Применить публичные RPC и Storage/Media policies без лишних прав.
8. Подключить админский repository.
9. Подключить public server repository с publishable/anon key.
10. Развернуть Preview.
11. Пройти smoke и security тесты.
12. Подтвердить PITR/restore и выполнить production rollout.
13. Проверить robots, sitemap, RSS, canonical и hreflang.

## 9. Критерии готовности

Работа считается готовой только когда выполнено всё:

- Администратор может создать, сохранить, перевести, preview, publish, unpublish, duplicate, restore и delete статью.
- Черновики не индексируются.
- Preview требует авторизацию и noindex.
- Публикации независимы по каждому языку.
- Конфликт версий не перезаписывает чужие данные.
- Медиа валидируются и не раскрывают приватные пути.
- Публичный HTML имеет title, description, canonical, hreflang и JSON-LD.
- Sitemap/RSS не содержат drafts и deleted articles.
- Все тесты проходят.
- Production проверен после реального deployment.
- Есть подтверждённый backup и пошаговый rollback plan.
