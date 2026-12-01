import assert from "node:assert/strict";
import test from "node:test";
import { documentToRuns, isAllowedBlogLink, runsToDocument, splitPastedParagraphs } from "../src/features/blog/rich-text.ts";

test("rich text round-trips formatting and internal and external links", () => {
  const runs = [
    { text: "Bold", bold: true },
    { text: " italic", italic: true },
    { text: " search", href: "/#trip-search" },
    { text: " source", href: "https://example.com/info", bold: true },
  ];
  assert.deepEqual(documentToRuns(runsToDocument(runs)), runs);
});

test("unsafe links and unsupported content fail explicitly", () => {
  for (const url of ["javascript:alert(1)", "//example.com", "/\\example.com", "data:text/html,test"]) {
    assert.equal(isAllowedBlogLink(url), false);
  }
  assert.equal(isAllowedBlogLink("/#trip-search"), true);
  assert.throws(() => runsToDocument([{ text: "x", href: "javascript:alert(1)" }]));
  assert.throws(() => documentToRuns({
    type: "doc",
    content: [{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "x" }] }],
  }));
});

test("pasted plain text keeps paragraph breaks and ignores blank lines", () => {
  assert.deepEqual(splitPastedParagraphs("First paragraph\r\n\r\nSecond paragraph\nThird paragraph"), [
    "First paragraph",
    "Second paragraph",
    "Third paragraph",
  ]);
});
