import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createMediaVerifier } from "../supabase/functions/blog-verify-media/handler.mjs";

const postId = "123e4567-e89b-12d3-a456-426614174000";
const actor = "123e4567-e89b-12d3-a456-426614174099";
const mediaId = "123e4567-e89b-12d3-a456-426614174002";
const path = `${postId}/123e4567-e89b-12d3-a456-426614174001`;
const image = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2]);

function fixture({
  allowed = true,
  validUser = true,
  bytes = image,
  previewRows = [{ id: mediaId, private_path: path, owner_post_id: postId, state: "verified" }],
} = {}) {
  const calls = [];
  const signedPaths = [];
  const signedUrlBatches = [];
  const route = createMediaVerifier({
    userClient() {
      return {
        auth: { async getUser() { return { data: { user: validUser ? { id: actor } : null } }; } },
        async rpc() { return { data: allowed }; },
        storage: { from() { return { async download() { return { data: new Blob([bytes]) }; } }; } },
      };
    },
    privilegedClient: {
      from(table) {
        assert.equal(table, "blog_media");
        const filters = {};
        const query = {
          select() { return query; },
          eq(column, value) { filters[column] = value; return query; },
          in(column, values) {
            filters[column] = values;
            return Promise.resolve({
              data: previewRows.filter((row) =>
                (!filters.owner_post_id || row.owner_post_id === filters.owner_post_id) &&
                row.state === filters.state &&
                filters.id.includes(row.id)),
            });
          },
        };
        return query;
      },
      storage: {
        from(bucket) {
          assert.equal(bucket, "blog-drafts-private");
          return {
            async createSignedUrl(assetPath, expiry) {
              assert.equal(expiry, 60 * 30);
              signedPaths.push(assetPath);
              return { data: { signedUrl: `https://signed.example/${assetPath}` } };
            },
            async createSignedUrls(paths, expiry) {
              assert.equal(expiry, 60 * 30);
              signedPaths.push(...paths);
              signedUrlBatches.push(paths);
              return {
                data: paths.map((assetPath) => ({
                  path: assetPath,
                  signedUrl: `https://signed.example/${assetPath}`,
                  error: null,
                })),
                error: null,
              };
            },
          };
        },
      },
      async rpc(name, params) {
        calls.push({ name, params });
        return { data: { id: mediaId } };
      },
    },
  });
  return { route, calls, signedPaths, signedUrlBatches };
}

function request(body, token = "valid") {
  return new Request("https://example.test", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("verifier hashes downloaded bytes rather than trusting browser metadata", async () => {
  const { route, calls, signedPaths } = fixture();
  const result = await route(request({ postId, path, sha256: "forged", mime: "image/jpeg" }));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { id: mediaId, previewUrl: `https://signed.example/${path}` });
  assert.deepEqual(signedPaths, [path]);
  assert.equal(calls[0].name, "blog_register_verified_media");
  assert.equal(calls[0].params.p_actor, actor);
  assert.equal(calls[0].params.p_mime, "image/png");
  assert.equal(calls[0].params.p_size_bytes, image.length);
  assert.equal(calls[0].params.p_sha256, createHash("sha256").update(image).digest("hex"));
});

test("preview requests sign only verified media owned by the requested post", async () => {
  const otherMediaId = "123e4567-e89b-12d3-a456-426614174003";
  const otherPath = `${postId}/123e4567-e89b-12d3-a456-426614174004`;
  const { route, signedPaths } = fixture({
    previewRows: [
      { id: mediaId, private_path: path, owner_post_id: postId, state: "verified" },
      { id: otherMediaId, private_path: otherPath, owner_post_id: otherMediaId, state: "verified" },
    ],
  });
  const result = await route(request({ operation: "preview", postId, mediaIds: [mediaId, otherMediaId] }));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), {
    previews: { [mediaId]: `https://signed.example/${path}` },
  });
  assert.deepEqual(signedPaths, [path]);
});

test("batch preview signs covers from multiple posts in one storage request", async () => {
  const secondPostId = "123e4567-e89b-12d3-a456-426614174010";
  const secondMediaId = "123e4567-e89b-12d3-a456-426614174011";
  const secondPath = `${secondPostId}/123e4567-e89b-12d3-a456-426614174012`;
  const { route, signedUrlBatches } = fixture({
    previewRows: [
      { id: mediaId, private_path: path, owner_post_id: postId, state: "verified" },
      { id: secondMediaId, private_path: secondPath, owner_post_id: secondPostId, state: "verified" },
    ],
  });
  const result = await route(request({
    operation: "preview-batch",
    items: [
      { postId, mediaIds: [mediaId] },
      { postId: secondPostId, mediaIds: [secondMediaId] },
    ],
  }));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), {
    previews: {
      [mediaId]: `https://signed.example/${path}`,
      [secondMediaId]: `https://signed.example/${secondPath}`,
    },
  });
  assert.deepEqual(signedUrlBatches, [[path, secondPath]]);
});

test("batch preview does not sign a media ID for a different owning post", async () => {
  const otherPostId = "123e4567-e89b-12d3-a456-426614174020";
  const otherPath = `${otherPostId}/123e4567-e89b-12d3-a456-426614174021`;
  const { route, signedPaths } = fixture({
    previewRows: [{ id: mediaId, private_path: otherPath, owner_post_id: otherPostId, state: "verified" }],
  });
  const result = await route(request({
    operation: "preview-batch",
    items: [{ postId, mediaIds: [mediaId] }],
  }));
  assert.equal(result.status, 500);
  assert.deepEqual(signedPaths, []);
});

test("verifier rejects wrong roles, wrong paths and unsupported bytes", async () => {
  for (const [options, body, status] of [
    [{ validUser: false }, { postId, path }, 401],
    [{ allowed: false }, { postId, path }, 403],
    [{}, { postId, path: `${postId}/../bad` }, 400],
    [{ bytes: new Uint8Array([1, 2, 3]) }, { postId, path }, 400],
  ]) {
    const { route, calls } = fixture(options);
    assert.equal((await route(request(body))).status, status);
    assert.equal(calls.length, 0);
  }
});

test("preview requests reject invalid IDs before signing media", async () => {
  const { route, signedPaths } = fixture();
  const result = await route(request({ operation: "preview", postId, mediaIds: ["not-a-uuid"] }));
  assert.equal(result.status, 400);
  assert.deepEqual(signedPaths, []);
});
