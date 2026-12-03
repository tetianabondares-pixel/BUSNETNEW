import assert from "node:assert/strict";
import test from "node:test";
import { parseQuickArticleJson, QUICK_ARTICLE_PROMPT } from "../src/features/blog/quick-article.mjs";
import { validateContentBlocks, validateContentIssues, hasUnsupportedContentBlocks } from "../src/features/blog/content-blocks.mjs";
import { materializePublicationContent } from "../src/features/blog/publication-content.mjs";
import { renderArticle } from "../src/features/blog/public-render.mjs";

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

test("six article formats normalize, validate and render without requiring a template", () => {
  const formats = [
    [{ type: "paragraph", text: "Information." }],
    [{ type: "steps", items: ["First", "Second"] }, { type: "callout", variant: "tip", text: "Tip" }],
    [{ type: "table", headers: ["Option", "Detail"], rows: [["A", "B"]] }],
    [{ type: "faq", items: [{ question: "Question?", answer: "Answer." }] }],
    [{ type: "checklist", items: ["Check one"] }, { type: "list", ordered: false, items: ["Recommendation"] }],
    [{ type: "heading", level: 2, text: "Analysis" }, { type: "heading", level: 3, text: "Detail" }, { type: "highlight", text: "Key finding" }],
  ];
  const tags = ["<p>Information.", "<ol class=\"blog-steps\">", "<table>", "<dl class=\"blog-faq\">", "<ul class=\"blog-checklist\">", "<h3>Detail</h3>"];
  formats.forEach((content, index) => {
    const article = parseQuickArticleJson(JSON.stringify({ schemaVersion: 2, title: "Test", excerpt: "Summary", slug: "test", content }));
    assert.deepEqual(validateContentBlocks(article.content), []);
    assert.equal(hasUnsupportedContentBlocks(article.content), false);
    const publication = materializePublicationContent(article.content, new Map());
    const html = renderArticle({ ...article, locale: "en", publishedAt: "2026-01-01", updatedAt: "2026-01-01", content: publication }, []);
    assert.ok(html.includes(tags[index]));
  });
});

test("invalid blocks report paths, versions are checked, and existing blocks remain compatible", () => {
  const article = { title: "Test", excerpt: "Summary", slug: "test", content: [
    { type: "table", headers: ["A", "B"], rows: [["only one"]] },
    { type: "faq", items: [{ question: "Q", answer: "" }] },
  ] };
  assert.throws(() => parseQuickArticleJson(JSON.stringify(article)), /content\[0\]\.rows\[0\][\s\S]*content\[1\]\.items\[0\]\.answer/);
  assert.throws(() => parseQuickArticleJson(JSON.stringify({ ...article, schemaVersion: 3 })), /schemaVersion/);
  assert.equal(hasUnsupportedContentBlocks([{ type: "paragraph", runs: [{ text: "old" }] }]), false);
  assert.equal(hasUnsupportedContentBlocks([{ type: "paragraph", schemaVersion: 3, runs: [{ text: "future" }] }]), true);
  assert.equal(hasUnsupportedContentBlocks([{ type: "table", schemaVersion: 2, headers: null, rows: [] }]), true);
  assert.equal(hasUnsupportedContentBlocks([{ type: "table", schemaVersion: 2, headers: [[]], rows: [[[]]] }]), false);
  assert.match(validateContentBlocks([{ type: "steps", schemaVersion: 2, items: [[]] }])[0], /content\[0\]\.items\[0\]/);
});

test("publication validation identifies empty legacy text and list items by field", () => {
  const issues = validateContentIssues([
    { type: "paragraph", runs: [] },
    { type: "heading", level: 2, runs: [{ text: " " }] },
    { type: "quote", runs: [] },
    { type: "list", ordered: false, items: [[]] },
  ]);
  assert.deepEqual(issues, [
    { path: "content[0].runs", reason: "expected non-empty text" },
    { path: "content[1].runs", reason: "expected non-empty text" },
    { path: "content[2].runs", reason: "expected non-empty text" },
    { path: "content[3].items[0]", reason: "expected non-empty text" },
  ]);
});
