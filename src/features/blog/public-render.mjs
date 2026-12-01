export const origin = "https://www.busnetua.it";
const locales = new Set(["uk", "en", "it"]);
const copy = {
  uk: { blog: "Блог", home: "Головна", search: "Знайти рейс", empty: "Статей цією мовою поки немає.", updated: "Оновлено" },
  en: { blog: "Blog", home: "Home", search: "Find a trip", empty: "There are no articles in this language yet.", updated: "Updated" },
  it: { blog: "Blog", home: "Home", search: "Trova un viaggio", empty: "Non ci sono ancora articoli in questa lingua.", updated: "Aggiornato" },
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function text(value, field) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`Invalid ${field}`);
  return value;
}

function absoluteUrl(value) {
  const parsed = new URL(text(value, "URL"));
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Invalid URL protocol");
  return parsed.href;
}

export function linkUrl(value) {
  const url = text(value, "link");
  if (/[\u0000-\u001f\u007f\\]/.test(url)) throw new Error("Invalid link");
  if (url.startsWith("/") && !url.startsWith("//")) {
    const parsed = new URL(url, origin);
    if (parsed.origin !== origin) throw new Error("Invalid link");
    return parsed.href;
  }
  return absoluteUrl(url);
}

function validateLocale(locale) {
  if (!locales.has(locale)) throw new Error("Invalid locale");
  return locale;
}

function articleUrl(locale, slug) {
  validateLocale(locale);
  if (typeof slug !== "string" || slug.length > 200 ||
      !/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(slug)) {
    throw new Error("Invalid slug");
  }
  return `${origin}/blog/${locale}/${encodeURIComponent(slug)}`;
}

function isoDate(value) {
  const date = new Date(text(value, "date"));
  if (Number.isNaN(date.getTime())) throw new Error("Invalid date");
  return date.toISOString();
}

function formatDate(value, locale) {
  return new Intl.DateTimeFormat(locale === "uk" ? "uk-UA" : locale === "it" ? "it-IT" : "en-GB", {
    dateStyle: "long", timeZone: "UTC",
  }).format(new Date(isoDate(value)));
}

function jsonLd(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function page({ locale, title, description, canonical, alternates, schema, body, image, ogTitle = title, ogDescription = description, article = false }) {
  validateLocale(locale);
  const languageLinks = alternates.map((item) =>
    `<link rel="alternate" hreflang="${escapeHtml(validateLocale(item.locale))}" href="${escapeHtml(item.url)}">`).join("");
  const ogImage = image ? `<meta property="og:image" content="${escapeHtml(absoluteUrl(image))}"><meta name="twitter:image" content="${escapeHtml(absoluteUrl(image))}">` : "";
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": `${origin}/#organization`, name: "BUSNET UA", url: origin },
      { "@type": "WebSite", "@id": `${origin}/#website`, name: "BUSNET UA", url: origin },
      ...schema,
    ],
  };
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><link rel="canonical" href="${escapeHtml(canonical)}"><link rel="alternate" type="application/rss+xml" href="${origin}/rss.xml">${languageLinks}<meta property="og:type" content="${article ? "article" : "website"}"><meta property="og:site_name" content="BUSNET UA"><meta property="og:title" content="${escapeHtml(ogTitle)}"><meta property="og:description" content="${escapeHtml(ogDescription)}"><meta property="og:url" content="${escapeHtml(canonical)}">${ogImage}<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}"><meta name="twitter:title" content="${escapeHtml(ogTitle)}"><meta name="twitter:description" content="${escapeHtml(ogDescription)}"><link rel="icon" href="/icons/busnet-favicon.png"><script type="application/ld+json">${jsonLd(graph)}</script><style>body{margin:0;background:#f4f7fb;color:#101828;font:16px/1.65 system-ui,sans-serif}a{color:#087dff}header,main,footer{max-width:1100px;margin:auto;padding:1rem clamp(1rem,5vw,3rem)}header{display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap;border-bottom:1px solid #dfe7f1}header a{text-decoration:none}nav{display:flex;gap:1rem;flex-wrap:wrap}main{min-height:60vh}h1{font-size:clamp(2rem,6vw,3.8rem);line-height:1.1;overflow-wrap:anywhere}h2,h3{line-height:1.3;overflow-wrap:anywhere}article{max-width:72ch;margin:auto}img{max-width:100%;height:auto;border-radius:12px}figure{margin:1.5rem 0}figcaption,time{color:#66758a}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:1rem}.card{background:white;border:1px solid #dfe7f1;border-radius:16px;padding:1rem;overflow-wrap:anywhere}.card h2{font-size:1.25rem}.card img{width:100%;aspect-ratio:16/9;object-fit:cover}blockquote{border-left:3px solid #087dff;margin:1.5rem 0;padding-left:1rem}footer{border-top:1px solid #dfe7f1}@media(prefers-color-scheme:dark){body{background:#050912;color:#f4f7fb}.card{background:#0b1422;border-color:#26364b}header,footer{border-color:#26364b}figcaption,time{color:#aab8cb}a{color:#60a5fa}}</style></head><body><header><a href="/"><strong>BUSNET UA</strong></a><nav aria-label="BUSNET"><a href="/">${copy[locale].home}</a><a href="/blog/${locale}">${copy[locale].blog}</a><a href="/#trip-search">${copy[locale].search}</a></nav></header><main>${body}</main><footer><a href="/#trip-search">${copy[locale].search}</a></footer></body></html>`;
}

function runs(items) {
  if (!Array.isArray(items)) throw new Error("Invalid text runs");
  return items.map((item) => {
    if (!item || typeof item.text !== "string") throw new Error("Invalid text run");
    let result = escapeHtml(item.text);
    if (item.bold) result = `<strong>${result}</strong>`;
    if (item.italic) result = `<em>${result}</em>`;
    if (item.href) result = `<a href="${escapeHtml(linkUrl(item.href))}" rel="noopener noreferrer">${result}</a>`;
    return result;
  }).join("");
}

function content(blocks) {
  if (!Array.isArray(blocks)) throw new Error("Invalid content");
  return blocks.map((block) => {
    if (!block || typeof block !== "object") throw new Error("Invalid block");
    if (block.type === "paragraph") return `<p>${runs(block.runs)}</p>`;
    if (block.type === "heading" && (block.level === 2 || block.level === 3)) {
      return `<h${block.level}>${runs(block.runs)}</h${block.level}>`;
    }
    if (block.type === "quote") return `<blockquote>${runs(block.runs)}</blockquote>`;
    if (block.type === "separator") return "<hr>";
    if (block.type === "list" && Array.isArray(block.items)) {
      const tag = block.ordered ? "ol" : "ul";
      return `<${tag}>${block.items.map((item) => `<li>${runs(item)}</li>`).join("")}</${tag}>`;
    }
    if (block.type === "image") {
      const caption = block.caption ? `<figcaption>${escapeHtml(block.caption)}</figcaption>` : "";
      return `<figure><img src="${escapeHtml(absoluteUrl(block.url))}" alt="${escapeHtml(text(block.alt, "image alt"))}" loading="lazy">${caption}</figure>`;
    }
    throw new Error("Unsupported block");
  }).join("");
}

export function renderArticle(article, alternatives) {
  const locale = validateLocale(article.locale);
  const canonical = articleUrl(locale, article.slug);
  const title = text(article.title, "title");
  const excerpt = text(article.excerpt, "excerpt");
  const published = isoDate(article.publishedAt);
  const updated = isoDate(article.updatedAt);
  const cover = article.cover ? `<figure><img src="${escapeHtml(absoluteUrl(article.cover.url))}" alt="${escapeHtml(text(article.cover.alt, "cover alt"))}"></figure>` : "";
  const langs = alternatives.map((item) => ({ locale: item.locale, url: articleUrl(item.locale, item.slug) }));
  const schema = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: title,
    description: excerpt,
    datePublished: published,
    dateModified: updated,
    mainEntityOfPage: canonical,
    publisher: { "@type": "Organization", name: "BUSNET UA", url: origin },
    ...(article.cover ? { image: absoluteUrl(article.cover.url) } : {}),
    ...(article.author ? { author: { "@type": "Person", name: text(article.author, "author") } } : {}),
  };
  const languageNav = langs.map((item) => `<a hreflang="${item.locale}" href="${escapeHtml(item.url)}">${item.locale.toUpperCase()}</a>`).join(" ");
  const author = article.author ? `<p>${escapeHtml(text(article.author, "author"))}</p>` : "";
  const body = `<article><nav aria-label="Breadcrumb"><a href="/">${copy[locale].home}</a><a href="/blog/${locale}">${copy[locale].blog}</a><span>${escapeHtml(title)}</span></nav><nav aria-label="Languages">${languageNav}</nav><h1>${escapeHtml(title)}</h1><p>${escapeHtml(excerpt)}</p>${author}<p><time datetime="${published}">${escapeHtml(formatDate(published, locale))}</time> · ${copy[locale].updated}: <time datetime="${updated}">${escapeHtml(formatDate(updated, locale))}</time></p>${cover}${content(article.content)}<p><a href="/#trip-search">${copy[locale].search}</a></p></article>`;
  const breadcrumb = {
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: copy[locale].home, item: origin },
      { "@type": "ListItem", position: 2, name: copy[locale].blog, item: `${origin}/blog/${locale}` },
      { "@type": "ListItem", position: 3, name: title, item: canonical },
    ],
  };
  return page({
    locale, title: article.metaTitle || title, description: article.metaDescription || excerpt,
    ogTitle: article.ogTitle || article.metaTitle || title,
    ogDescription: article.ogDescription || article.metaDescription || excerpt,
    canonical, alternates: langs, schema: [schema, breadcrumb], body, image: article.ogImage || article.cover?.url, article: true,
  });
}

export function renderList(locale, articles) {
  validateLocale(locale);
  if (!Array.isArray(articles)) throw new Error("Invalid article list");
  const canonical = `${origin}/blog/${locale}`;
  const cards = articles.map((article) => {
    if (article.locale !== locale) throw new Error("Article locale mismatch");
    const cover = article.cover ? `<img src="${escapeHtml(absoluteUrl(article.cover.url))}" alt="${escapeHtml(text(article.cover.alt, "cover alt"))}" loading="lazy">` : "";
    return `<article class="card">${cover}<h2><a href="${escapeHtml(articleUrl(locale, article.slug))}">${escapeHtml(text(article.title, "title"))}</a></h2><p>${escapeHtml(text(article.excerpt, "excerpt"))}</p><time datetime="${isoDate(article.publishedAt)}">${escapeHtml(formatDate(article.publishedAt, locale))}</time></article>`;
  }).join("");
  return page({
    locale, title: `${copy[locale].blog} — BUSNET UA`, description: copy[locale].blog,
    canonical, alternates: [...locales].map((language) => ({ locale: language, url: `${origin}/blog/${language}` })),
    schema: [{ "@type": "Blog", name: `BUSNET UA ${copy[locale].blog}`, url: canonical }],
    body: `<h1>${copy[locale].blog}</h1>${cards ? `<div class="cards">${cards}</div>` : `<p>${copy[locale].empty}</p>`}`,
  });
}

export function renderSitemap(articles) {
  if (!Array.isArray(articles)) throw new Error("Invalid article list");
  const pages = [origin, ...[...locales].map((locale) => `${origin}/blog/${locale}`)]
    .map((url) => `<url><loc>${escapeHtml(url)}</loc></url>`).join("");
  const entries = articles.map((article) =>
    `<url><loc>${escapeHtml(articleUrl(article.locale, article.slug))}</loc><lastmod>${isoDate(article.updatedAt)}</lastmod></url>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages}${entries}</urlset>`;
}

export function renderRss(articles) {
  if (!Array.isArray(articles)) throw new Error("Invalid article list");
  const items = articles.map((article) => {
    const url = articleUrl(article.locale, article.slug);
    return `<item><title>${escapeHtml(text(article.title, "title"))}</title><link>${escapeHtml(url)}</link><guid>${escapeHtml(url)}</guid><description>${escapeHtml(text(article.excerpt, "excerpt"))}</description><pubDate>${new Date(isoDate(article.publishedAt)).toUTCString()}</pubDate></item>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>BUSNET UA Blog</title><link>${origin}/blog</link><description>BUSNET UA blog articles</description>${items}</channel></rss>`;
}
