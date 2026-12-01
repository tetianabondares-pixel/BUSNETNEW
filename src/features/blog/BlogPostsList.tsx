import { useEffect, useRef, useState } from "react";
import type { BlogAdminRepository, BlogLocale, BlogPost, BlogPostCursor, BlogPostFilter, BlogPostSummary, BlogTranslationSummary } from "./blog-types";
import { postRevisions } from "./blog-revisions";
import "./blog-editor.css";

export type BlogPostsListLabels = {
  heading: string;
  create: string;
  search: string;
  status: string;
  all: string;
  published: string;
  publishedWithChanges: string;
  draft: string;
  unpublished: string;
  deleted: string;
  notCreated: string;
  language: string;
  sort: string;
  newest: string;
  oldest: string;
  updated: string;
  createdAt: string;
  updatedAt: string;
  lastEditedBy: string;
  unknownEditor: string;
  untitled: string;
  edit: string;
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

export function BlogPostsList({ repository, labels, mediaPreviews, canDeletePermanently, onEdit }: Props) {
  const [filter, setFilter] = useState<BlogPostFilter>({
    search: "", locale: "all", status: "all", sort: "updated",
  });
  const [search, setSearch] = useState("");
  const [posts, setPosts] = useState<BlogPostSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<BlogPostCursor | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const activeRequest = useRef(0);
  const busyRef = useRef(false);
  const loadingMoreRef = useRef(false);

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

  return (
    <section className="blog-posts">
      <header className="blog-posts__header">
        <h1>{labels.heading}</h1>
        <button type="button" disabled={busy} onClick={() => void action(() => repository.create())}>{labels.create}</button>
      </header>
      <div className="blog-posts__filters">
        <label>{labels.search}<input value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label>{labels.status}<select value={filter.status} onChange={(event) => {
          const value = event.target.value;
          if (value === "all" || value === "published" || value === "draft" || value === "unpublished" || value === "deleted") {
            setFilter((previous) => ({ ...previous, status: value }));
          }
        }}>
          <option value="all">{labels.all}</option><option value="published">{labels.published}</option>
          <option value="draft">{labels.draft}</option><option value="unpublished">{labels.unpublished}</option>
          <option value="deleted">{labels.deleted}</option>
        </select></label>
        <label>{labels.language}<select value={filter.locale} onChange={(event) => {
          const value = event.target.value;
          if (value === "all" || value === "uk" || value === "en" || value === "it") setFilter((previous) => ({ ...previous, locale: value }));
        }}>
          <option value="all">{labels.all}</option><option value="uk">UA</option><option value="en">EN</option><option value="it">IT</option>
        </select></label>
        <label>{labels.sort}<select value={filter.sort} onChange={(event) => {
          const value = event.target.value;
          if (value === "newest" || value === "oldest" || value === "updated") setFilter((previous) => ({ ...previous, sort: value }));
        }}>
          <option value="newest">{labels.newest}</option><option value="oldest">{labels.oldest}</option><option value="updated">{labels.updated}</option>
        </select></label>
      </div>
      {error && <div role="alert"><p>{error}</p><button type="button" onClick={() => setRevision((value) => value + 1)}>{labels.retry}</button></div>}
      {loading ? <p role="status">{labels.loading}</p> : !error && posts.length === 0 ? <p>{labels.empty}</p> : null}
      {!loading && !error && (
        <div className="blog-posts__cards">
          {posts.map((post) => {
            const preferred = filter.locale === "all" ? locales : [filter.locale, ...locales.filter((locale) => locale !== filter.locale)];
            const selected = preferred.map((locale) => post.translations[locale]).find(Boolean);
            const cover = selected?.draft.coverId ? mediaPreviews[selected.draft.coverId] : undefined;
            const published = locales.filter((locale) => !!post.translations[locale]?.publication);
            return (
              <article className="blog-posts__card" key={post.id}>
                {cover && <img src={cover} alt={selected?.draft.coverAlt || ""} />}
                <h2>{selected?.draft.title || labels.untitled}</h2>
                <p>{labels.createdAt}: <time dateTime={post.createdAt}>{new Date(post.createdAt).toLocaleString()}</time></p>
                <p>{labels.updatedAt}: <time dateTime={post.updatedAt}>{new Date(post.updatedAt).toLocaleString()}</time></p>
                <p>{labels.lastEditedBy}: {post.lastEditedBy ?? labels.unknownEditor}</p>
                <ul>{locales.map((locale) => <li key={locale}>{locale === "uk" ? "UA" : locale.toUpperCase()}: {translationStatus(post.translations[locale], labels)}</li>)}</ul>
                {post.deletedAt ? (
                  <div className="blog-posts__actions">
                    <button type="button" disabled={busy} onClick={() => void action(() => repository.restore(post.id))}>{labels.restore}</button>
                    <button type="button" disabled={busy || !canDeletePermanently} onClick={() => {
                      if (window.confirm(labels.confirmDelete)) void action(() => repository.deletePermanently(post.id));
                    }}>{labels.deletePermanently}</button>
                  </div>
                ) : (
                  <div className="blog-posts__actions">
                    <button type="button" disabled={busy} onClick={() => void action(() => repository.get(post.id))}>{labels.edit}</button>
                    <span>{labels.previewUnavailable}</span>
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
                      <button type="button" disabled={busy} onClick={() => {
                        if (window.confirm(labels.confirmTrash)) void action(async () => {
                          const result = await repository.moveToTrash(post.id, postRevisions(post.translations));
                          if (result.kind === "conflict") throw new Error(labels.revisionConflict);
                        });
                      }}>{labels.moveToTrash}</button>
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
