import assert from "node:assert/strict";
import test from "node:test";
import { postRevisions } from "../src/features/blog/blog-revisions.ts";

test("post action revisions capture translation identity, publication state and absent languages", () => {
  const revisions = postRevisions({
    uk: { draft: { translationId: "uk-1", version: 7 }, publication: { revision: 3 }, publicationRevision: 3 },
    it: { draft: { translationId: "it-1", version: 2 }, publication: null, publicationRevision: 4 },
  });
  assert.deepEqual(revisions, {
    uk: { translationId: "uk-1", draftVersion: 7, publicationRevision: 3 },
    en: null,
    it: { translationId: "it-1", draftVersion: 2, publicationRevision: 4 },
  });
});
