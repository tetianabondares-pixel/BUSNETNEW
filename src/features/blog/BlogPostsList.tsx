import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useDeleteExperience } from "@/components/GlobalDeleteExperience";
import { BlogDropdown } from "./BlogDropdown";
import { QuickArticleDialog } from "./QuickArticleDialog";
import type { BlogAdminRepository, BlogLocale, BlogPost, BlogPostCursor, BlogPostFilter, BlogPostSummary, BlogTranslationSummary } from "./blog-types";
import { postRevisions } from "./blog-revisions";
import "./blog-editor.css";

export type BlogPostsListLabels = {
  heading: string;
  articleType: string;
  create: string;
  quickCreate: string;
  quickPromptButton: string;
  quickCreateTitle: string;
  quickCreateDescription: string;
  quickPromptTitle: string;
  quickPromptDescription: string;
  quickCopyPrompt: string;
  quickPromptCopied: string;
  quickPromptCopyFallback: string;
  quickBack: string;
  quickClose: string;
  quickCancel: string;
  quickCreateButton: string;
  quickCreating: string;
  quickJsonLabel: string;
  quickJsonError: string;
  quickCoverLabel: string;
  quickChooseFile: string;
  quickNoFile: string;
  quickCoverAltLabel: string;
  quickCoverAltRequired: string;
  quickImageTypeError: string;
  quickImageSizeError: string;
  quickCreateError: string;
  quickConflictError: string;
  quickPartialError: string;
  quickOpenDraft: string;
  quickShowPrompt: string;
  search: string;
  status: string;
  all: string;
  published: string;
  publishedWithChanges: string;
  categories: string;
  tags: string;
  draft: string;
  unpublished: string;
  deleted: string;
  notCreated: string;
  language: string;
  sort: string;
  newest: string;
  oldest: string;
  updated: string;
  untitled: string;
  edit: string;
  delete: string;
  previewUnavailable: string;
  more: string;
  duplicate: string;
  publicPage: string;
  unpublishAll: string;
  moveToTrash: string;
  restore: string;
  deletePermanently: string;
  confirmUnpublishAll: string;
  confirmTrash: string;
  confirmDelete: string;
  revisionConflict: string;
  loading: string;
  empty: string;
  retry: string;
  loadMore: string;
  failed: string;
};

type Props = {
  repository: BlogAdminRepository;
  labels: BlogPostsListLabels;
  mediaPreviews: Record<string, string>;
  canDeletePermanently: boolean;
  onEdit: (post: BlogPost) => void;
};

const locales: BlogLocale[] = ["uk", "en", "it"];

function translationStatus(translation: BlogTranslationSummary | undefined, labels: BlogPostsListLabels) {
  if (!translation) return labels.notCreated;
  if (translation.publication) {
    return translation.draft.version === translation.publication.publishedDraftVersion
      ? labels.published
      : labels.publishedWithChanges;
  }
  return translation.previouslyPublished ? labels.unpublished : labels.draft;
}

function preferredTranslation(post: BlogPostSummary, locale: BlogLocale | "all") {
  const preferred = locale === "all" ? locales : [locale, ...locales.filter((item) => item !== locale)];
  return preferred.map((item) => post.translations[item]).find(Boolean);
}

function summarizeTerms(terms: string[]) {
  const visible = terms.slice(0, 2).join(", ");
  return terms.length > 2 ? `${visible} +${terms.length - 2}` : visible;
}

export function BlogPostsList({ repository, labels, mediaPreviews, canDeletePermanently, onEdit }: Props) {
  const { requestDelete } = useDeleteExperience();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState<BlogPostFilter>({
    search: "", locale: "all", status: searchParams.get("status") === "draft" ? "draft" : "all", sort: "updated",
  });
  const [search, setSearch] = useState("");
  const [posts, setPosts] = useState<BlogPostSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<BlogPostCursor | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [coverPreviews, setCoverPreviews] = useState<Record<string, string>>({});
  const [failedCoverPreviews, setFailedCoverPreviews] = useState<Record<string, boolean>>({});
  const [quickCreateOpen, setQuickCreateOpen] = useState(searchParams.get("create") === "1");
  const [quickDialogMode, setQuickDialogMode] = useState<"compose" | "prompt">("compose");
  const [revision, setRevision] = useState(0);
  const activeRequest = useRef(0);
  const busyRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const coverPreviewRequests = useRef(new Set<string>());

  useEffect(() => {
    const createRequested = searchParams.get("create") === "1";
    const requestedStatus = searchParams.get("status");
    if (createRequested) {
      setQuickDialogMode("compose");
      setQuickCreateOpen(true);
    }
    if (requestedStatus === "draft" || requestedStatus === "all") {
      setFilter((previous) => previous.status === requestedStatus ? previous : { ...previous, status: requestedStatus });
    }
    if (createRequested || requestedStatus === "draft" || requestedStatus === "all") {
      const nextSearchParams = new URLSearchParams(searchParams);
      nextSearchParams.delete("create");
      nextSearchParams.delete("status");
      setSearchParams(nextSearchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const timer = setTimeout(() => setFilter((previous) =>
      previous.search === search ? previous : { ...previous, search }), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const request = ++activeRequest.current;
    setLoading(true);
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setNextCursor(null);
    setError("");
    void repository.list(filter, null).then((result) => {
      if (request === activeRequest.current) {
        setPosts(result.posts);
        setNextCursor(result.nextCursor);
      }
    }).catch((reason: unknown) => {
      if (request === activeRequest.current) {
        setError(reason instanceof Error && reason.message ? reason.message : labels.failed);
      }
    }).finally(() => {
      if (request === activeRequest.current) setLoading(false);
    });
    return () => { activeRequest.current += 1; };
  }, [repository, filter, revision, labels.failed]);

  useEffect(() => {
    const pending = posts.flatMap((post) => {
      const coverId = preferredTranslation(post, filter.locale)?.draft.coverId;
      const requestKey = coverId ? `${post.id}:${coverId}` : "";
      return coverId && !mediaPreviews[coverId] && !coverPreviews[coverId] &&
        !failedCoverPreviews[coverId] && !coverPreviewRequests.current.has(requestKey)
        ? [{ postId: post.id, mediaId: coverId, requestKey }]
        : [];
    });
    if (pending.length === 0) return;

    pending.forEach(({ requestKey }) => coverPreviewRequests.current.add(requestKey));
    const loadPreviews = async () => {
      try {
        const previews = await repository.getMediaPreviewsBatch(
          pending.map(({ postId, mediaId }) => ({ postId, mediaIds: [mediaId] })),
        );
        const failedIds = pending
          .filter(({ mediaId }) => !previews[mediaId])
          .map(({ mediaId }) => mediaId);
        setCoverPreviews((previous) => ({ ...previous, ...previews }));
        if (failedIds.length > 0) {
          setFailedCoverPreviews((previous) => ({
            ...previous,
            ...Object.fromEntries(failedIds.map((id) => [id, true])),
          }));
        }
      } catch (reason) {
        console.error("Could not load blog cover previews", reason);
        setFailedCoverPreviews((previous) => ({
          ...previous,
          ...Object.fromEntries(pending.map(({ mediaId }) => [mediaId, true])),
        }));
      } finally {
        pending.forEach(({ requestKey }) => coverPreviewRequests.current.delete(requestKey));
      }
    };
    void loadPreviews();
  }, [posts, filter.locale, repository, mediaPreviews, coverPreviews, failedCoverPreviews]);

  const loadMore = async () => {
    if (!nextCursor || loading || loadingMoreRef.current || busyRef.current) return;
    const request = activeRequest.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setError("");
    try {
      const result = await repository.list(filter, nextCursor);
      if (request === activeRequest.current) {
        setPosts((current) => {
          const byId = new Map(current.map((post) => [post.id, post]));
          for (const post of result.posts) byId.set(post.id, post);
          return [...byId.values()];
        });
        setNextCursor(result.nextCursor);
      }
    } catch (reason) {
      if (request === activeRequest.current) {
        setError(reason instanceof Error && reason.message ? reason.message : labels.failed);
      }
    } finally {
      if (request === activeRequest.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  };

  const action = async (operation: () => Promise<BlogPost | void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    let result: BlogPost | void;
    try {
      result = await operation();
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : labels.failed);
      return;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    if (result) onEdit(result);
    else setRevision((value) => value + 1);
  };

  const moveToTrash = (post: BlogPostSummary, title: string) => {
    requestDelete({
      objectName: title,
      objectType: labels.articleType,
      consequence: labels.confirmTrash,
      execute: async () => {
        const latestPost = await repository.get(post.id);
        const result = await repository.moveToTrash(post.id, postRevisions(latestPost.translations));
        if (result.kind === "conflict") throw new Error(labels.revisionConflict);
        setRevision((value) => value + 1);
      },
    });
  };

  const deletePermanently = (post: BlogPostSummary, title: string) => {
    requestDelete({
      objectName: title,
      objectType: labels.articleType,
      consequence: labels.confirmDelete,
      execute: async () => {
        await repository.deletePermanently(post.id);
        setRevision((value) => value + 1);
      },
    });
  };

  return (
    <section className="blog-posts">
      <header className="blog-posts__header">
        {labels.heading && <h1>{labels.heading}</h1>}
        <div className="blog-posts__create-actions">
          <button className="blog-posts__create" type="button" disabled={busy} onClick={() => {
            setQuickDialogMode("compose");
            setQuickCreateOpen(true);
          }}>
            <Plus aria-hidden="true" size={18} />{labels.quickCreate}
          </button>
          <button className="blog-posts__prompt" type="button" disabled={busy} onClick={() => {
            setQuickDialogMode("prompt");
            setQuickCreateOpen(true);
          }}>{labels.quickPromptButton}</button>
          <button className="blog-posts__create-basic" type="button" disabled={busy} onClick={() => void action(() => repository.create())}>
            {labels.create}
          </button>
        </div>
      </header>
      {quickCreateOpen && (
        <QuickArticleDialog
          key={quickDialogMode}
          initialView={quickDialogMode}
          repository={repository}
          labels={labels}
          onClose={() => {
            setQuickCreateOpen(false);
            setRevision((value) => value + 1);
          }}
          onCreated={(post) => {
            setQuickCreateOpen(false);
            onEdit(post);
          }}
        />
      )}
      <div className="blog-posts__filters">
        <label>{labels.search}<input value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label>
          <span>{labels.status}</span>
          <BlogDropdown label={labels.status} value={filter.status} options={[
            { value: "all", label: labels.all },
            { value: "published", label: labels.published },
            { value: "draft", label: labels.draft },
            { value: "unpublished", label: labels.unpublished },
            { value: "deleted", label: labels.deleted },
          ]} onChange={(value) => {
            if (value === "all" || value === "published" || value === "draft" || value === "unpublished" || value === "deleted") {
              setFilter((previous) => ({ ...previous, status: value }));
            }
          }} />
        </label>
        <label>
          <span>{labels.language}</span>
          <BlogDropdown label={labels.language} value={filter.locale} options={[
            { value: "all", label: labels.all },
            { value: "uk", label: "UA" },
            { value: "en", label: "EN" },
            { value: "it", label: "IT" },
          ]} onChange={(value) => {
            if (value === "all" || value === "uk" || value === "en" || value === "it") {
              setFilter((previous) => ({ ...previous, locale: value }));
            }
          }} />
        </label>
        <label>
          <span>{labels.sort}</span>
          <BlogDropdown label={labels.sort} value={filter.sort} options={[
            { value: "newest", label: labels.newest },
            { value: "oldest", label: labels.oldest },
            { value: "updated", label: labels.updated },
          ]} onChange={(value) => {
            if (value === "newest" || value === "oldest" || value === "updated") {
              setFilter((previous) => ({ ...previous, sort: value }));
            }
          }} />
        </label>
      </div>
      {error && <div role="alert"><p>{error}</p><button type="button" onClick={() => setRevision((value) => value + 1)}>{labels.retry}</button></div>}
      {loading ? <p role="status">{labels.loading}</p> : !error && posts.length === 0 ? <p>{labels.empty}</p> : null}
      {!loading && !error && (
        <div className="blog-posts__cards">
          {posts.map((post) => {
            const selected = preferredTranslation(post, filter.locale);
            const coverId = selected?.draft.coverId;
            const cover = coverId ? (mediaPreviews[coverId] || coverPreviews[coverId]) : undefined;
            const published = locales.filter((locale) => !!post.translations[locale]?.publication);
            const excerpt = selected?.draft.excerpt || selected?.publication?.excerpt;
            const categories = selected?.draft.categories ?? [];
            const tags = selected?.draft.tags ?? [];
            const publication = selected?.publication;
            return (
              <article className="blog-posts__card" key={post.id}>
                <div className={`blog-posts__card-heading${coverId ? " blog-posts__card-heading--with-cover" : ""}`}>
                  {cover ? (
                    <img className="blog-posts__cover-thumbnail" src={cover} alt={selected?.draft.coverAlt || ""} loading="lazy" />
                  ) : coverId ? (
                    failedCoverPreviews[coverId] ? (
                      <button
                        type="button"
                        className="blog-posts__cover-placeholder blog-posts__cover-retry"
                        aria-label={`${labels.retry}: ${selected?.draft.title || labels.untitled}`}
                        onClick={() => setFailedCoverPreviews((previous) => {
                          const next = { ...previous };
                          delete next[coverId];
                          return next;
                        })}
                      >
                        {labels.previewUnavailable} · {labels.retry}
                      </button>
                    ) : (
                      <span className="blog-posts__cover-placeholder" role="status">{labels.loading}</span>
                    )
                  ) : null}
                  <h2>{selected?.draft.title || labels.untitled}</h2>
                </div>
                {excerpt && <p className="blog-posts__excerpt">{excerpt}</p>}
                {(categories.length > 0 || tags.length > 0) && (
                  <div className="blog-posts__taxonomy">
                    {categories.length > 0 && (
                      <span title={categories.join(", ")}><strong>{labels.categories}:</strong> {summarizeTerms(categories)}</span>
                    )}
                    {tags.length > 0 && (
                      <span title={tags.join(", ")}><strong>{labels.tags}:</strong> {summarizeTerms(tags)}</span>
                    )}
                  </div>
                )}
                {publication && (
                  <p className="blog-posts__published">
                    {labels.published}: <time dateTime={publication.publishedAt}>{new Date(publication.publishedAt).toLocaleDateString(
                      publication.locale === "uk" ? "uk-UA" : publication.locale === "it" ? "it-IT" : "en-GB",
                    )}</time>
                  </p>
                )}
                <ul className="blog-posts__locales">{locales.map((locale) => (
                  <li key={locale}>
                    <span>{locale === "uk" ? "UA" : locale.toUpperCase()}</span>
                    <span>{translationStatus(post.translations[locale], labels)}</span>
                  </li>
                ))}</ul>
                {post.deletedAt ? (
                  <div className="blog-posts__actions">
                    <button className="blog-posts__restore" type="button" disabled={busy} onClick={() => void action(() => repository.restore(post.id))}>
                      <RotateCcw aria-hidden="true" size={16} />{labels.restore}
                    </button>
                    <button className="blog-posts__delete-button" type="button" disabled={busy || !canDeletePermanently} onClick={() => {
                      if (canDeletePermanently) deletePermanently(post, selected?.draft.title || labels.untitled);
                    }}>
                      <Trash2 aria-hidden="true" size={16} />{labels.deletePermanently}
                    </button>
                  </div>
                ) : (
                  <div className="blog-posts__actions">
                    <button className="blog-posts__edit" type="button" disabled={busy} onClick={() => void action(() => repository.get(post.id))}>
                      <Pencil aria-hidden="true" size={16} />{labels.edit}
                    </button>
                    <button className="blog-posts__delete-button" type="button" disabled={busy} title={labels.moveToTrash} onClick={() => {
                      moveToTrash(post, selected?.draft.title || labels.untitled);
                    }}>
                      <Trash2 aria-hidden="true" size={16} />{labels.delete}
                    </button>
                    <details>
                      <summary>{labels.more}</summary>
                      <button type="button" disabled={busy} onClick={() => void action(() => repository.duplicate(post.id))}>{labels.duplicate}</button>
                      {published.map((locale) => {
                        const publication = post.translations[locale]?.publication;
                        if (!publication) return null;
                        return <a key={locale} href={`/blog/${locale}/${encodeURIComponent(publication.slug)}`} target="_blank" rel="noopener noreferrer">{labels.publicPage} ({locale.toUpperCase()})</a>;
                      })}
                      <button type="button" disabled={busy || published.length === 0} onClick={() => {
                        if (window.confirm(labels.confirmUnpublishAll)) void action(async () => {
                          const result = await repository.unpublishAll(post.id, postRevisions(post.translations));
                          if (result.kind === "conflict") throw new Error(labels.revisionConflict);
                        });
                      }}>{labels.unpublishAll}</button>
                    </details>
                  </div>
                )}
                {!loading && !error && nextCursor && (
                  <button type="button" disabled={loadingMore || busy} onClick={() => void loadMore()}>
                    {loadingMore ? labels.loading : labels.loadMore}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
