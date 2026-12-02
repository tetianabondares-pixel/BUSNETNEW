import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderLocalizedHtml } from "../scripts/generate-localized-html.mjs";

const template = readFileSync(new URL("../index.html", import.meta.url), "utf8");

for (const locale of ["en", "it"]) {
  test(`localized ${locale} HTML has matching language and SEO metadata`, async () => {
    const translation = JSON.parse(readFileSync(new URL(`../src/i18n/locales/${locale}.json`, import.meta.url), "utf8"));
    const html = renderLocalizedHtml(template, locale, translation);
    const title = `${translation.app.name} ${translation.app.nameSuffix} — ${translation.app.heroTitle1}`;
    const canonical = `https://www.busnetua.it/${locale}`;

    assert.match(html, new RegExp(`<html lang="${locale}"`));
    assert.ok(html.includes(`<title>${title.replaceAll("'", "&#39;")}</title>`));
    assert.ok(html.includes(`<meta name="description" content="${translation.app.metaDescription}" />`));
    assert.ok(html.includes(`<link rel="canonical" href="${canonical}" />`));
    assert.ok(html.includes(`<meta property="og:title" content="${title.replaceAll("'", "&#39;")}" />`));
    assert.ok(html.includes(`<meta property="og:url" content="${canonical}" />`));
  });
}

test("localized HTML generation rejects unsupported locales and incomplete metadata", () => {
  assert.throws(() => renderLocalizedHtml(template, "fr", {}), /Unsupported locale/);
  assert.throws(() => renderLocalizedHtml(template, "en", {}), /Missing localized homepage metadata/);
});
