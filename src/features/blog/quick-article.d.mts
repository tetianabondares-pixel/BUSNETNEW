import type { BlogBlock, BlogSeo } from "./blog-types";

export type QuickArticleDraftFields = {
  title: string;
  excerpt: string;
  slug: string;
  content: BlogBlock[];
  categories: string[];
  tags: string[];
  seo: BlogSeo;
};

export function parseQuickArticleJson(raw: string): QuickArticleDraftFields;
export const QUICK_ARTICLE_PROMPT: string;
