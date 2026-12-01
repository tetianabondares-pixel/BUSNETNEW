# Контракты и HTTP

## Реальные маршруты локального кода

| Путь | Локальный handler / состояние выпуска |
|---|---|
| `/blog` | 308 → `/blog/uk`, no-store |
| `/blog/{uk,en,it}` | SSR-список; production smoke test `uk` → 200 |
| `/blog/{locale}/{slug}` | SSR-статья/redirect; неизвестный slug → 404 |
| `/blog/...` вне шаблона | 404 |
| `/api/blog?kind=featured&locale={uk,en,it}` | JSON с максимум тремя последними опубликованными переводами выбранного языка; не кешируется |
| `/sitemap.xml`, `/rss.xml` | SSR feeds; live 200, RSS без items |
| `/blog-media/{publicId}/{hash}` | проверяет membership, размер, сигнатуру и hash; несуществующий ID live → 404 |
| `/admin/blog` | существующая авторизация и подключённый CMS интерфейс |

`createBlogHandler(repository)` вызывает `findByPath(locale,slug)`, `listTranslations(postId)`, `listPublications()` через подключённый Supabase public repository. Обработчик дополнительно проверяет `status === 'published'` и `postDeleted === false`. После Vercel deploy проверены public list, sitemap и RSS; production блог пуст.

Прев'ю на лендингу використовує `listFeaturedPublications(locale)` через той самий публічний RPC, вибирає лише запитану мову і не повертає чернетки чи видалені записи. Порожній результат — успішна відповідь `{"articles":[]}`; помилка джерела даних повертає 503.

SSR `renderArticle`, `renderList`, `renderSitemap`, `renderRss` — серверные функции. Экранируют текст и JSON-LD, проверяют URL и H2/H3. Путь канонического домена сейчас задан `https://www.busnetua.it`; согласовать домен и миграцию старых URL. Реальные изображения в SSR ожидаются как безопасные URL, не draft `mediaId`.

`publication-content.mjs` готовит допустимые блоки к рендерингу; publish repository использует его для серверной проверки блоков и сопоставления проверенных медиа. Он не заменяет проверку роли, Storage или фактической публикации.

`api/blog-media.mjs` использует Supabase repository: требует активную публикацию, проверяет размер, сигнатуру и SHA-256, не кеширует ответ и не выводит приватный путь. Supabase Storage policy и RPC membership ограничивают чтение; реальный Storage download не проверен, так как опубликованных файлов нет. Запрос, начавшийся до снятия публикации, может завершиться после него. Авторизованный `/api/blog-preview` ещё не существует. Service worker исключает оба пути; медиа и preview не включаются в sitemap.

## Административный интерфейс

В `blog-types.ts` определены `list(filter,before)`, `get(postId)`, `create()`, `duplicate(postId)`, `addTranslation(postId,locale)`, `removeTranslation(postId,locale,expected)`, `saveDraft(postId,draft,expectedVersion)`, `publish(postId,locale,expected)`, `unpublish(postId,locale,expected)`, `unpublishAll(postId,expected)`, `moveToTrash(postId,expected)`, `restore(postId)`, `deletePermanently(postId)`, `history(postId,before)`, `uploadMedia(postId,file,onProgress)`. Список и история возвращают страницу и курсор; открытие редактора отдельно запрашивает полную статью. Остальные методы возвращают типизированные посты/draft, discriminated conflict или ошибку.

Ревизии и production RPC описаны в [RPC_FUNCTIONS.md](RPC_FUNCTIONS.md). `DraftAutosave` и компоненты используют подключённый Supabase repository. Временные тестовые репозитории браузерной проверки были удалены.
