const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const limit = 10 * 1024 * 1024;

function response(status, message) {
  return new Response(JSON.stringify(message), {
    status, headers: { ...cors, "Cache-Control": "no-store", "Content-Type": "application/json" },
  });
}

function imageMime(bytes) {
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

async function createPreviewUrls(privilegedClient, paths) {
  if (paths.length === 0) return new Map();
  const { data, error } = await privilegedClient.storage
    .from("blog-drafts-private")
    .createSignedUrls(paths, 60 * 30);
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("Invalid signed media preview response");
  const signedUrls = new Map();
  for (const item of data) {
    if (item?.error || typeof item?.path !== "string" ||
        typeof item.signedUrl !== "string" || !item.signedUrl) {
      throw new Error("Invalid signed media preview response");
    }
    signedUrls.set(item.path, item.signedUrl);
  }
  if (signedUrls.size !== paths.length) throw new Error("Incomplete signed media preview response");
  if (paths.some((path) => !signedUrls.has(path))) throw new Error("Incomplete signed media preview response");
  return signedUrls;
}

async function createPreviewUrl(privilegedClient, path) {
  const signedUrl = (await createPreviewUrls(privilegedClient, [path])).get(path);
  if (!signedUrl) throw new Error("Invalid signed media preview response");
  return signedUrl;
}

export function createMediaVerifier({ userClient, privilegedClient }) {
  return async (request) => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return response(405, { error: "Method not allowed" });
    const authorization = request.headers.get("authorization");
    const match = /^Bearer ([^\s]+)$/i.exec(authorization ?? "");
    if (!match) return response(401, { error: "Authentication required" });
    let body;
    try { body = await request.json(); } catch { return response(400, { error: "Invalid request" }); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return response(400, { error: "Invalid request" });
    const operation = body.operation ?? "verify";
    const previewPostByMedia = new Map();
    if (operation === "preview") {
      if (typeof body.postId !== "string" || !uuid.test(body.postId) ||
          !Array.isArray(body.mediaIds) || body.mediaIds.length < 1 || body.mediaIds.length > 100 ||
          body.mediaIds.some((id) => typeof id !== "string" || !uuid.test(id)) ||
          new Set(body.mediaIds).size !== body.mediaIds.length) {
        return response(400, { error: "Invalid media request" });
      }
      for (const id of body.mediaIds) previewPostByMedia.set(id, body.postId);
    } else if (operation === "preview-batch") {
      if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 50) {
        return response(400, { error: "Invalid media request" });
      }
      let totalMedia = 0;
      for (const item of body.items) {
        if (!item || typeof item.postId !== "string" || !uuid.test(item.postId) ||
            !Array.isArray(item.mediaIds) || item.mediaIds.length < 1 ||
            item.mediaIds.some((id) => typeof id !== "string" || !uuid.test(id))) {
          return response(400, { error: "Invalid media request" });
        }
        totalMedia += item.mediaIds.length;
        if (totalMedia > 100) return response(400, { error: "Invalid media request" });
        for (const id of item.mediaIds) {
          if (previewPostByMedia.has(id)) return response(400, { error: "Invalid media request" });
          previewPostByMedia.set(id, item.postId);
        }
      }
    } else if (operation === "verify") {
      if (typeof body.postId !== "string" || !uuid.test(body.postId) || typeof body.path !== "string") {
        return response(400, { error: "Invalid request" });
      }
      const pathParts = body.path.split("/");
      if (pathParts.length !== 2 || pathParts[0] !== body.postId || !uuid.test(pathParts[1])) {
        return response(400, { error: "Invalid media path" });
      }
    } else {
      return response(400, { error: "Invalid operation" });
    }

    try {
      const user = userClient(authorization);
      const { data: identity, error: identityError } = await user.auth.getUser(match[1]);
      if (identityError || !identity.user) return response(401, { error: "Authentication required" });
      const { data: allowed, error: roleError } = await user.rpc("has_admin_role", {
        p_roles: ["super_admin", "admin", "content_manager"],
      });
      if (roleError) throw roleError;
      if (allowed !== true) return response(403, { error: "Forbidden" });
      if (operation === "preview" || operation === "preview-batch") {
        const mediaIds = [...previewPostByMedia.keys()];
        let query = privilegedClient.from("blog_media")
          .select("id,private_path,owner_post_id")
          .eq("state", "verified");
        if (operation === "preview") query = query.eq("owner_post_id", body.postId);
        const { data: rows, error: queryError } = await query.in("id", mediaIds);
        if (queryError) throw queryError;
        if (!Array.isArray(rows)) throw new Error("Invalid media preview query response");
        const paths = [];
        const mediaByPath = new Map();
        const previews = {};
        for (const row of rows) {
          const expectedPostId = typeof row?.id === "string" ? previewPostByMedia.get(row.id) : undefined;
          if (!expectedPostId || row.owner_post_id !== expectedPostId || typeof row.private_path !== "string") {
            throw new Error("Invalid media preview record");
          }
          const pathParts = row.private_path.split("/");
          if (pathParts.length !== 2 || pathParts[0] !== expectedPostId || !uuid.test(pathParts[1])) {
            throw new Error("Invalid private media path");
          }
          paths.push(row.private_path);
          mediaByPath.set(row.private_path, row.id);
        }
        const signedUrls = await createPreviewUrls(privilegedClient, paths);
        for (const [path, mediaId] of mediaByPath) {
          const signedUrl = signedUrls.get(path);
          if (signedUrl) previews[mediaId] = signedUrl;
        }
        return response(200, { previews });
      }
      const { data: file, error: downloadError } = await user.storage.from("blog-drafts-private").download(body.path);
      if (downloadError) throw downloadError;
      if (!file || file.size < 1 || file.size > limit) return response(400, { error: "Invalid image size" });
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mime = imageMime(bytes);
      if (!mime || bytes.byteLength !== file.size) return response(400, { error: "Unsupported image content" });
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const previewUrl = await createPreviewUrl(privilegedClient, body.path);
      const { data, error } = await privilegedClient.rpc("blog_register_verified_media", {
        p_actor: identity.user.id, p_post_id: body.postId, p_private_path: body.path,
        p_sha256: hash, p_size_bytes: bytes.byteLength, p_mime: mime,
      });
      if (error) throw error;
      if (!data || typeof data.id !== "string" || !uuid.test(data.id)) throw new Error("Invalid registration response");
      return response(200, { id: data.id, previewUrl });
    } catch (error) {
      console.error("Blog media verification failed", { type: error instanceof Error ? error.name : "unknown" });
      return response(500, { error: "Media verification failed" });
    }
  };
}
