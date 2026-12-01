import assert from "node:assert/strict";
import test from "node:test";
import { parseQuickArticleJson, QUICK_ARTICLE_PROMPT } from "../src/features/blog/quick-article.mjs";

test("quick article JSON maps supported article blocks and defaults SEO fields", () => {
  const article = parseQuickArticleJson(JSON.stringify({
    title: "Bus travel guide",
    excerpt: "Useful travel tips.",
    slug: "bus-travel-guide",
    content: [
      { type: "paragraph", text: "Introduction." },
      { type: "heading", level: 2, text: "Before you travel" },
      { type: "list", ordered: false, items: ["Check your ticket", "Arrive early"] },
      { type: "quote", text: "Keep your documents ready." },
      { type: "separator" },
    ],
    categories: ["Travel"],
    tags: ["Bus"],
  }));

  assert.equal(article.title, "Bus travel guide");
  assert.equal(article.seo.metaTitle, article.title);
  assert.equal(article.seo.metaDescription, article.excerpt);
  assert.equal(article.content[0].type, "paragraph");
  assert.equal(article.content[0].runs[0].text, "Introduction.");
  assert.equal(article.content[1].level, 2);
  assert.deepEqual(article.content[2].items.map((item) => item[0].text), ["Check your ticket", "Arrive early"]);
  assert.deepEqual(article.categories, ["Travel"]);
  assert.deepEqual(article.tags, ["Bus"]);
  assert.equal(article.seo.ogImageId, null);
});

test("quick article JSON accepts a fenced response and rejects invalid publish fields", () => {
  const valid = {
    title: "Travel",
    excerpt: "A useful guide.",
    slug: "travel",
    content: [{ type: "paragraph", text: "The article body." }],
  };
  assert.equal(parseQuickArticleJson(`\`\`\`json\n${JSON.stringify(valid)}\n\`\`\``).content.length, 1);
  assert.throws(() => parseQuickArticleJson(JSON.stringify({ ...valid, slug: "not a slug" })), /Invalid article slug/);
  assert.throws(() => parseQuickArticleJson(JSON.stringify({ ...valid, content: [] })), /Invalid article content/);
  assert.throws(() => parseQuickArticleJson(JSON.stringify({
    ...valid,
    content: [{ type: "heading", level: 1, text: "No H1" }],
  })), /Invalid heading level/);
  assert.throws(() => parseQuickArticleJson(JSON.stringify({
    ...valid,
    content: [{ type: "image", assetRef: "inline-1", alt: "Image" }],
  })), /Invalid content block/);
});

test("quick article prompt leaves topic and source materials empty", () => {
  assert.match(QUICK_ARTICLE_PROMPT, /ТЕМА СТАТТІ:\n\nВИХІДНІ ФАКТИ ТА МАТЕРІАЛИ:\n/);
});
