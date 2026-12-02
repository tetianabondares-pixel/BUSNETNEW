import { supabase } from "@/lib/supabase";
import type {
  BlogAdminRepository,
  BlogDraft,
  BlogHistoryCursor,
  BlogHistoryPage,
  BlogActionResult,
  BlogLocale,
  BlogMediaPreviewRequest,
  BlogMedia,
  BlogPost,
  BlogPostCursor,
  BlogPostFilter,
  BlogPostPage,
  BlogPostRevisions,
  BlogTranslation,
  BlogTranslationRevision,
  BlogShareAnalyticsRow,
  BlogShareChannel,
  PublishResult,
  SaveDraftResult,
} from "./blog-types";
import { postRevisions } from "./blog-revisions";

function unwrap<T>(data: T | null, error: unknown): T {
  if (error) throw error instanceof Error ? error : new Error(String(error));
  if (data == null) throw new Error("Blog operation returned no data");
  return data;
}

function isUnsupportedPreviewBatch(error: unknown): boolean {
  if (!(error instanceof Error) || error.name !== "FunctionsHttpError") return false;
  const context = (error as Error & { context?: unknown }).context;
  return context instanceof Response && context.status === 400;
}

function normalizePost(value: any): BlogPost {
  const translations: BlogPost["translations"] = {};
  for (const locale of ["uk", "en", "it"] as BlogLocale[]) {
    const item = value?.translations?.[locale];
    if (!item?.draft) continue;
    translations[locale] = {
      draft: {
        translationId: item.draft.translationId,
        locale,
        slug: item.draft.slug ?? "",
        title: item.draft.title ?? "",
        excerpt: item.draft.excerpt ?? "",
        content: item.draft.content ?? [],
        coverId: item.draft.coverId ?? null,
        coverAlt: item.draft.coverAlt ?? "",
        seo: item.draft.seo ?? {
          metaTitle: "", metaDescription: "", ogTitle: "", ogDescription: "", ogImageId: null,
        },
        categories: item.draft.categories ?? [],
        tags: item.draft.tags ?? [],
        version: item.draft.version,
        updatedAt: item.draft.updatedAt,
        updatedBy: item.draft.updatedBy ?? null,
      },
      publication: item.publication ?? null,
      publicationRevision: item.publicationRevision ?? item.publication?.revision ?? null,
      previouslyPublished: item.previouslyPublished ?? false,
    };
  }
  return {
    id: value.id,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    deletedAt: value.deletedAt ?? null,
    lastEditedBy: value.lastEditedBy ?? null,
    translations,
  };
}

export class SupabaseBlogRepository implements BlogAdminRepository {
  async list(filter: BlogPostFilter, before: BlogPostCursor | null): Promise<BlogPostPage> {
    const { data, error } = await supabase.rpc("blog_admin_list", {
      p_search: filter.search,
      p_locale: filter.locale,
      p_status: filter.status,
      p_sort: filter.sort,
      p_limit: 50,
      p_cursor_at: before?.sortAt ?? null,
      p_cursor_id: before?.id ?? null,
    });
    const page = unwrap(data as any, error);
    return {
      posts: (page.posts ?? []).map((post: any) => normalizePost(post)),
      nextCursor: page.nextCursor ?? null,
    };
  }

  async get(postId: string): Promise<BlogPost> {
    const { data, error } = await supabase.rpc("blog_admin_get", { p_post_id: postId });
    return normalizePost(unwrap(data as any, error));
  }

  async create(locale: BlogLocale = "uk"): Promise<BlogPost> {
    const { data, error } = await supabase.rpc("blog_create_post", { p_locale: locale });
    const result = unwrap(data as any, error);
    return this.get(result.postId);
  }

  async duplicate(postId: string): Promise<BlogPost> {
    const { data, error } = await supabase.rpc("blog_duplicate_post", { p_post_id: postId });
    return this.get(unwrap(data as any, error).postId);
  }

  async addTranslation(postId: string, locale: BlogLocale): Promise<BlogTranslation> {
    const { data, error } = await supabase.rpc("blog_add_translation", {
      p_post_id: postId,
      p_locale: locale,
    });
    const result = unwrap(data as any, error);
    const draft = result.draft;
    return {
      draft: {
        translationId: draft.translationId,
        locale,
        slug: draft.slug ?? "",
        title: draft.title ?? "",
        excerpt: draft.excerpt ?? "",
        content: draft.content ?? [],
        coverId: draft.coverId ?? null,
        coverAlt: draft.coverAlt ?? "",
        seo: draft.seo,
        categories: draft.categories ?? [],
        tags: draft.tags ?? [],
        version: draft.version,
        updatedAt: draft.updatedAt,
        updatedBy: draft.updatedBy ?? null,
      },
      publication: result.publication ?? null,
      publicationRevision: result.publicationRevision ?? result.publication?.revision ?? null,
      previouslyPublished: result.previouslyPublished ?? false,
    };
  }

  async removeTranslation(postId: string, locale: BlogLocale, expected: BlogTranslationRevision): Promise<"removed" | "conflict" | "published"> {
    const { data, error } = await supabase.rpc("blog_remove_translation", {
      p_post_id: postId,
      p_locale: locale,
      p_expected: expected,
    });
    const result = unwrap(data as any, error);
    if (result.kind === "ok") return "removed";
    if (result.kind === "conflict" || result.kind === "published") return result.kind;
    throw new Error("Invalid blog translation removal response");
  }

  async saveDraft(postId: string, draft: BlogDraft, expectedVersion: number): Promise<SaveDraftResult> {
    const { data, error } = await supabase.rpc("blog_save_draft", {
      p_post_id: postId,
      p_locale: draft.locale,
      p_expected_version: expectedVersion,
      p_draft: draft,
    });
    const result = unwrap(data as any, error);
    if (result.kind === "conflict") return { kind: "conflict", current: normalizeDraft(result.current) };
    return { kind: "saved", draft: normalizeDraft(result.draft) };
  }

  async publish(postId: string, locale: BlogLocale, expected: BlogTranslationRevision): Promise<PublishResult> {
    const { data, error } = await supabase.rpc("blog_publish_translation", {
      p_post_id: postId,
      p_locale: locale,
      p_expected: expected,
    });
    const result = unwrap(data as any, error);
    if (result.kind === "conflict") return { kind: "conflict" };
    if (result.kind === "published" && result.publication) {
      return { kind: "published", publication: result.publication };
    }
    throw new Error("Invalid blog publication response");
  }

  async unpublish(postId: string, locale: BlogLocale, expected: BlogTranslationRevision): Promise<BlogActionResult> {
    const { data, error } = await supabase.rpc("blog_unpublish_translation", {
      p_post_id: postId,
      p_locale: locale,
      p_expected: expected,
    });
    return normalizeActionResult(data, error, ["ok", "conflict", "not_published"]);
  }

  async unpublishAll(postId: string, expected: BlogPostRevisions): Promise<BlogActionResult> {
    const { data, error } = await supabase.rpc("blog_unpublish_all", {
      p_post_id: postId,
      p_expected: expected,
    });
    return normalizeActionResult(data, error, ["ok", "conflict"]);
  }

  async moveToTrash(postId: string, expected: BlogPostRevisions): Promise<BlogActionResult> {
    const { data, error } = await supabase.rpc("blog_move_to_trash", {
      p_post_id: postId,
      p_expected: expected,
    });
    return normalizeActionResult(data, error, ["ok", "conflict"]);
  }

  async restore(postId: string): Promise<BlogPost> {
    const { data, error } = await supabase.rpc("blog_restore", { p_post_id: postId });
    return normalizePost(unwrap(data as any, error));
  }

  async deletePermanently(postId: string): Promise<void> {
    const { data, error } = await supabase.rpc("blog_delete_permanently", { p_post_id: postId });
    const result = unwrap(data as any, error);
    if (result.kind !== "ok") throw new Error("Invalid permanent blog deletion response");
  }

  async history(postId: string, before: BlogHistoryCursor | null): Promise<BlogHistoryPage> {
    const { data, error } = await supabase.rpc("blog_history", {
      p_post_id: postId,
      p_limit: 50,
      p_before_at: before?.occurredAt ?? null,
      p_before_id: before?.id ?? null,
    });
    const page = unwrap(data as any, error);
    return { events: page.events ?? [], nextCursor: page.nextCursor ?? null };
  }

  async shareAnalytics(postId: string): Promise<BlogShareAnalyticsRow[]> {
    const { data, error } = await supabase.rpc("blog_admin_share_analytics", { p_post_id: postId });
    const result = unwrap<unknown>(data, error);
    if (!Array.isArray(result)) throw new Error("Invalid blog share analytics response");

    return result.map((value): BlogShareAnalyticsRow => {
      if (!value || typeof value !== "object") throw new Error("Invalid blog share analytics row");
      const row = value as Record<string, unknown>;
      const locale = row.locale;
      const channel = row.channel;
      const shareClicks = row.share_clicks;
      const copyLinks = row.copy_links;
      const visits = row.visits;
      if ((locale !== "uk" && locale !== "en" && locale !== "it")
          || (channel !== "native" && channel !== "facebook" && channel !== "telegram" && channel !== "whatsapp" && channel !== "copy")
          || typeof shareClicks !== "number" || !Number.isSafeInteger(shareClicks) || shareClicks < 0
          || typeof copyLinks !== "number" || !Number.isSafeInteger(copyLinks) || copyLinks < 0
          || typeof visits !== "number" || !Number.isSafeInteger(visits) || visits < 0) {
        throw new Error("Invalid blog share analytics row");
      }
      return { locale, channel: channel as BlogShareChannel, shareClicks, copyLinks, visits };
    });
  }

  async getMediaPreviews(postId: string, mediaIds: string[]): Promise<Record<string, string>> {
    if (mediaIds.length === 0) return {};
    const resolved: Record<string, string> = {};
    for (let offset = 0; offset < mediaIds.length; offset += 100) {
      const batch = mediaIds.slice(offset, offset + 100);
      const { data, error } = await supabase.functions.invoke("blog-verify-media", {
        body: { operation: "preview", postId, mediaIds: batch },
      });
      const result = unwrap(data as { previews?: unknown } | null, error);
      if (typeof result.previews !== "object" || result.previews === null || Array.isArray(result.previews)) {
        throw new Error("Invalid blog media preview response");
      }
      const previews = result.previews as Record<string, unknown>;
      for (const id of batch) {
        const url = previews[id];
        if (typeof url !== "string" || !url) throw new Error("Blog media preview is unavailable");
        resolved[id] = url;
      }
    }
    return resolved;
  }

  async getMediaPreviewsBatch(requests: BlogMediaPreviewRequest[]): Promise<Record<string, string>> {
    if (requests.length === 0) return {};
    const resolved: Record<string, string> = {};
    for (let offset = 0; offset < requests.length; offset += 50) {
      const batch = requests.slice(offset, offset + 50);
      const { data, error } = await supabase.functions.invoke("blog-verify-media", {
        body: { operation: "preview-batch", items: batch },
      });
      if (isUnsupportedPreviewBatch(error)) {
        console.warn("Deployed blog media function does not support batch previews; falling back to individual requests.");
        return this.getMediaPreviewsIndividually(requests);
      }
      const result = unwrap(data as { previews?: unknown } | null, error);
      if (typeof result.previews !== "object" || result.previews === null || Array.isArray(result.previews)) {
        throw new Error("Invalid blog media preview response");
      }
      const previews = result.previews as Record<string, unknown>;
      for (const { mediaIds } of batch) {
        for (const id of mediaIds) {
          const url = previews[id];
          if (typeof url === "string" && url) resolved[id] = url;
        }
      }
    }
    return resolved;
  }

  private async getMediaPreviewsIndividually(requests: BlogMediaPreviewRequest[]): Promise<Record<string, string>> {
    const resolved: Record<string, string> = {};
    let nextIndex = 0;
    const loadNext = async () => {
      while (nextIndex < requests.length) {
        const request = requests[nextIndex];
        nextIndex += 1;
        Object.assign(resolved, await this.getMediaPreviews(request.postId, request.mediaIds));
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(4, requests.length) }, () => loadNext()),
    );
    return resolved;
  }

  async uploadMedia(postId: string, file: File, onProgress: (progress: number) => void): Promise<BlogMedia> {
    if (file.size > 10 * 1024 * 1024) throw new Error("Image exceeds 10 MB");
    const mimeTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!mimeTypes.includes(file.type)) throw new Error("Unsupported image type");
    onProgress(10);
    const path = `${postId}/${crypto.randomUUID()}`;
    const { error: uploadError } = await supabase.storage
      .from("blog-drafts-private")
      .upload(path, file, { contentType: file.type, upsert: false });
    if (uploadError) throw uploadError;
    onProgress(80);
    const { data, error } = await supabase.functions.invoke("blog-verify-media", {
      body: { postId, path },
    });
    const media = unwrap(data as { id?: unknown; previewUrl?: unknown } | null, error);
    if (typeof media.id !== "string" || typeof media.previewUrl !== "string" || !media.previewUrl) {
      throw new Error("Invalid blog media verification response");
    }
    onProgress(100);
    return {
      id: media.id,
      alt: "",
      caption: "",
      previewUrl: media.previewUrl,
    };
  }
}

function normalizeActionResult(
  data: unknown,
  error: unknown,
  allowed: BlogActionResult["kind"][],
): BlogActionResult {
  const result = unwrap(data as BlogActionResult | null, error);
  if (!allowed.includes(result.kind)) throw new Error("Invalid blog action response");
  return result;
}

function normalizeDraft(value: any): BlogDraft {
  return {
    translationId: value.translationId,
    locale: value.locale,
    slug: value.slug ?? "",
    title: value.title ?? "",
    excerpt: value.excerpt ?? "",
    content: value.content ?? [],
    coverId: value.coverId ?? null,
    coverAlt: value.coverAlt ?? "",
    seo: value.seo,
    categories: value.categories ?? [],
    tags: value.tags ?? [],
    version: value.version,
    updatedAt: value.updatedAt,
    updatedBy: value.updatedBy ?? null,
  };
}
