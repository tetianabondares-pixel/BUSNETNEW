# Развёртывание

Статус на 2026-12-01: production SQL и Edge verifier применены; приложение ещё ожидает Git push/Vercel deploy и HTTP smoke tests.

## Production safeguards

- Пользователь разрешил продолжать без подтверждённого backup. Supabase Free не предоставляет автоматический backup/PITR; внешняя копия и успешный restore не подтверждены.
- Не запускать `supabase db push`, пока локальные migration files и production history не reconciled: production migrations были применены с отдельными именами/версиями.
- Не выводить/копировать секреты. Service role используется только в Edge Function secret settings, никогда в `VITE_` переменных или браузере.
- Preview не подключать к production secrets и не обходить deployment protection.
- Файлы `proposals/` — старые проектные черновики, не применять.

## Проверки перед и после Vercel deploy

1. `npm test`, `npm run build`, `git diff --check`.
2. Убедиться, что Vercel production env содержит `VITE_SUPABASE_URL` и `VITE_SUPABASE_PUBLISHABLE_KEY`; значения не включать в Git или отчёты.
3. После deploy проверить `/blog`, `/blog/uk`, `/sitemap.xml`, `/rss.xml`, `/llms.txt`, `/robots.txt`, media endpoint и noindex для `/admin/blog`.
4. Проверить ответы, canonical/hreflang, cache headers, feeds и отсутствие несуществующих публикаций.
5. Отдельно выполнить admin JWT smoke test для upload, draft, preview, publish/unpublish и истории; тестовые посты в production не создавать без согласованного плана.
6. Не менять robots/AI crawler policy и не делать destructive Storage cleanup без отдельного решения владельца.

## Отложенные задачи

- Reconcile production migration history перед любым будущим `supabase db push`.
- Подтвердить резервную копию и restore process; Storage требует отдельного backup.
- Проверить реальные upload/publish flows и public URLs.
- Настроить мониторинг и отдельную безопасную уборку orphan Storage objects.
