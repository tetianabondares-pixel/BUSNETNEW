# BUSNET Blog

Дата обновления: 2026-12-01.

## Текущее состояние

- Админский раздел `/admin/blog` встроен в кабинет и подключён к Supabase repository. Доступ ограничен ролями `super_admin`, `admin`, `content_manager`.
- Подготовлены публичные SSR страницы, sitemap/RSS, media endpoint и отдельный `blog-verify-media` Edge Function.
- На лендинге добавлен локализованный раздел с тремя последними опубликованными статьями и ссылками на блог в UK/EN/IT; пустой блог показывает переведённое сообщение, без фиктивных карточек.
- Production SQL и Edge verifier применены. Последняя проверка показала 0 статей, 0 медиа и 0 активных публикаций.
- `npm test` проходит; production build проходит с предупреждением Vite о большом JS chunk.
- Production Vercel deployment завершён; smoke tests подтвердили `/blog` → `/blog/uk`, SSR metadata, текстовый robots, sitemap/RSS и noindex admin. Постов и RSS items пока нет.
- Landing section and featured endpoint are live; `/api/blog?kind=featured&locale=uk|en|it` returns an empty list until posts are published.
- Реальный admin JWT upload/publish flow и выдача настоящего опубликованного media файла не проверены.
- Production backup/PITR и внешняя копия с успешным restore не подтверждены. Владелец осведомлён и разрешил продолжать.
- Имена/версии production migration history отличаются от локальных файлов. Не запускать `supabase db push`, пока history не сверена и не reconciled.

## Документы

- [Архитектура](ARCHITECTURE.md)
- [Предлагаемая схема](DATABASE_SCHEMA.md)
- [Роли и RLS](RLS_SECURITY.md)
- [Контракты RPC](RPC_FUNCTIONS.md)
- [Изображения](STORAGE.md)
- [Маршруты и репозитории](API.md)
- [SEO и AI-поиск](SEO_AI.md)
- [Рабочий процесс](EDITOR_WORKFLOW.md)
- [Развёртывание](DEPLOYMENT.md)
- [Результаты проверок](TEST_REPORT.md)
- [Отчёт для владельца](OWNER_REPORT.md)

Файлы в `proposals/` — исторические проектные черновики, не применять в production; фактически применённые изменения перечислены в [плане завершения](BLOG_COMPLETION_PLAN.md).
