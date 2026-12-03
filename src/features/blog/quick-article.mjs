import { ContentBlockError, normalizeContentBlock } from "./content-blocks.mjs";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requiredText(value, field, maxLength) {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new Error(`Invalid ${field}`);
  }
  return value.trim();
}

function optionalText(value, fallback, field) {
  if (value === undefined) return fallback;
  if (typeof value !== "string") throw new Error(`Invalid ${field}`);
  return value.trim();
}

function terms(value, field) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`Invalid ${field}`);
  }
  return value.map((item) => item.trim()).filter(Boolean);
}

export function parseQuickArticleJson(raw) {
  if (raw.length > 1024 * 1024) throw new Error("Invalid article JSON");
  let value;
  try {
    const json = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    value = JSON.parse(json);
  } catch {
    throw new Error("Invalid article JSON");
  }
  if (!isObject(value)) throw new Error("Invalid article JSON");
  if (value.schemaVersion !== undefined && value.schemaVersion !== 1 && value.schemaVersion !== 2) {
    throw new Error("schemaVersion: unsupported schema version");
  }

  const title = requiredText(value.title, "title", 300);
  const excerpt = requiredText(value.excerpt, "excerpt", 2000);
  const slug = requiredText(value.slug, "slug", 200);
  if (!slugPattern.test(slug)) throw new Error("Invalid article slug");
  if (!Array.isArray(value.content) || value.content.length === 0) {
    throw new Error("Invalid article content");
  }
  if (value.seo !== undefined && !isObject(value.seo)) throw new Error("Invalid SEO fields");

  const seo = value.seo ?? {};
  const issues = [];
  const content = value.content.map((block, index) => {
    try { return normalizeContentBlock(block, index, true); } catch (reason) {
      if (!(reason instanceof ContentBlockError)) throw reason;
      issues.push(reason.message);
      return null;
    }
  });
  if (issues.length) throw new Error(issues.join("\n"));
  if (!content.some((block) => block && block.type !== "separator")) throw new Error("Invalid article content");

  return {
    title,
    excerpt,
    slug,
    content,
    categories: terms(value.categories, "categories"),
    tags: terms(value.tags, "tags"),
    seo: {
      metaTitle: optionalText(seo.metaTitle, title, "SEO title"),
      metaDescription: optionalText(seo.metaDescription, excerpt, "SEO description"),
      ogTitle: optionalText(seo.ogTitle, title, "OG title"),
      ogDescription: optionalText(seo.ogDescription, excerpt, "OG description"),
      ogImageId: null,
    },
  };
}

export const QUICK_ARTICLE_PROMPT = `Створи одну якісну статтю для блогу BUSNET на основі теми та фактів нижче.

ТЕМА СТАТТІ:

ВИХІДНІ ФАКТИ ТА МАТЕРІАЛИ:

Правила:
- Не вигадуй факти, маршрути, ціни, розклад, цитати, імена чи обіцянки. Якщо інформації недостатньо, не домислюй.
- Пиши зрозумілою мовою, корисно для пасажирів, без повторів і штучного SEO-переспаму.
- Поверни лише валідний JSON, без Markdown, коментарів і тексту поза JSON.
- Не додавай H1 у content: title автоматично буде H1. Для внутрішніх заголовків використовуй тільки H2 або H3.
- Обирай структуру за темою: не використовуй усі типи блоків обов'язково. За потреби використовуй таблицю, FAQ, інструкцію чи списки.
- Не створюй блоки зображень, URL, ID медіа або обкладинку. Обкладинку адміністратор завантажить окремо.
- Slug зроби коротким, латиницею, малими літерами, слова розділяй дефісами.
- SEO-поля заповни природно на основі статті; якщо окремі значення не потрібні, використовуй title та excerpt.
- Категорії й теги вказуй лише коли вони очевидні з матеріалу; не вигадуй спеціальних таксономій.

Формат JSON:
{
  "schemaVersion": 2,
  "title": "Заголовок статті",
  "excerpt": "Короткий опис статті",
  "slug": "korotkyi-slug",
  "content": [
    { "type": "paragraph", "text": "Текст абзацу." },
    { "type": "heading", "level": 2, "text": "Підзаголовок" },
    { "type": "list", "ordered": false, "items": ["Пункт один", "Пункт два"] },
    { "type": "quote", "text": "Цитата з наданого матеріалу" },
    { "type": "separator" },
    { "type": "table", "headers": ["Параметр", "Значення"], "rows": [["Назва", "Дані"]] },
    { "type": "callout", "variant": "info", "text": "Важлива інформація." },
    { "type": "faq", "items": [{ "question": "Питання?", "answer": "Відповідь." }] },
    { "type": "steps", "items": ["Перший крок", "Другий крок"] },
    { "type": "checklist", "items": ["Перевірити документ"] },
    { "type": "highlight", "text": "Виділений фрагмент." }
  ],
  "categories": [],
  "tags": [],
  "seo": {
    "metaTitle": "SEO-заголовок",
    "metaDescription": "SEO-опис",
    "ogTitle": "Заголовок для соцмереж",
    "ogDescription": "Опис для соцмереж"
  }
}

У таблиці кожен рядок має містити стільки комірок, скільки заголовків. Для callout variant: info, warning або tip.
У content залишай тільки потрібні блоки. Цитату додавай лише якщо її дослівно надано у вихідних матеріалах.`;
