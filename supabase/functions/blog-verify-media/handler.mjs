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

async function createPreviewUrl(privilegedClient, path) {
  const { data, error } = await privilegedClient.storage
    .from("blog-drafts-private")
    .createSignedUrl(path, 60 * 30);
  if (error) throw error;
  if (typeof data?.signedUrl !== "string" || !data.signedUrl) {
    throw new Error("Invalid signed media preview response");
  }
  return data.signedUrl;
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
    if (!body || typeof body !== "object" || typeof body.postId !== "string" ||
        !uuid.test(body.postId)) return response(400, { error: "Invalid request" });
    const operation = body.operation ?? "verify";
    if (operation === "preview") {
      if (!Array.isArray(body.mediaIds) || body.mediaIds.length < 1 || body.mediaIds.length > 100 ||
          body.mediaIds.some((id) => typeof id !== "string" || !uuid.test(id)) ||
          new Set(body.mediaIds).size !== body.mediaIds.length) {
        return response(400, { error: "Invalid media request" });
      }
    } else if (operation === "verify") {
      if (typeof body.path !== "string") return response(400, { error: "Invalid request" });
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
      if (operation === "preview") {
        const { data: rows, error: queryError } = await privilegedClient.from("blog_media")
          .select("id,private_path")
          .eq("owner_post_id", body.postId)
          .eq("state", "verified")
          .in("id", body.mediaIds);
        if (queryError) throw queryError;
        if (!Array.isArray(rows)) throw new Error("Invalid media preview query response");
        const previews = {};
        for (const row of rows) {
          if (!row || !body.mediaIds.includes(row.id) || typeof row.id !== "string" ||
              typeof row.private_path !== "string") {
            throw new Error("Invalid media preview record");
          }
          const pathParts = row.private_path.split("/");
          if (pathParts.length !== 2 || pathParts[0] !== body.postId || !uuid.test(pathParts[1])) {
            throw new Error("Invalid private media path");
          }
          previews[row.id] = await createPreviewUrl(privilegedClient, row.private_path);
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
