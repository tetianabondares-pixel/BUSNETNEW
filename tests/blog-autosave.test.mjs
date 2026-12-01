import assert from "node:assert/strict";
import test from "node:test";
import { DraftAutosave } from "../src/features/blog/draft-autosave.ts";

function draft(title = "Original", version = 1) {
  return {
    translationId: "translation-1", locale: "uk", slug: "article", title, excerpt: "", content: [],
    coverId: null, coverAlt: "",
    seo: { metaTitle: "", metaDescription: "", ogTitle: "", ogDescription: "", ogImageId: null },
    categories: [], tags: [], version, updatedAt: "2026-11-30T12:00:00Z", updatedBy: "editor",
  };
}

test("debounces editing and saves only the latest draft", async () => {
  const saves = [];
  const autosave = new DraftAutosave(draft(), async (value, version) => {
    saves.push({ title: value.title, version });
    return { kind: "saved", draft: { ...value, version: version + 1, updatedAt: "2026-11-30T13:00:00Z" } };
  }, () => {}, 20);
  autosave.update(draft("One"));
  autosave.update(draft("Two"));
  autosave.update(draft("Three"));
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(saves, [{ title: "Three", version: 1 }]);
  assert.equal(autosave.snapshot().status, "saved");
  assert.equal(autosave.snapshot().lastSavedAt, "2026-11-30T13:00:00Z");
  assert.equal(autosave.close(), true);
});

test("changes made during saving use the new version without losing text", async () => {
  const saves = [];
  let releaseFirst;
  const first = new Promise((resolve) => { releaseFirst = resolve; });
  const autosave = new DraftAutosave(draft(), async (value, version) => {
    saves.push({ title: value.title, version });
    if (saves.length === 1) await first;
    return { kind: "saved", draft: { ...value, version: version + 1 } };
  }, () => {}, 10000);
  autosave.update(draft("First edit"));
  const flushing = autosave.flush();
  autosave.update(draft("Later edit"));
  assert.equal(autosave.close(), false);
  releaseFirst();
  assert.equal(await flushing, true);
  assert.deepEqual(saves, [{ title: "First edit", version: 1 }, { title: "Later edit", version: 2 }]);
  assert.equal(autosave.snapshot().draft.title, "Later edit");
  assert.equal(autosave.close(), true);
});

test("conflicts preserve local text until the editor explicitly resolves them", async () => {
  const versions = [];
  const autosave = new DraftAutosave(draft(), async (value, version) => {
    versions.push(version);
    if (version === 1) return { kind: "conflict", current: draft("Other editor", 2) };
    return { kind: "saved", draft: { ...value, version: version + 1 } };
  }, () => {}, 10000);
  autosave.update(draft("My edit"));
  assert.equal(await autosave.flush(), false);
  assert.equal(autosave.snapshot().status, "conflict");
  assert.equal(autosave.snapshot().draft.title, "My edit");
  assert.equal(autosave.snapshot().conflict.title, "Other editor");
  assert.equal(autosave.close(), false);
  autosave.resolveConflict("keep-local");
  assert.equal(await autosave.flush(), true);
  assert.deepEqual(versions, [1, 2]);
  assert.equal(autosave.close(), true);
});

test("a failed save remains unsaved and can be retried", async () => {
  let attempts = 0;
  const autosave = new DraftAutosave(draft(), async (value, version) => {
    attempts += 1;
    if (attempts === 1) throw new Error("offline");
    return { kind: "saved", draft: { ...value, version: version + 1 } };
  }, () => {}, 10000);
  autosave.update(draft("Keep this"));
  assert.equal(await autosave.flush(), false);
  assert.equal(autosave.snapshot().error, "offline");
  assert.equal(autosave.close(), false);
  assert.equal(await autosave.retry(), true);
  assert.equal(autosave.snapshot().draft.title, "Keep this");
  assert.equal(autosave.close(), true);
});

test("concurrent flushes do not write the same version twice", async () => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  let calls = 0;
  const autosave = new DraftAutosave(draft(), async (value, version) => {
    calls += 1;
    await pending;
    return { kind: "saved", draft: { ...value, version: version + 1 } };
  }, () => {}, 10000);
  autosave.update(draft("Edit"));
  const first = autosave.flush();
  const second = autosave.flush();
  release();
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(calls, 1);
  assert.equal(autosave.close(), true);
});

test("recreated translations require explicit conflict resolution before saving local content", async () => {
  const attempts = [];
  const replacement = { ...draft("Replacement"), translationId: "translation-2" };
  const autosave = new DraftAutosave(draft(), async (value, version) => {
    attempts.push({ id: value.translationId, version });
    if (value.translationId === "translation-1") return { kind: "conflict", current: replacement };
    return { kind: "saved", draft: { ...value, version: version + 1 } };
  }, () => {}, 10000);
  autosave.update(draft("Local edit"));
  assert.equal(await autosave.flush(), false);
  assert.equal(autosave.snapshot().draft.title, "Local edit");
  autosave.resolveConflict("keep-local");
  assert.equal(await autosave.flush(), true);
  assert.deepEqual(attempts, [{ id: "translation-1", version: 1 }, { id: "translation-2", version: 1 }]);
  assert.equal(autosave.snapshot().draft.title, "Local edit");
  assert.equal(autosave.close(), true);
});
