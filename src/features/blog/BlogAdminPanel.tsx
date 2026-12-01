import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import type { BlogAdminRepository, BlogHistoryCursor, BlogHistoryEvent, BlogLocale, BlogPost } from "./blog-types";
import { BlogDraftEditor, type BlogDraftEditorHandle, type BlogDraftEditorLabels } from "./BlogDraftEditor";
import { BlogPostsList, type BlogPostsListLabels } from "./BlogPostsList";
import type { DraftSaveState } from "./draft-autosave";
import "./blog-editor.css";

export type BlogAdminPanelLabels = {
  sectionTitle: string;
  notConnected: string;
  list: BlogPostsListLabels;
  editor: BlogDraftEditorLabels;
  back: string;
  addTranslation: string;
  removeTranslation: string;
  confirmRemoveTranslation: string;
  translationPublished: string;
  revisionConflict: string;
  copyFrom: string;
  copyContent: string;
  confirmCopy: string;
  notCreated: string;
  waitForSave: string;
  failed: string;
  history: string;
  noHistory: string;
  loadMoreHistory: string;
  unknownActor: string;
  historySuccess: string;
  historyFailure: string;
  closeHistory: string;
  leaveTitle: string;
  leaveDescription: string;
  stay: string;
  saveAndLeave: string;
  unableToLeave: string;
};

export type BlogAdminPanelHandle = {
  flush: () => Promise<boolean>;
  canClose: () => boolean;
};

export type BlogAdminPanelProps = {
  repository: BlogAdminRepository;
  labels: BlogAdminPanelLabels;
  mediaPreviews: Record<string, string>;
  canDeletePermanently: boolean;
};

const languages: { locale: BlogLocale; label: string }[] = [
  { locale: "uk", label: "Українська" },
  { locale: "en", label: "English" },
  { locale: "it", label: "Italiano" },
];

export const BlogAdminPanel = forwardRef<BlogAdminPanelHandle, BlogAdminPanelProps>(function BlogAdminPanel(
  { repository, labels, mediaPreviews, canDeletePermanently },
  ref,
) {
  const [post, setPost] = useState<BlogPost | null>(null);
  const [locale, setLocale] = useState<BlogLocale>("uk");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<BlogHistoryEvent[] | null>(null);
  const [historyCursor, setHistoryCursor] = useState<BlogHistoryCursor | null>(null);
  const [saveStatus, setSaveStatus] = useState<DraftSaveState["status"]>("saved");
  const [copyLocale, setCopyLocale] = useState<BlogLocale | "">("");
  const busyRef = useRef(false);
  const editor = useRef<BlogDraftEditorHandle>(null);

  const run = async (operation: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : labels.failed);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const flush = async () => {
    if (!editor.current || await editor.current.flush()) return true;
    setError(labels.waitForSave);
    return false;
  };

  useImperativeHandle(ref, () => ({
    flush: () => busyRef.current ? Promise.resolve(false) : flush(),
    canClose: () => !busyRef.current && (!editor.current || editor.current.canClose()),
  }));

  const open = (next: BlogPost) => {
    setPost(next);
    setLocale(languages.find(({ locale: language }) => next.translations[language])?.locale ?? "uk");
    setHistory(null);
    setHistoryCursor(null);
    setSaveStatus("saved");
    setCopyLocale("");
    setError("");
  };

  if (!post) {
    return <BlogPostsList repository={repository} labels={labels.list} mediaPreviews={mediaPreviews} canDeletePermanently={canDeletePermanently} onEdit={open} />;
  }

  const translation = post.translations[locale];

  return (
    <section className="blog-admin-panel">
      <header className="blog-admin-panel__header">
        <button type="button" disabled={busy} onClick={() => void run(async () => {
          if (await flush()) setPost(null);
        })}>{labels.back}</button>
        <button type="button" disabled={busy} onClick={() => {
          if (history) {
            setHistory(null);
            setHistoryCursor(null);
          } else void run(async () => {
            const page = await repository.history(post.id, null);
            setHistory(page.events);
            setHistoryCursor(page.nextCursor);
          });
        }}>{history ? labels.closeHistory : labels.history}</button>
      </header>
      {error && <p className="blog-rich-text__error" role="alert">{error}</p>}
      {history && (
        <section>
          <h2>{labels.history}</h2>
          {history.length === 0 ? <p>{labels.noHistory}</p> : (
            <ol>{history.map((event) => (
              <li key={event.id}>
                <time dateTime={event.occurredAt}>{new Date(event.occurredAt).toLocaleString()}</time>
                {" · "}{event.actor ?? labels.unknownActor}{" · "}{event.action}{" · "}{event.result === "success" ? labels.historySuccess : labels.historyFailure}
              </li>
            ))}</ol>
          )}
          {historyCursor && <button type="button" disabled={busy} onClick={() => void run(async () => {
            const page = await repository.history(post.id, historyCursor);
            setHistory((current) => [...(current ?? []), ...page.events]);
            setHistoryCursor(page.nextCursor);
          })}>{labels.loadMoreHistory}</button>}
        </section>
      )}
      <nav className="blog-admin-panel__languages" aria-label={labels.list.language}>
        {languages.map((language) => (
          <button type="button" key={language.locale} disabled={busy} aria-current={language.locale === locale ? "true" : undefined} onClick={() => {
            if (language.locale === locale) return;
            void run(async () => {
              if (!await flush()) return;
              const latest = await repository.get(post.id);
              setPost(latest);
              setLocale(language.locale);
              setSaveStatus("saved");
              setCopyLocale("");
              setHistory(null);
              setHistoryCursor(null);
            });
          }}>{language.label}: {(() => {
            const item = post.translations[language.locale];
            if (!item) return labels.notCreated;
            if (!item.publication) return item.previouslyPublished ? labels.list.unpublished : labels.editor.draft;
            const pending = language.locale === locale && saveStatus !== "saved";
            return pending || item.draft.version !== item.publication.publishedDraftVersion
              ? labels.editor.publishedWithChanges : labels.editor.published;
          })()}</button>
        ))}
      </nav>
      {translation ? (
        <>
          <div className="blog-admin-panel__languages">
            <label>{labels.copyFrom}
              <select value={copyLocale} disabled={busy} onChange={(event) => {
                const value = event.target.value;
                if (value === "" || value === "uk" || value === "en" || value === "it") setCopyLocale(value);
              }}>
                <option value="">{labels.copyFrom}</option>
                {languages.filter((language) => language.locale !== locale && post.translations[language.locale]).map((language) => (
                  <option key={language.locale} value={language.locale}>{language.label}</option>
                ))}
              </select>
            </label>
            <button type="button" disabled={busy || !copyLocale || saveStatus === "conflict" || saveStatus === "error"} onClick={() => {
              if (!copyLocale || !window.confirm(labels.confirmCopy)) return;
              void run(async () => {
                if (!await flush()) return;
                const latest = await repository.get(post.id);
                const source = latest.translations[copyLocale]?.draft;
                if (!source) throw new Error(labels.failed);
                setPost(latest);
                if (!editor.current?.copyFrom(source)) setError(labels.waitForSave);
              });
            }}>{labels.copyContent}</button>
          </div>
          <button type="button" disabled={busy} onClick={() => {
            if (!window.confirm(labels.confirmRemoveTranslation)) return;
            void run(async () => {
              if (!await flush()) return;
              if (!editor.current) throw new Error(labels.failed);
              const result = await repository.removeTranslation(post.id, locale, editor.current.revision());
              if (result === "conflict") throw new Error(labels.revisionConflict);
              if (result === "published") throw new Error(labels.translationPublished);
              setPost((current) => {
                if (!current) return current;
                const translations = { ...current.translations };
                delete translations[locale];
                return { ...current, translations };
              });
            });
          }}>{labels.removeTranslation}</button>
          <BlogDraftEditor
            key={`${post.id}:${locale}`}
            ref={editor}
            postId={post.id}
            initialDraft={translation.draft}
            initialPublication={translation.publication}
            initialPublicationRevision={translation.publicationRevision}
            repository={repository}
            mediaPreviews={mediaPreviews}
            labels={labels.editor}
            disabled={busy}
            onSaveStateChange={(state) => {
              setSaveStatus(state.status);
              setPost((current) => {
                const currentTranslation = current?.translations[locale];
                if (!current || !currentTranslation) return current;
                return {
                  ...current,
                  translations: { ...current.translations, [locale]: { ...currentTranslation, draft: state.draft } },
                };
              });
            }}
            onPublicationChange={(publication, publicationRevision) => setPost((current) => {
              const currentTranslation = current?.translations[locale];
              if (!current || !currentTranslation) return current;
              return {
                ...current,
                translations: { ...current.translations, [locale]: {
                  ...currentTranslation,
                  publication,
                  publicationRevision,
                  previouslyPublished: currentTranslation.previouslyPublished || !!currentTranslation.publication || !!publication,
                } },
              };
            })}
          />
        </>
      ) : (
        <div>
          <p>{labels.notCreated}</p>
          <button type="button" disabled={busy} onClick={() => void run(async () => {
            const created = await repository.addTranslation(post.id, locale);
            setPost((current) => current && ({ ...current, translations: { ...current.translations, [locale]: created } }));
          })}>{labels.addTranslation}</button>
        </div>
      )}
    </section>
  );
});
