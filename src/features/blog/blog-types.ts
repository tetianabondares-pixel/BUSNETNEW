export type BlogLocale = "uk" | "en" | "it";

export type TextRun = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  href?: string;
};

export type BlogBlock = { id: string } & (
  | { type: "paragraph"; runs: TextRun[] }
  | { type: "heading"; level: 2 | 3; runs: TextRun[] }
  | { type: "quote"; runs: TextRun[] }
  | { type: "list"; ordered: boolean; items: TextRun[][] }
  | { type: "image"; mediaId: string; alt: string; caption: string }
  | { type: "separator" }
  | { type: "table"; schemaVersion: 2; headers: TextRun[][]; rows: TextRun[][][] }
  | { type: "callout"; schemaVersion: 2; variant: "info" | "warning" | "tip"; runs: TextRun[] }
  | { type: "faq"; schemaVersion: 2; items: { question: TextRun[]; answer: TextRun[] }[] }
  | { type: "steps" | "checklist"; schemaVersion: 2; items: TextRun[][] }
  | { type: "highlight"; schemaVersion: 2; runs: TextRun[] }
);

export type BlogSeo = {
  metaTitle: string;
  metaDescription: string;
  ogTitle: string;
  ogDescription: string;
  ogImageId: string | null;
};

export type BlogDraft = {
  translationId: string;
  locale: BlogLocale;
  slug: string;
  title: string;
  excerpt: string;
  content: BlogBlock[];
  coverId: string | null;
  coverAlt: string;
  seo: BlogSeo;
  categories: string[];
  tags: string[];
  version: number;
  updatedAt: string;
  updatedBy: string | null;
};

export type BlogPublication = {
  revision: number;
  locale: BlogLocale;
  slug: string;
  title: string;
  excerpt: string;
  publishedAt: string;
  updatedAt: string;
  publishedDraftVersion: number;
};

export type BlogTranslation = {
  draft: BlogDraft;
  publication: BlogPublication | null;
  publicationRevision: number | null;
  previouslyPublished: boolean;
};

export type BlogPost = {
  id: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  lastEditedBy: string | null;
  translations: Partial<Record<BlogLocale, BlogTranslation>>;
};

export type BlogTranslationSummary = {
  draft: Pick<BlogDraft, "translationId" | "version" | "title" | "slug" | "excerpt" | "coverId" | "coverAlt" | "categories" | "tags">;
  publication: BlogPublication | null;
  publicationRevision: number | null;
  previouslyPublished: boolean;
};

export type BlogPostSummary = Omit<BlogPost, "translations"> & {
  translations: Partial<Record<BlogLocale, BlogTranslationSummary>>;
};

export type BlogPostFilter = {
  search: string;
  locale: BlogLocale | "all";
  status: "all" | "published" | "draft" | "unpublished" | "deleted";
  sort: "newest" | "oldest" | "updated";
};

export type BlogPostCursor = {
  sortAt: string;
  id: string;
};

export type BlogPostPage = {
  posts: BlogPostSummary[];
  nextCursor: BlogPostCursor | null;
};

export type BlogMedia = {
  id: string;
  alt: string;
  caption: string;
  previewUrl: string;
};

export type SaveDraftResult =
  | { kind: "saved"; draft: BlogDraft }
  | { kind: "conflict"; current: BlogDraft };

export type PublishResult =
  | { kind: "published"; publication: BlogPublication }
  | { kind: "conflict" };

export type BlogHistoryEvent = {
  id: string;
  action: string;
  actor: string | null;
  occurredAt: string;
  result: "success" | "failure";
};

export type BlogHistoryCursor = {
  occurredAt: string;
  id: string;
};

export type BlogHistoryPage = {
  events: BlogHistoryEvent[];
  nextCursor: BlogHistoryCursor | null;
};

export type BlogShareChannel = "native" | "facebook" | "telegram" | "whatsapp" | "copy";

export type BlogShareAnalyticsRow = {
  locale: BlogLocale;
  channel: BlogShareChannel;
  shareClicks: number;
  copyLinks: number;
  visits: number;
};

export type BlogTranslationRevision = {
  translationId: string;
  draftVersion: number;
  publicationRevision: number | null;
};

export type BlogPostRevisions = Record<BlogLocale, BlogTranslationRevision | null>;
export type BlogMediaPreviewRequest = { postId: string; mediaIds: string[] };
export type BlogActionResult =
  | { kind: "ok" }
  | { kind: "conflict" }
  | { kind: "not_published" };

export interface BlogAdminRepository {
  list(filter: BlogPostFilter, before: BlogPostCursor | null): Promise<BlogPostPage>;
  get(postId: string): Promise<BlogPost>;
  create(locale?: BlogLocale): Promise<BlogPost>;
  duplicate(postId: string): Promise<BlogPost>;
  addTranslation(postId: string, locale: BlogLocale): Promise<BlogTranslation>;
  removeTranslation(postId: string, locale: BlogLocale, expected: BlogTranslationRevision): Promise<"removed" | "conflict" | "published">;
  saveDraft(postId: string, draft: BlogDraft, expectedVersion: number): Promise<SaveDraftResult>;
  publish(postId: string, locale: BlogLocale, expected: BlogTranslationRevision): Promise<PublishResult>;
  unpublish(postId: string, locale: BlogLocale, expected: BlogTranslationRevision): Promise<BlogActionResult>;
  unpublishAll(postId: string, expected: BlogPostRevisions): Promise<BlogActionResult>;
  moveToTrash(postId: string, expected: BlogPostRevisions): Promise<BlogActionResult>;
  restore(postId: string): Promise<BlogPost>;
  deletePermanently(postId: string): Promise<void>;
  history(postId: string, before: BlogHistoryCursor | null): Promise<BlogHistoryPage>;
  shareAnalytics(postId: string): Promise<BlogShareAnalyticsRow[]>;
  getMediaPreviews(postId: string, mediaIds: string[]): Promise<Record<string, string>>;
  getMediaPreviewsBatch(requests: BlogMediaPreviewRequest[]): Promise<Record<string, string>>;
  uploadMedia(postId: string, file: File, onProgress: (progress: number) => void): Promise<BlogMedia>;
}
