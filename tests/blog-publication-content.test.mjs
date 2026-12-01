import assert from "node:assert/strict";
import test from "node:test";
import { materializePublicationContent, publicationMediaUrl } from "../src/features/blog/publication-content.mjs";
import { renderArticle, renderList } from "../src/features/blog/public-render.mjs";

const mediaId = "00000000-0000-4000-8000-000000000001";
const publicId = "00000000-0000-4000-8000-000000000002";
const contentHash = "a".repeat(64);
const media = new Map([[mediaId, { publicId, contentHash, privatePath: "must-not-leak" }]]);

test("published blocks use whitelisted data and verified public media URLs", () => {
  const result = materializePublicationContent([
    { type: "heading", level: 2, runs: [{ text: "Title", bold: true, internal: "secret" }] },
    { type: "paragraph", runs: [{ text: "Trip", href: "/routes" }] },
    { type: "image", mediaId, alt: "Bus", caption: "Road", url: "https://unsafe.example/image" },
  ], media);
  assert.deepEqual(result, [
    { type: "heading", level: 2, runs: [{ text: "Title", bold: true }] },
    { type: "paragraph", runs: [{ text: "Trip", href: "https://www.busnetua.it/routes" }] },
    { type: "image", url: `https://www.busnetua.it/blog-media/${publicId}/${contentHash}`, alt: "Bus", caption: "Road" },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /secret|must-not-leak|unsafe\.example|mediaId/);
  const html = renderArticle({
    locale: "uk", slug: "trip", title: "Trip", excerpt: "Travel",
    publishedAt: "2026-11-30T12:00:00Z", updatedAt: "2026-11-30T12:00:00Z", content: result,
  }, []);
  assert.match(html, new RegExp(`/blog-media/${publicId}/${contentHash}`));
  assert.match(html, /<h1>Trip<\/h1>/);
  assert.doesNotMatch(html, /must-not-leak|unsafe\.example/);
});

test("publication refuses invalid headings, unsafe links, and unverified images", () => {
  const examples = [
    [{ type: "heading", level: 1, runs: [] }],
    [{ type: "paragraph", runs: [{ text: "x", href: "javascript:alert(1)" }] }],
    [{ type: "paragraph", runs: [{ text: "x", href: "" }] }],
    [{ type: "image", mediaId, alt: "", caption: "" }],
    [{ type: "image", mediaId, alt: "Bus", caption: "" }],
  ];
  for (const [index, blocks] of examples.entries()) {
    assert.throws(() => materializePublicationContent(blocks, index === 4 ? new Map() : media));
  }
  assert.throws(() => publicationMediaUrl(mediaId, new Map([[mediaId, { publicId, contentHash: "../private" }]])));
});

test("public blog pages keep the light site background regardless of OS theme", () => {
  const articleHtml = renderArticle({
    locale: "uk", slug: "trip", title: "Trip", excerpt: "Travel",
    publishedAt: "2026-11-30T12:00:00Z", updatedAt: "2026-11-30T12:00:00Z", content: [],
  }, []);
  const listHtml = renderList("uk", []);

  for (const html of [articleHtml, listHtml]) {
    assert.match(html, /body\{margin:0;background:#f4f7fb;color:#101828/);
    assert.doesNotMatch(html, /prefers-color-scheme/);
  }
});
