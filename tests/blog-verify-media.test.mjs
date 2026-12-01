import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createMediaVerifier } from "../supabase/functions/blog-verify-media/handler.mjs";

const postId = "123e4567-e89b-12d3-a456-426614174000";
const actor = "123e4567-e89b-12d3-a456-426614174099";
const mediaId = "123e4567-e89b-12d3-a456-426614174002";
const path = `${postId}/123e4567-e89b-12d3-a456-426614174001`;
const image = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2]);

function fixture({ allowed = true, validUser = true, bytes = image } = {}) {
  const calls = [];
  const route = createMediaVerifier({
    userClient() {
      return {
        auth: { async getUser() { return { data: { user: validUser ? { id: actor } : null } }; } },
        async rpc() { return { data: allowed }; },
        storage: { from() { return { async download() { return { data: new Blob([bytes]) }; } }; } },
      };
    },
    privilegedClient: {
      async rpc(name, params) {
        calls.push({ name, params });
        return { data: { id: mediaId } };
      },
    },
  });
  return { route, calls };
}

function request(body, token = "valid") {
  return new Request("https://example.test", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("verifier hashes downloaded bytes rather than trusting browser metadata", async () => {
  const { route, calls } = fixture();
  const result = await route(request({ postId, path, sha256: "forged", mime: "image/jpeg" }));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { id: mediaId });
  assert.equal(calls[0].name, "blog_register_verified_media");
  assert.equal(calls[0].params.p_actor, actor);
  assert.equal(calls[0].params.p_mime, "image/png");
  assert.equal(calls[0].params.p_size_bytes, image.length);
  assert.equal(calls[0].params.p_sha256, createHash("sha256").update(image).digest("hex"));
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
