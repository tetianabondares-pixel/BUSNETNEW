import type { BlogLocale, BlogPostRevisions, BlogTranslationRevision, BlogTranslationSummary } from "./blog-types";

export function translationRevision(translation: BlogTranslationSummary): BlogTranslationRevision {
  return {
    translationId: translation.draft.translationId,
    draftVersion: translation.draft.version,
    publicationRevision: translation.publicationRevision,
  };
}

export function postRevisions(translations: Partial<Record<BlogLocale, BlogTranslationSummary>>): BlogPostRevisions {
  return {
    uk: translations.uk ? translationRevision(translations.uk) : null,
    en: translations.en ? translationRevision(translations.en) : null,
    it: translations.it ? translationRevision(translations.it) : null,
  };
}
