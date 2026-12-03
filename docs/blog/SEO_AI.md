# SEO и доступность для поисковых роботов

## Проверено 2026-11-30

Read-only GET на production с User-Agent `Googlebot`, `bingbot`, `OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`: `/robots.txt` для всех вернул HTTP 200 `text/html` со SPA-оболочкой, не robots.txt. `/sitemap.xml`, `/rss.xml`, `/llms.txt` и несуществующий `/blog/uk/nonexistent-blog-audit-2026` также вернули HTTP 200 и HTML-оболочку. Это не корректные sitemap/RSS/llms и не настоящий 404. Тест менял только User-Agent, а не IP: доступ реальных роботов через WAF/CDN и корректность правил не доказаны.

Локально `public/robots.txt` содержит `User-agent: *`, `Allow: /` и sitemap; специальных запретов GPTBot и ClaudeBot **нет**. Предыдущая политика BUSNET в проверенном коде не подтверждена. Не утверждать, что обучающие боты запрещены. Локальный `llms.txt` — необязательная подсказка, не замена sitemap/robots/SEO.

## Официальные источники и решения

- [OpenAI crawlers](https://developers.openai.com/api/docs/bots): `OAI-SearchBot` — поиск, `GPTBot` — возможный сбор для обучения; их правила независимы. `ChatGPT-User` — запрос по инициативе пользователя, robots.txt может не применяться.
- [Anthropic crawlers](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler): `Claude-SearchBot` — поиск, `ClaudeBot` — возможный сбор для обучения, `Claude-User` — запрос пользователя. Обновлённые сигналы обучения необходимо проверять по документации.
- [Perplexity crawlers](https://docs.perplexity.ai/docs/resources/perplexity-crawlers): `PerplexityBot` — поиск; `Perplexity-User` выполняет запросы пользователя и обычно игнорирует robots.txt.
- [Google-Extended](https://developers.google.com/crawling/docs/google-extended) — управляющий токен использования контента, а не отдельный crawler. Он затрагивает обучение и non-Search grounding и требует отдельного решения владельца.
- [Google robots.txt](https://developers.google.com/search/docs/crawling-indexing/robots/intro): robots.txt не защищает секреты и не гарантирует исключение URL из индекса. Нужны авторизация/noindex.

Googlebot и Bingbot не блокировать. Поисковым AI-ботам публичный контент должен быть доступен. Явный запрет GPTBot/ClaudeBot и настройка Google-Extended зависят от отдельного подтверждения политики BUSNET; не менять настройки молча. Владелец WAF должен проверить правила и, при необходимости, официальные IP-диапазоны: подмена User-Agent не доказывает разрешение реального робота.

## HTML и данные

Локальный SSR выводит один H1 из заголовка; контент поддерживает H2/H3, списки, цитаты, ссылки, изображения, разделители, таблицы, информационные блоки, FAQ, инструкции, контрольные списки и выделенные фрагменты. FAQ отображается семантически, без добавления отдельной структурированной разметки FAQ. `title`, description, canonical, Open Graph, Twitter, `Organization`, `WebSite`, `Blog`/`BlogPosting`, `BreadcrumbList` и опубликованные hreflang формируются сервером. `Person` добавляется только при переданном имени; происхождение и проверку этого имени должен обеспечить адаптер.

Требуется проверить живые HTML и JSON-LD Rich Results Test/Schema validator, согласованность видимого контента, даты, уникальность URL, реальную авторизацию preview и отсутствие черновиков во всех индексах. Корректность официальных роботов и разметки не гарантирует попадания BUSNET в ответы AI. `llms.txt` и RSS не заменяют ссылки с внутренних страниц, полезный контент и репутацию.
