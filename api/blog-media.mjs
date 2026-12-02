import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createSupabaseBlogRepository } from "../server/supabase-blog-repository.mjs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash = /^[0-9a-f]{64}$/;
const maxBytes = 10 * 1024 * 1024;
const chunkBytes = 64 * 1024;

function matchesMime(bytes, mime) {
  if (mime === "image/png") {
    return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (mime === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  }
  if (mime === "image/webp") {
    return bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  }
  return false;
}

function failure(res, status, message) {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (status === 503) res.setHeader("Retry-After", "3600");
  return res.status(status).send(message);
}

export function createBlogMediaHandler(repository) {
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD");
      return failure(res, 405, "Method not allowed");
    }

    const { publicId, contentHash } = req.query;
    if (typeof publicId !== "string" || !uuid.test(publicId) ||
        typeof contentHash !== "string" || !hash.test(contentHash)) {
      return failure(res, 404, "Not found");
    }
    if (!repository) return failure(res, 503, "Blog media is temporarily unavailable.");

    try {
      const media = await repository.findPublishedMedia(publicId, contentHash);
      if (!media || media.isPublished !== true || media.postDeleted !== false) {
        return failure(res, 404, "Not found");
      }
      if (typeof media.publicId !== "string" || media.publicId.toLowerCase() !== publicId.toLowerCase() ||
          media.contentHash !== contentHash || !(media.bytes instanceof Uint8Array) ||
          media.bytes.byteLength === 0 || media.bytes.byteLength > maxBytes) {
        throw new Error("Invalid published media");
      }
      const bytes = Buffer.from(media.bytes);
      if (!matchesMime(bytes, media.mime) || createHash("sha256").update(bytes).digest("hex") !== contentHash) {
        throw new Error("Published media integrity check failed");
      }
      res.setHeader("Content-Type", media.mime);
      res.setHeader("Content-Length", String(bytes.length));
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.setHeader("Cache-Control", "public, max-age=300, s-maxage=300, must-revalidate");
      if (req.method === "HEAD") return res.status(200).end();
      res.status(200);
      const chunks = function* () {
        for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
          yield bytes.subarray(offset, offset + chunkBytes);
        }
      };
      await pipeline(Readable.from(chunks()), res);
    } catch (error) {
      console.error("Blog media request failed", { errorType: error instanceof Error ? error.name : "unknown" });
      if (res.headersSent || res.destroyed) return;
      return failure(res, 503, "Blog media is temporarily unavailable.");
    }
  };
}

let serverRepository = null;
try {
  serverRepository = createSupabaseBlogRepository();
} catch (error) {
  console.error("Blog media server repository unavailable", {
    errorType: error instanceof Error ? error.name : "unknown",
  });
}

export default createBlogMediaHandler(serverRepository);
