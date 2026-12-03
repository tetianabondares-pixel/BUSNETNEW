import { ContentBlockError, normalizeContentBlock } from "./content-blocks.mjs";

export const origin = "https://www.busnetua.it";
const locales = new Set(["uk", "en", "it"]);
const copy = {
  uk: {
    blog: "Блог", home: "Головна", search: "Знайти рейс", empty: "Статей цією мовою поки немає.", updated: "Оновлено",
    shareArticle: "Поділитися статтею", share: "Поділитися", copyLink: "Копіювати посилання", readTime: (minutes) => `${minutes} хв читання`,
    telegramShare: (title) => `Рекомендую прочитати цю статтю: ${title}`,
    whatsappShare: (title) => `Цікава стаття від BUSNET: ${title}`,
    copied: "✓ Посилання скопійовано. Можете надіслати його друзям.", copyFailed: "Не вдалося скопіювати автоматично. Скопіюйте адресу вручну.",
    feedbackTitle: "Чи була стаття корисною?", feedbackYes: "Так, було корисно", feedbackNo: "Не зовсім",
    feedbackReason: "Що саме можна покращити?", feedbackMissing: "Не знайшов потрібної інформації",
    feedbackOutdated: "Інформація застаріла", feedbackExamples: "Потрібно більше конкретних прикладів",
    feedbackOther: "Інше", feedbackComment: "Коментар (необов’язково)", feedbackSubmit: "Надіслати відгук",
    feedbackBack: "Назад", feedbackSending: "Надсилаємо відгук…", feedbackThanks: "Дякуємо за відгук!",
    feedbackError: "Не вдалося надіслати відгук. Спробуйте ще раз.",
    blockUnavailable: "Частина статті тимчасово недоступна.",
  },
  en: {
    blog: "Blog", home: "Home", search: "Find a trip", empty: "There are no articles in this language yet.", updated: "Updated",
    shareArticle: "Share article", share: "Share", copyLink: "Copy link", readTime: (minutes) => `${minutes} min read`,
    telegramShare: (title) => `I recommend reading this article: ${title}`,
    whatsappShare: (title) => `Interesting article from BUSNET: ${title}`,
    copied: "✓ Link copied. You can send it to your friends.", copyFailed: "Could not copy automatically. Copy the address manually.",
    feedbackTitle: "Was this article helpful?", feedbackYes: "Yes, it was helpful", feedbackNo: "Not really",
    feedbackReason: "What could be improved?", feedbackMissing: "I couldn't find the information I needed",
    feedbackOutdated: "The information is outdated", feedbackExamples: "More specific examples are needed",
    feedbackOther: "Other", feedbackComment: "Comment (optional)", feedbackSubmit: "Send feedback",
    feedbackBack: "Back", feedbackSending: "Sending feedback…", feedbackThanks: "Thank you for your feedback!",
    feedbackError: "Could not send feedback. Please try again.",
    blockUnavailable: "Part of this article is temporarily unavailable.",
  },
  it: {
    blog: "Blog", home: "Home", search: "Trova un viaggio", empty: "Non ci sono ancora articoli in questa lingua.", updated: "Aggiornato",
    shareArticle: "Condividi articolo", share: "Condividi", copyLink: "Copia link", readTime: (minutes) => `${minutes} min di lettura`,
    telegramShare: (title) => `Ti consiglio di leggere questo articolo: ${title}`,
    whatsappShare: (title) => `Un articolo interessante da BUSNET: ${title}`,
    copied: "✓ Link copiato. Puoi inviarlo ai tuoi amici.", copyFailed: "Impossibile copiare automaticamente. Copia l'indirizzo manualmente.",
    feedbackTitle: "Questo articolo è stato utile?", feedbackYes: "Sì, è stato utile", feedbackNo: "Non proprio",
    feedbackReason: "Cosa si potrebbe migliorare?", feedbackMissing: "Non ho trovato le informazioni che cercavo",
    feedbackOutdated: "Le informazioni non sono aggiornate", feedbackExamples: "Servono esempi più concreti",
    feedbackOther: "Altro", feedbackComment: "Commento (facoltativo)", feedbackSubmit: "Invia feedback",
    feedbackBack: "Indietro", feedbackSending: "Invio del feedback…", feedbackThanks: "Grazie per il feedback!",
    feedbackError: "Impossibile inviare il feedback. Riprova.",
    blockUnavailable: "Una parte dell'articolo è temporaneamente indisponibile.",
  },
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

function countWords(value) {
  const trimmed = value.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function articleWordCount(blocks) {
  if (!Array.isArray(blocks)) return 0;
  return blocks.reduce((total, block) => {
    if (block?.type === "paragraph" || block?.type === "heading" || block?.type === "quote") {
      return total + (Array.isArray(block.runs)
        ? block.runs.reduce((count, run) => count + (typeof run?.text === "string" ? countWords(run.text) : 0), 0)
        : 0);
    }
    if (block?.type === "list" && Array.isArray(block.items)) {
      return total + block.items.reduce((count, item) => count + (Array.isArray(item)
        ? item.reduce((itemCount, run) => itemCount + (typeof run?.text === "string" ? countWords(run.text) : 0), 0)
        : 0), 0);
    }
    if (block?.type === "callout" || block?.type === "highlight") {
      return total + (Array.isArray(block.runs) ? block.runs.reduce((count, run) => count + (typeof run?.text === "string" ? countWords(run.text) : 0), 0) : 0);
    }
    const countRuns = (items) => Array.isArray(items) ? items.reduce((count, run) => count + (typeof run?.text === "string" ? countWords(run.text) : 0), 0) : 0;
    if ((block?.type === "steps" || block?.type === "checklist") && Array.isArray(block.items)) {
      return total + block.items.reduce((count, item) => count + countRuns(item), 0);
    }
    if (block?.type === "faq" && Array.isArray(block.items)) {
      return total + block.items.reduce((count, item) => count + countRuns(item?.question) + countRuns(item?.answer), 0);
    }
    if (block?.type === "table" && Array.isArray(block.headers) && Array.isArray(block.rows)) {
      return total + block.headers.reduce((count, item) => count + countRuns(item), 0)
        + block.rows.reduce((count, row) => count + (Array.isArray(row) ? row.reduce((sum, item) => sum + countRuns(item), 0) : 0), 0);
    }
    return total;
  }, 0);
}

function jsonLd(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function marketingConfigScript() {
  const env = process.env;
  const config = {
    tagManagerId: env.VITE_GTM_ID || "",
    metaPixelId: env.VITE_META_PIXEL_ID || "",
    privacyPolicyUrl: `${origin}/privacy`,
    consentVersion: env.VITE_CONSENT_POLICY_VERSION || "",
    supabaseUrl: env.VITE_SUPABASE_URL || env.SUPABASE_URL || "",
    publishableKey: env.VITE_SUPABASE_PUBLISHABLE_KEY
      || env.VITE_SUPABASE_ANON_KEY
      || env.SUPABASE_PUBLISHABLE_KEY
      || env.SUPABASE_ANON_KEY
      || "",
  };
  const serialized = JSON.stringify(config).replace(/</g, "\\u003c");
  return `<script>window.BUSNET_MARKETING_CONFIG=${serialized}</script><script src="/marketing-consent.js" defer></script>`;
}

function page({
  locale, title, description, canonical, alternates, schema, body, image, imageAlt,
  ogTitle = title, ogDescription = description, article = false, publishedAt, updatedAt,
}) {
  validateLocale(locale);
  const languageLinks = alternates.map((item) =>
    `<link rel="alternate" hreflang="${escapeHtml(validateLocale(item.locale))}" href="${escapeHtml(item.url)}">`).join("");
  const imageUrl = image ? absoluteUrl(image) : "";
  const ogImage = imageUrl
    ? `<meta property="og:image" content="${escapeHtml(imageUrl)}"><meta property="og:image:secure_url" content="${escapeHtml(imageUrl)}"><meta property="og:image:alt" content="${escapeHtml(imageAlt || ogTitle)}"><meta name="twitter:image" content="${escapeHtml(imageUrl)}"><meta name="twitter:image:alt" content="${escapeHtml(imageAlt || ogTitle)}">`
    : "";
  const localeName = { uk: "uk_UA", en: "en_GB", it: "it_IT" }[locale];
  const alternateLocales = alternates
    .filter((item) => item.locale !== locale)
    .map((item) => `<meta property="og:locale:alternate" content="${{ uk: "uk_UA", en: "en_GB", it: "it_IT" }[validateLocale(item.locale)]}">`)
    .join("");
  const articleDates = article && publishedAt && updatedAt
    ? `<meta property="article:published_time" content="${escapeHtml(publishedAt)}"><meta property="article:modified_time" content="${escapeHtml(updatedAt)}">`
    : "";
  const shareScript = article
    ? '<script src="/blog-share.js" defer></script><script src="/blog-feedback.js" defer></script>'
    : "";
  const marketingScripts = marketingConfigScript();
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": `${origin}/#organization`, name: "BUSNET UA", url: origin },
      { "@type": "WebSite", "@id": `${origin}/#website`, name: "BUSNET UA", url: origin },
      ...schema,
    ],
  };
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><link rel="canonical" href="${escapeHtml(canonical)}"><link rel="alternate" type="application/rss+xml" href="${origin}/rss.xml">${languageLinks}<meta property="og:type" content="${article ? "article" : "website"}"><meta property="og:site_name" content="BUSNET UA"><meta property="og:locale" content="${localeName}">${alternateLocales}<meta property="og:title" content="${escapeHtml(ogTitle)}"><meta property="og:description" content="${escapeHtml(ogDescription)}"><meta property="og:url" content="${escapeHtml(canonical)}">${ogImage}${articleDates}<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}"><meta name="twitter:title" content="${escapeHtml(ogTitle)}"><meta name="twitter:description" content="${escapeHtml(ogDescription)}"><meta name="twitter:url" content="${escapeHtml(canonical)}"><link rel="icon" href="/icons/busnet-favicon.png"><link rel="stylesheet" href="/marketing-consent.css"><script type="application/ld+json">${jsonLd(graph)}</script><style>body{margin:0;background:#f4f7fb;color:#101828;font:16px/1.65 system-ui,sans-serif}a{color:#087dff}header,main,footer{max-width:1100px;margin:auto;padding:1rem clamp(1rem,5vw,3rem)}header{display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap;border-bottom:1px solid #dfe7f1}header a{text-decoration:none}nav{display:flex;gap:1rem;flex-wrap:wrap}main{min-height:60vh}h1{font-size:clamp(2rem,6vw,3.8rem);line-height:1.1;overflow-wrap:anywhere}h2,h3{line-height:1.3;overflow-wrap:anywhere}article{max-width:72ch;margin:auto}img{max-width:100%;height:auto;border-radius:12px}figure{margin:1.5rem 0}figcaption,time{color:#66758a}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:1rem}.card{background:white;border:1px solid #dfe7f1;border-radius:16px;padding:1rem;overflow-wrap:anywhere}.card h2{font-size:1.25rem}.card img{width:100%;aspect-ratio:16/9;object-fit:cover}blockquote{border-left:3px solid #087dff;margin:1.5rem 0;padding-left:1rem}.blog-share{margin:1.25rem 0;padding:1rem;border:1px solid #dfe7f1;border-radius:14px;background:#fff}.blog-share h2{margin:0 0 .65rem;font-size:1rem}.blog-share__actions{display:flex;flex-wrap:wrap;gap:.5rem}.blog-share__actions a,.blog-share__actions button{display:inline-flex;min-height:40px;align-items:center;justify-content:center;padding:.5rem .75rem;border:1px solid #d5deea;border-radius:9px;background:#fff;color:#34445a;font:600 .85rem system-ui,sans-serif;text-decoration:none;cursor:pointer}.blog-share__actions [data-share-platform=facebook]{border-color:#1877f2;background:#1877f2;color:#fff}.blog-share__actions [data-share-platform=telegram]{border-color:#229ed9;background:#229ed9;color:#fff}.blog-share__actions [data-share-platform=whatsapp]{border-color:#25d366;background:#25d366;color:#102b19}.blog-share__actions button[data-share-native]{border-color:#087dff;background:#087dff;color:#fff}.blog-share__actions button:disabled{opacity:.55;cursor:wait}.blog-share__manual-url{width:min(100%,38rem);min-height:40px;margin-top:.75rem;padding:.5rem;border:1px solid #cbd5e1;border-radius:8px}.blog-share__status{margin:.5rem 0 0;color:#176b45;font-size:.85rem}.blog-share__status:empty{display:none}.blog-share__status[role=alert]{color:#b42318}footer{border-top:1px solid #dfe7f1}</style></head><body><header><a href="/"><strong>BUSNET UA</strong></a><nav aria-label="BUSNET"><a href="/">${copy[locale].home}</a><a href="/blog/${locale}">${copy[locale].blog}</a><a href="/#trip-search">${copy[locale].search}</a></nav></header><main>${body}</main><footer><a href="/#trip-search">${copy[locale].search}</a></footer>${shareScript}${marketingScripts}</body></html>`;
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

function content(blocks, locale) {
  if (!Array.isArray(blocks)) throw new Error("Invalid content");
  return blocks.map((block, index) => {
    if (!block || typeof block !== "object" || Array.isArray(block)) {
      console.warn("Invalid published blog block", { position: index + 1 });
      return `<p class="blog-content-unavailable">${escapeHtml(copy[locale].blockUnavailable)}</p>`;
    }
    if (block.type !== "image" && block.type !== "unavailable") {
      try {
        normalizeContentBlock(block, index, false, true);
      } catch (reason) {
        if (!(reason instanceof ContentBlockError)) throw reason;
        console.warn("Invalid published blog block", { position: index + 1 });
        return `<p class="blog-content-unavailable">${escapeHtml(copy[locale].blockUnavailable)}</p>`;
      }
    }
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
    if (block.type === "unavailable") return `<p class="blog-content-unavailable">${escapeHtml(copy[locale].blockUnavailable)}</p>`;
    if (block.type === "callout") return `<aside class="blog-callout blog-callout--${escapeHtml(block.variant)}"><p>${runs(block.runs)}</p></aside>`;
    if (block.type === "highlight") return `<p class="blog-highlight">${runs(block.runs)}</p>`;
    if (block.type === "steps" || block.type === "checklist") {
      const tag = block.type === "steps" ? "ol" : "ul";
      return `<${tag} class="blog-${block.type}">${block.items.map((item) => `<li>${runs(item)}</li>`).join("")}</${tag}>`;
    }
    if (block.type === "faq") return `<dl class="blog-faq">${block.items.map((item) => `<dt>${runs(item.question)}</dt><dd>${runs(item.answer)}</dd>`).join("")}</dl>`;
    if (block.type === "table") return `<div class="blog-table" tabindex="0"><table><thead><tr>${block.headers.map((header) => `<th scope="col">${runs(header)}</th>`).join("")}</tr></thead><tbody>${block.rows.map((row) => `<tr>${row.map((cell) => `<td>${runs(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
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
  const trackedUrl = (channel) => {
    const url = new URL(canonical);
    url.searchParams.set("utm_source", channel);
    url.searchParams.set("utm_medium", "social");
    url.searchParams.set("utm_campaign", "blog_share");
    return url.href;
  };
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
  const facebookUrl = new URL("https://www.facebook.com/sharer/sharer.php");
  facebookUrl.searchParams.set("u", trackedUrl("facebook"));
  const telegramUrl = new URL("https://t.me/share/url");
  telegramUrl.searchParams.set("url", trackedUrl("telegram"));
  telegramUrl.searchParams.set("text", copy[locale].telegramShare(title));
  const whatsappUrl = new URL("https://wa.me/");
  whatsappUrl.searchParams.set("text", `${copy[locale].whatsappShare(title)}\n${trackedUrl("whatsapp")}`);
  const readingMinutes = Math.max(1, Math.ceil(articleWordCount(article.content) / 200));
  const sharePanel = () => `<section class="blog-share" data-blog-share data-share-locale="${locale}" data-share-slug="${escapeHtml(article.slug)}" aria-label="${escapeHtml(copy[locale].shareArticle)}"><h2>${escapeHtml(copy[locale].shareArticle)}</h2><div class="blog-share__actions"><button type="button" data-share-native hidden data-share-title="${escapeHtml(title)}" data-share-text="${escapeHtml(excerpt)}" data-share-url="${escapeHtml(canonical)}" data-share-tracked-url="${escapeHtml(trackedUrl("native"))}">${escapeHtml(copy[locale].share)}</button><a data-share-platform="facebook" href="${escapeHtml(facebookUrl.href)}" target="_blank" rel="noopener noreferrer">Facebook</a><a data-share-platform="telegram" href="${escapeHtml(telegramUrl.href)}" target="_blank" rel="noopener noreferrer">Telegram</a><a data-share-platform="whatsapp" href="${escapeHtml(whatsappUrl.href)}" target="_blank" rel="noopener noreferrer">WhatsApp</a><button type="button" data-share-copy data-share-url="${escapeHtml(canonical)}">${escapeHtml(copy[locale].copyLink)}</button></div><input class="blog-share__manual-url" data-share-manual-url type="text" readonly hidden aria-label="${escapeHtml(copy[locale].copyLink)}" value="${escapeHtml(canonical)}"><p class="blog-share__status" data-share-status role="status" aria-live="polite" data-copy-success="${escapeHtml(copy[locale].copied)}" data-copy-failure="${escapeHtml(copy[locale].copyFailed)}"></p></section>`;
  const reasons = [
    ["missing_information", copy[locale].feedbackMissing],
    ["outdated", copy[locale].feedbackOutdated],
    ["needs_examples", copy[locale].feedbackExamples],
    ["other", copy[locale].feedbackOther],
  ].map(([value, label]) => `<label class="blog-feedback__reason"><input type="radio" name="feedback-reason" value="${value}" required> ${escapeHtml(label)}</label>`).join("");
  const feedbackPanel = `<section class="blog-feedback" data-blog-feedback data-feedback-locale="${locale}" data-feedback-slug="${escapeHtml(article.slug)}"><h2>${escapeHtml(copy[locale].feedbackTitle)}</h2><div class="blog-feedback__choices" data-feedback-choices><button type="button" data-feedback-value="true">${escapeHtml(copy[locale].feedbackYes)}</button><button type="button" data-feedback-value="false">${escapeHtml(copy[locale].feedbackNo)}</button></div><form class="blog-feedback__form" data-feedback-form hidden><fieldset><legend>${escapeHtml(copy[locale].feedbackReason)}</legend>${reasons}</fieldset><label class="blog-feedback__comment"><span>${escapeHtml(copy[locale].feedbackComment)}</span><textarea data-feedback-comment maxlength="1000" rows="3"></textarea></label><div class="blog-feedback__actions"><button type="submit">${escapeHtml(copy[locale].feedbackSubmit)}</button><button type="button" data-feedback-back>${escapeHtml(copy[locale].feedbackBack)}</button></div></form><p class="blog-feedback__status" data-feedback-status role="status" aria-live="polite" data-feedback-sending="${escapeHtml(copy[locale].feedbackSending)}" data-feedback-success="${escapeHtml(copy[locale].feedbackThanks)}" data-feedback-error="${escapeHtml(copy[locale].feedbackError)}"></p></section>`;
  const body = `<article><nav aria-label="Breadcrumb"><a href="/">${copy[locale].home}</a><a href="/blog/${locale}">${copy[locale].blog}</a><span>${escapeHtml(title)}</span></nav><nav aria-label="Languages">${languageNav}</nav><h1>${escapeHtml(title)}</h1><p>${escapeHtml(excerpt)}</p>${author}<p class="blog-article__meta"><time datetime="${published}">${escapeHtml(formatDate(published, locale))}</time> · <span>${escapeHtml(copy[locale].readTime(readingMinutes))}</span></p>${sharePanel()}${cover}${content(article.content, locale)}${feedbackPanel}${sharePanel()}<p><a href="/#trip-search">${copy[locale].search}</a></p></article>`;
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
    canonical, alternates: langs, schema: [schema, breadcrumb], body,
    image: article.ogImage || article.cover?.url, imageAlt: article.ogImage ? title : article.cover?.alt || title,
    article: true, publishedAt: published, updatedAt: updated,
  }).replace("</head>", '<link rel="stylesheet" href="/blog-content.css"></head>');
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
  const pages = [origin, `${origin}/en`, `${origin}/it`, ...[...locales].map((locale) => `${origin}/blog/${locale}`)]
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
