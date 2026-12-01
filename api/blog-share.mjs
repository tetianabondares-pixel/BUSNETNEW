import { createSupabaseBlogRepository } from "../server/supabase-blog-repository.mjs";

const locales = new Set(["uk", "en", "it"]);
const channels = new Set(["native", "facebook", "telegram", "whatsapp", "copy"]);
const maxBodyBytes = 8192;

function failure(res, status, message) {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.status(status).send(JSON.stringify({ error: message }));
}

async function requestBody(req) {
  if (req.body !== undefined) return req.body;
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > maxBodyBytes) throw new RangeError("Request body too large");
    chunks.push(bytes);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function normalizeEvent(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { locale, slug, action, channel } = value;
  if (!locales.has(locale)
      || typeof slug !== "string"
      || !/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(slug)
      || slug.length > 200
      || !channels.has(channel)) return null;

  const validCombination = (action === "share_click" && channel !== "copy")
    || (action === "copy_link" && channel === "copy")
    || (action === "share_visit" && channel !== "copy");
  return validCombination ? { locale, slug, action, channel } : null;
}

export function createBlogShareHandler(repository) {
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return failure(res, 405, "Method not allowed");
    }
    if (req.headers?.["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return failure(res, 415, "Content-Type must be application/json");
    }
    if (!repository) return failure(res, 503, "Share analytics is temporarily unavailable.");

    let event;
    try {
      const body = await requestBody(req);
      if (typeof body === "string" || Buffer.isBuffer(body)) {
        if (Buffer.byteLength(body) > maxBodyBytes) return failure(res, 413, "Request body too large");
        event = normalizeEvent(JSON.parse(body.toString()));
      } else {
        if (Buffer.byteLength(JSON.stringify(body)) > maxBodyBytes) return failure(res, 413, "Request body too large");
        event = normalizeEvent(body);
      }
    } catch (error) {
      if (error instanceof RangeError) return failure(res, 413, "Request body too large");
      return failure(res, 400, "Invalid share event request");
    }
    if (!event) return failure(res, 400, "Invalid share event request");

    try {
      const saved = await repository.trackArticleShareEvent(event);
      if (saved !== true) return failure(res, 404, "Article not found");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.status(201).send(JSON.stringify({ ok: true }));
    } catch (error) {
      console.error("Blog share event request failed", {
        errorType: error instanceof Error ? error.name : "unknown",
      });
      return failure(res, 503, "Share analytics is temporarily unavailable.");
    }
  };
}

let serverRepository = null;
try {
  serverRepository = createSupabaseBlogRepository();
} catch (error) {
  console.error("Blog share server repository unavailable", {
    errorType: error instanceof Error ? error.name : "unknown",
  });
}

export default createBlogShareHandler(serverRepository);
