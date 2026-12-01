// Keep this server-only adapter outside api/ so Vercel does not expose it as a route.
import { createClient } from "@supabase/supabase-js";

function validCover(cover) {
  if (cover == null) return true;
  if (typeof cover.url !== "string" || typeof cover.alt !== "string" || !cover.alt.trim()) return false;
  try {
    return ["http:", "https:"].includes(new URL(cover.url).protocol);
  } catch {
    return false;
  }
}

function normalizePublicArticle(article) {
  const valid = article
    && ["uk", "en", "it"].includes(article.locale)
    && typeof article.postId === "string"
    && typeof article.slug === "string"
    && /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(article.slug)
    && article.slug.length <= 200
    && typeof article.title === "string"
    && article.title.trim().length > 0
    && typeof article.excerpt === "string"
    && article.excerpt.trim().length > 0
    && !Number.isNaN(Date.parse(article.publishedAt))
    && !Number.isNaN(Date.parse(article.updatedAt))
    && validCover(article.cover);
  if (!valid) {
    console.error("Skipping invalid published blog list item", {
      postId: article?.postId,
      locale: article?.locale,
    });
    return null;
  }
  return { ...article, status: "published", postDeleted: false };
}

export function createSupabaseBlogRepository(clientOverride) {
  let client = clientOverride;
  if (!client) {
    const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_PUBLISHABLE_KEY
      ?? process.env.SUPABASE_ANON_KEY
      ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY
      ?? process.env.VITE_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error("Blog Supabase server credentials are not configured");
    client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  return {
    async listPublications() {
      const articles = [];
      const seenCursors = new Set();
      let cursor = null;
      for (let pageNumber = 0; pageNumber < 1000; pageNumber += 1) {
        const { data, error } = await client.rpc("blog_public_list", {
          p_locale: "all",
          p_limit: 100,
          p_before_at: cursor?.publishedAt ?? null,
          p_before_post: cursor?.postId ?? null,
          p_before_locale: cursor?.locale ?? null,
        });
        if (error) throw error;
        if (!Array.isArray(data?.articles)) throw new Error("Invalid public blog list");
        for (const article of data.articles) {
          const normalized = normalizePublicArticle(article);
          if (normalized) articles.push(normalized);
        }
        if (data.nextCursor == null) return articles;
        const next = data.nextCursor;
        if (typeof next.publishedAt !== "string"
            || typeof next.postId !== "string"
            || !["uk", "en", "it"].includes(next.locale)
            || data.articles.length === 0) {
          throw new Error("Invalid public blog list cursor");
        }
        const cursorKey = `${next.publishedAt}:${next.postId}:${next.locale}`;
        if (seenCursors.has(cursorKey)) throw new Error("Public blog list cursor did not advance");
        seenCursors.add(cursorKey);
        cursor = next;
      }
      throw new Error("Public blog list exceeded the pagination limit");
    },

    async listFeaturedPublications(locale) {
      if (!["uk", "en", "it"].includes(locale)) throw new Error("Invalid blog locale");
      const { data, error } = await client.rpc("blog_public_list", {
        p_locale: locale,
        p_limit: 3,
        p_before_at: null,
        p_before_post: null,
        p_before_locale: null,
      });
      if (error) throw error;
      if (!Array.isArray(data?.articles)) throw new Error("Invalid featured blog list");
      return data.articles
        .slice(0, 3)
        .map(normalizePublicArticle)
        .filter((article) => article !== null && article.locale === locale);
    },

    async findByPath(locale, slug) {
      const { data, error } = await client.rpc("blog_public_get", {
        p_locale: locale,
        p_slug: slug,
      });
      if (error) throw error;
      if (!data) return null;
      return data;
    },

    async listTranslations(postId) {
      const { data, error } = await client.rpc("blog_public_translations", {
        p_post_id: postId,
      });
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("Invalid public translations");
      return data;
    },

    async findPublishedMedia(publicId, contentHash) {
      const { data: media, error } = await client.rpc("blog_public_media", {
        p_public_id: publicId,
        p_content_hash: contentHash,
      });
      if (error) throw error;
      if (media == null) return null;
      if (media.bucket !== "blog-drafts-private"
          || typeof media.path !== "string"
          || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(media.path)
          || !["image/jpeg", "image/png", "image/webp"].includes(media.mime)
          || !Number.isInteger(media.sizeBytes)
          || media.sizeBytes < 1
          || media.sizeBytes > 10 * 1024 * 1024
          || media.publicId.toLowerCase() !== publicId.toLowerCase()
          || media.contentHash !== contentHash
          || media.isPublished !== true
          || media.postDeleted !== false) {
        throw new Error("Invalid published media metadata");
      }
      const { data: file, error: storageError } = await client.storage
        .from(media.bucket)
        .download(media.path);
      if (storageError) throw storageError;
      if (!file) throw new Error("Published media object was not returned");
      if (file.size !== media.sizeBytes) throw new Error("Published media size does not match metadata");
      return {
        publicId: media.publicId,
        contentHash: media.contentHash,
        mime: media.mime,
        bytes: new Uint8Array(await file.arrayBuffer()),
        isPublished: true,
        postDeleted: false,
      };
    },

    async submitArticleFeedback(feedback) {
      const { data, error } = await client.rpc("blog_submit_article_feedback", {
        p_locale: feedback.locale,
        p_slug: feedback.slug,
        p_helpful: feedback.helpful,
        p_reason: feedback.reason,
        p_comment: feedback.comment,
      });
      if (error) throw error;
      if (typeof data !== "boolean") throw new Error("Invalid blog feedback response");
      return data;
    },

    async trackArticleShareEvent(event) {
      const { data, error } = await client.rpc("blog_track_share_event", {
        p_locale: event.locale,
        p_slug: event.slug,
        p_action: event.action,
        p_channel: event.channel,
      });
      if (error) throw error;
      if (typeof data !== "boolean") throw new Error("Invalid blog share event response");
      return data;
    },
  };
}
