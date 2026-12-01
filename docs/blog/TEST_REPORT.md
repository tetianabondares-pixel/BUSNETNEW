# Проверки и незакрытые пункты

Дата: 2026-12-01.

| Область | Результат |
|---|---|
| `npm test` | 75/75 прошли; включая SQL с локальной core-схемой, ревизии, дублирование медиа, featured endpoint и trusted verifier с заглушками |
| `npm run build` | прошёл; Vite сообщает о большом JS chunk (~1.55 MB minified) |
| Landing blog teaser | Playwright: 3 тестовые карточки и локализованные links; grid = 3/2/1/1 columns at 1440/768/375/320 px, no horizontal overflow. Production endpoint for uk/en/it returns `{"articles":[]}` while the blog is empty |
| `git diff --check` | прошёл |
| Медиа endpoint | локальные моки: активность публикации, 404/503, отсутствие кеширования, сигнатура и hash, отклонение неверного ввода; файл 5 MiB передан по локальному HTTP потоком. Реальный Storage, пределы платформы и потоковая передача на Vercel не проверены |
| Локальная UI-проверка с тестовым репозиторием | проверены блоки, ссылки, обложка, SEO, перевод, копирование, сохранение, конфликт, SPA guard, корзина, мобильная ширина 375 px |
| `/admin/blog` без сессии | локальный browser перешёл на `/admin/login`; роли с реальными сессиями не проверены |
| Черновик SQL схемы | ограниченные проверки во встроенном PostgreSQL PGlite с заглушками `auth.users`, `anon`, `authenticated`: создание 10 таблиц с RLS, отсутствие grants, каскад при удалении, ограничения locale, slug и MIME |
| Частичный SQL RLS/RPC | PGlite с заглушками: создание/сохранение, добавление и удаление перевода, конфликт устаревшей версии и повторно созданного перевода, снятие одного/всех языков, конфликт нового языка, корзина, восстановление без публикации, запрет для `support`, неактивного администратора и анонима, запрет прямых изменений и внутренних функций, откат при ошибке аудита |
| Частичный SQL Storage | PGlite с заглушкой Storage: два приватных bucket и ограничения; отказ при выключенном RLS, существующих object policies и конфликтующих bucket без изменения существующей записи. В Supabase не применялся |
| История блога | PGlite с заглушками: постраничное чтение с одинаковым временем, только события указанной статьи и без metadata; `content_manager` без глобального доступа к журналу, запрет для `support` |
| Административное чтение | PGlite с заглушками: компактные карточки без текста/SEO, полная статья, поиск с буквальным `%`, фильтры языков и статусов, все сортировки и курсоры при одинаковом времени, запрет для `support` |
| Публичное чтение | Ранее проверено в PGlite с заглушками. В production применены `blog_public_list` keyset-pagination и отбор по опубликованной canonical route; функцию прочитали обратно. Живых публикаций сейчас нет, поэтому реальные страницы и cursor на данных не проверены |
| Public media migration | RPC/Storage policy применены в production и прочитаны обратно; действительные публикации и реальные Storage-объекты пока не проверены |
| Public projection migration | Проекция применена; проверены отсутствие публичных прав у helper и null для отсутствующей статьи. Реальную опубликованную статью ещё не проверяли |
| Publish RPC migration | `tests/blog-sql-publication.test.mjs` проверяет PGlite с локальной core-схемой и auth-заглушками: публикацию с cover/inline, taxonomy, republish и redirect после unpublish, conflict, rollback небезопасной ссылки и каскады. Publish/remove/delete RPC теперь применены в production и права прочитаны обратно; живой admin flow пока не проверен |
| Media trust boundary | Edge verifier deployed с `verify_jwt=true`, анонимный POST вернул 401; прежняя RPC закрыта для authenticated, новая только service_role, роли и запрет UPDATE/DELETE policies проверены в production. Локально проверены фактический SHA-256, размер и сигнатуры, запрет неправильной роли и пути; реальный admin JWT/upload и полное декодирование изображений не проверены |
| Полноценная локальная база | Docker daemon и отдельный сервер PostgreSQL недоступны; PGlite не заменяет тестовый Supabase |
| Supabase production | Применены и проверены definitions/grants для trusted media, media duplication, public-media, article projection, publication revisions, publish/remove/delete RPC. Production blog: 0 постов, 0 медиа, 0 активных публикаций |
| Новый Preview | не развёрнут; предварительный отдельный маршрутный эксперимент был выполнен ранее, он не подтверждает текущий код |
| Production metadata и каталоги | блоговые таблицы, RPC и два приватных bucket присутствуют; public-media RPC/policy применены. Полная сверка локальной и production migration history и всех RLS ещё не завершена |
| Production backup | По проверке владельца 30 ноября Free-проект не имеет автоматического backup и PITR; наличие внешней копии и проверенного restore неизвестно. Storage нужно резервировать отдельно |
| Production HTTP | Vercel production deployment Ready; `/blog` → 308, `/blog/uk` → 200 с title/canonical/hreflang/JSON-LD, unknown article → 404, sitemap/RSS → 200 и RSS без items, robots → text/plain, `/admin/blog` → noindex, неизвестный media ID → 404. Реальный published Storage object отсутствует |

Build и тестовые harness запускались локально. Проверки с заглушками не подтверждают реальные Supabase RLS, гонки, загрузку Storage или живой HTTP на Vercel.

PGlite использует локальные auth-заглушки и не проверяет конкуренцию транзакций/реальные JWT. Production migrations применены с ручными именами; до будущего `supabase db push` требуется reconciliation migration history. Остались admin JWT upload/publish smoke tests и Vercel HTTP/SSR validation. Backup/PITR не предоставлены Free-планом; внешняя копия и проверенный restore не подтверждены, владелец разрешил продолжать. Public adapter использует publishable key; service role используется только в защищённой Edge Function. Robots/AI-crawler правила не менялись.
