import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const locales = ["en", "it"];

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function replaceOnce(html, pattern, replacement, label) {
  const matches = html.match(pattern);
  if (!matches || matches.length !== 1) {
    throw new Error(`Expected exactly one ${label} in index.html`);
  }
  return html.replace(pattern, replacement);
}

export function renderLocalizedHtml(template, locale, translation) {
  if (!locales.includes(locale)) throw new Error(`Unsupported locale: ${locale}`);
  const app = translation?.app;
  if (![app?.name, app?.nameSuffix, app?.heroTitle1, app?.metaDescription].every((value) => typeof value === "string")) {
    throw new Error(`Missing localized homepage metadata for ${locale}`);
  }

  const title = escapeHtml(`${app.name} ${app.nameSuffix} — ${app.heroTitle1}`);
  const description = escapeHtml(app.metaDescription);
  const canonical = `https://www.busnetua.it/${locale}`;
  let html = template;
  html = replaceOnce(html, /<html lang="[^"]+"/, `<html lang="${locale}"`, "HTML language");
  html = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${title}</title>`, "title");
  html = replaceOnce(html, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${description}" />`, "description");
  html = replaceOnce(html, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${canonical}" />`, "canonical");
  html = replaceOnce(html, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${title}" />`, "Open Graph title");
  html = replaceOnce(html, /<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${description}" />`, "Open Graph description");
  html = replaceOnce(html, /<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${canonical}" />`, "Open Graph URL");
  return html;
}

async function generateLocalizedHtml() {
  const template = await readFile(path.join(root, "dist", "index.html"), "utf8");
  for (const locale of locales) {
    const translation = JSON.parse(await readFile(path.join(root, "src", "i18n", "locales", `${locale}.json`), "utf8"));
    const html = renderLocalizedHtml(template, locale, translation);
    await writeFile(path.join(root, "dist", `${locale}.html`), html);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await generateLocalizedHtml();
}
