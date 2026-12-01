import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../public/blog-share.js", import.meta.url), "utf8");

function setup(navigatorOverrides = {}, documentUrl = "https://example.test/article") {
  const handlers = { platforms: {} };
  const events = [];
  const status = {
    dataset: { copySuccess: "Link copied", copyFailure: "Copy failed" },
    setAttribute(name, value) { this[name] = value; },
  };
  const manualField = {
    hidden: true,
    focus() { this.focused = true; },
    select() { this.selected = true; },
  };
  const nativeButton = {
    hidden: true,
    disabled: false,
    dataset: {
      shareTitle: "Article",
      shareText: "Short description",
      shareUrl: "https://example.test/article",
      shareTrackedUrl: "https://example.test/article?utm_source=native&utm_medium=social&utm_campaign=blog_share",
    },
    addEventListener(_type, callback) { handlers.native = callback; },
  };
  const copyButton = {
    disabled: false,
    dataset: { shareUrl: "https://example.test/article" },
    addEventListener(_type, callback) { handlers.copy = callback; },
  };
  const links = ["facebook", "telegram", "whatsapp"].map((platform) => ({
    dataset: { sharePlatform: platform },
    addEventListener(_type, callback) { handlers.platforms[platform] = callback; },
  }));
  const panel = {
    dataset: { shareLocale: "uk", shareSlug: "article" },
    querySelector(selector) {
      if (selector === "[data-share-status]") return status;
      if (selector === "[data-share-native]") return nativeButton;
      if (selector === "[data-share-copy]") return copyButton;
      if (selector === "[data-share-manual-url]") return manualField;
      return null;
    },
    querySelectorAll() { return links; },
  };
  const document = {
    URL: documentUrl,
    head: { append() {} },
    body: { append() {} },
    querySelector(selector) { return selector === 'link[href="/blog-share.css"]' ? {} : null; },
    querySelectorAll() { return [panel]; },
    createElement() {
      return {
        style: {},
        setAttribute() {},
        select() {},
        remove() {},
      };
    },
    execCommand() { return false; },
  };
  const navigator = { clipboard: { async writeText(value) { this.copied = value; } }, ...navigatorOverrides };
  const fetch = async (_url, options) => {
    events.push(JSON.parse(options.body));
    return { ok: true, status: 201 };
  };
  vm.runInNewContext(source, { document, navigator, fetch, DOMException, URL, console });
  return { handlers, nativeButton, status, manualField, navigator, events };
}

test("the share button falls back to copying the canonical URL when Web Share is unavailable", async () => {
  const state = setup();
  assert.equal(state.nativeButton.hidden, false);
  await state.handlers.native();
  assert.equal(state.navigator.clipboard.copied, "https://example.test/article");
  assert.equal(state.status.textContent, "Link copied");
  assert.equal(state.status.dataset.state, "success");
  assert.deepEqual(state.events, [
    { locale: "uk", slug: "article", action: "share_click", channel: "native" },
    { locale: "uk", slug: "article", action: "copy_link", channel: "copy" },
  ]);
});

test("the share button sends title, excerpt, and tagged URL through Web Share", async () => {
  let shared;
  const state = setup({ async share(payload) { shared = payload; } });
  await state.handlers.native();
  assert.equal(shared.title, "Article");
  assert.equal(shared.text, "Short description");
  assert.equal(shared.url, "https://example.test/article?utm_source=native&utm_medium=social&utm_campaign=blog_share");
  assert.deepEqual(state.events, [
    { locale: "uk", slug: "article", action: "share_click", channel: "native" },
  ]);
});

test("copy failure is announced and exposes the manual URL field", async () => {
  const state = setup({ clipboard: { async writeText() { throw new Error("Denied"); } } });
  await state.handlers.copy({ currentTarget: { ...state.nativeButton, dataset: { shareUrl: "https://example.test/article" } } });
  assert.equal(state.status.textContent, "Copy failed");
  assert.equal(state.status.role, "alert");
  assert.equal(state.manualField.hidden, false);
  assert.equal(state.manualField.focused, true);
  assert.deepEqual(state.events, []);
});

test("social clicks and tagged article visits are tracked separately", () => {
  const state = setup({}, "https://example.test/article?utm_source=whatsapp&utm_medium=social&utm_campaign=blog_share");
  state.handlers.platforms.facebook();

  assert.deepEqual(state.events, [
    { locale: "uk", slug: "article", action: "share_visit", channel: "whatsapp" },
    { locale: "uk", slug: "article", action: "share_click", channel: "facebook" },
  ]);
});
