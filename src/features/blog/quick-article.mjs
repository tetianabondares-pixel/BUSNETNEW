const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const allowedTypes = new Set(["paragraph", "heading", "quote", "list", "separator"]);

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

function textRuns(value, field) {
  return [{ text: requiredText(value, field, 100000) }];
}

function parseContentBlock(block, index) {
  if (!isObject(block) || typeof block.type !== "string" || !allowedTypes.has(block.type)) {
    throw new Error(`Invalid content block ${index + 1}`);
  }

  const id = crypto.randomUUID();
  if (block.type === "paragraph" || block.type === "quote") {
    return { id, type: block.type, runs: textRuns(block.text, `content block ${index + 1}`) };
  }
  if (block.type === "heading") {
    if (block.level !== 2 && block.level !== 3) throw new Error(`Invalid heading level in block ${index + 1}`);
    return { id, type: "heading", level: block.level, runs: textRuns(block.text, `content block ${index + 1}`) };
  }
  if (block.type === "list") {
    if (typeof block.ordered !== "boolean" || !Array.isArray(block.items) || block.items.length === 0) {
      throw new Error(`Invalid list in block ${index + 1}`);
    }
    return {
      id,
      type: "list",
      ordered: block.ordered,
      items: block.items.map((item, itemIndex) => textRuns(item, `list item ${itemIndex + 1}`)),
    };
  }
  return { id, type: "separator" };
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

  const title = requiredText(value.title, "title", 300);
  const excerpt = requiredText(value.excerpt, "excerpt", 2000);
  const slug = requiredText(value.slug, "slug", 200);
  if (!slugPattern.test(slug)) throw new Error("Invalid article slug");
  if (!Array.isArray(value.content) || value.content.length === 0 || value.content.length > 200) {
    throw new Error("Invalid article content");
  }
  if (value.seo !== undefined && !isObject(value.seo)) throw new Error("Invalid SEO fields");

  const seo = value.seo ?? {};
  const content = value.content.map(parseContentBlock);
  if (!content.some((block) => block.type !== "separator")) throw new Error("Invalid article content");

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
- Розбивай основний текст на змістовні абзаци. За потреби використовуй списки або цитату.
- Не створюй блоки зображень, URL, ID медіа або обкладинку. Обкладинку адміністратор завантажить окремо.
- Slug зроби коротким, латиницею, малими літерами, слова розділяй дефісами.
- SEO-поля заповни природно на основі статті; якщо окремі значення не потрібні, використовуй title та excerpt.
- Категорії й теги вказуй лише коли вони очевидні з матеріалу; не вигадуй спеціальних таксономій.

Формат JSON:
{
  "title": "Заголовок статті",
  "excerpt": "Короткий опис статті",
  "slug": "korotkyi-slug",
  "content": [
    { "type": "paragraph", "text": "Текст абзацу." },
    { "type": "heading", "level": 2, "text": "Підзаголовок" },
    { "type": "list", "ordered": false, "items": ["Пункт один", "Пункт два"] },
    { "type": "quote", "text": "Цитата з наданого матеріалу" },
    { "type": "separator" }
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

У content залишай тільки потрібні блоки. Цитату додавай лише якщо її дослівно надано у вихідних матеріалах.`;
