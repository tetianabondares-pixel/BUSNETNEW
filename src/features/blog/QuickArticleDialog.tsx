import { useEffect, useRef, useState, type FormEvent } from "react";
import type { BlogAdminRepository, BlogLocale, BlogMedia, BlogPost } from "./blog-types";
import { BlogDropdown } from "./BlogDropdown";
import { QUICK_ARTICLE_PROMPT, parseQuickArticleJson } from "./quick-article.mjs";
import type { QuickArticleDraftFields } from "./quick-article.mjs";
import type { BlogPostsListLabels } from "./BlogPostsList";
import "./blog-editor.css";

type Props = {
  repository: BlogAdminRepository;
  labels: BlogPostsListLabels;
  initialView: "compose" | "prompt";
  onClose: () => void;
  onCreated: (post: BlogPost) => void;
};

const locales: { value: BlogLocale; label: string }[] = [
  { value: "uk", label: "Українська" },
  { value: "en", label: "English" },
  { value: "it", label: "Italiano" },
];

export function QuickArticleDialog({ repository, labels, initialView, onClose, onCreated }: Props) {
  const [showPrompt, setShowPrompt] = useState(initialView === "prompt");
  const [locale, setLocale] = useState<BlogLocale>("uk");
  const [json, setJson] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [coverAlt, setCoverAlt] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [fileError, setFileError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [createdPost, setCreatedPost] = useState<BlogPost | null>(null);
  const [uploadedMedia, setUploadedMedia] = useState<BlogMedia | null>(null);
  const [conflictPost, setConflictPost] = useState<BlogPost | null>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        if (showPrompt) setShowPrompt(false);
        else onClose();
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [busy, onClose, showPrompt]);

  const chooseFile = (selected: File | undefined) => {
    if (!selected) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(selected.type)) {
      setFileError(labels.quickImageTypeError);
      return;
    }
    if (selected.size > 10 * 1024 * 1024) {
      setFileError(labels.quickImageSizeError);
      return;
    }
    setFileError("");
    setFile(selected);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (fileError) {
      setError(fileError);
      return;
    }
    let fields: QuickArticleDraftFields;
    try {
      fields = parseQuickArticleJson(json);
    } catch (reason) {
      setError(reason instanceof Error ? `${labels.quickJsonError}: ${reason.message}` : labels.quickJsonError);
      return;
    }
    if (file && !coverAlt.trim()) {
      setError(labels.quickCoverAltRequired);
      return;
    }
    if (createdPost && createdPost.translations[locale] === undefined) {
      setError(labels.quickPartialError);
      return;
    }

    setBusy(true);
    setProgress(0);
    try {
      const post = createdPost ?? await repository.create(locale);
      if (!createdPost) setCreatedPost(post);
      const translation = post.translations[locale];
      if (!translation) throw new Error(labels.quickPartialError);

      let media = uploadedMedia;
      if (file && !media) {
        media = await repository.uploadMedia(post.id, file, setProgress);
        setUploadedMedia(media);
      }

      const coverId = media?.id ?? null;
      const draft = {
        ...translation.draft,
        ...fields,
        coverId,
        coverAlt: coverId ? coverAlt.trim() : "",
        seo: { ...fields.seo, ogImageId: coverId },
      };
      const saved = await repository.saveDraft(post.id, draft, translation.draft.version);
      if (saved.kind === "conflict") {
        const latest = await repository.get(post.id);
        setConflictPost(latest);
        throw new Error(labels.quickConflictError);
      }

      onCreated(await repository.get(post.id));
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : labels.quickCreateError);
    } finally {
      setBusy(false);
    }
  };

  const copyPrompt = async () => {
    setCopyStatus("");
    try {
      await navigator.clipboard.writeText(QUICK_ARTICLE_PROMPT);
      setCopyStatus(labels.quickPromptCopied);
    } catch {
      promptRef.current?.focus();
      promptRef.current?.select();
      setCopyStatus(labels.quickPromptCopyFallback);
    }
  };

  return (
    <div
      className="blog-quick-dialog"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section className="blog-quick-dialog__content" role="dialog" aria-modal="true" aria-labelledby="blog-quick-dialog-title">
        <header className="blog-quick-dialog__header">
          <h2 id="blog-quick-dialog-title">{showPrompt ? labels.quickPromptTitle : labels.quickCreateTitle}</h2>
          <button type="button" disabled={busy} onClick={onClose} aria-label={labels.quickClose}>×</button>
        </header>
        {showPrompt ? (
          <div className="blog-quick-dialog__body">
            <p>{labels.quickPromptDescription}</p>
            <textarea
              ref={promptRef}
              className="blog-quick-dialog__prompt"
              readOnly
              value={QUICK_ARTICLE_PROMPT}
              onFocus={(event) => event.currentTarget.select()}
              aria-label={labels.quickPromptTitle}
            />
            <p role="status">{copyStatus}</p>
            <div className="blog-quick-dialog__actions">
              <button className="blog-quick-dialog__primary" type="button" onClick={() => void copyPrompt()}>{labels.quickCopyPrompt}</button>
              <button type="button" onClick={() => setShowPrompt(false)}>{labels.quickBack}</button>
            </div>
          </div>
        ) : (
          <form className="blog-quick-dialog__body" onSubmit={(event) => void submit(event)}>
            <p>{labels.quickCreateDescription}</p>
            <label>
              <span>{labels.language}</span>
              <BlogDropdown
                label={labels.language}
                value={locale}
                disabled={busy || !!createdPost}
                options={locales}
                onChange={(value) => {
                  if (value === "uk" || value === "en" || value === "it") setLocale(value);
                }}
              />
            </label>
            <label>
              {labels.quickJsonLabel}
              <textarea
                required
                value={json}
                disabled={busy}
                onChange={(event) => setJson(event.target.value)}
                rows={12}
                placeholder={'{\n  "title": "...",\n  "excerpt": "...",\n  "slug": "...",\n  "content": []\n}'}
              />
            </label>
            <label className="blog-quick-dialog__file-field">
              <span>{labels.quickCoverLabel}</span>
              <span className="blog-quick-dialog__file-picker">
              <input
                ref={fileInput}
                type="file"
                aria-label={labels.quickCoverLabel}
                accept="image/jpeg,image/png,image/webp"
                disabled={busy || !!uploadedMedia}
                onChange={(event) => {
                  chooseFile(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
                <span className="blog-quick-dialog__file-button">{labels.quickChooseFile}</span>
                <span className="blog-quick-dialog__file-name">{file?.name || labels.quickNoFile}</span>
              </span>
            </label>
            {previewUrl && <img className="blog-quick-dialog__cover-preview" src={previewUrl} alt={coverAlt} />}
            {file && (
              <label>
                {labels.quickCoverAltLabel}
                <input value={coverAlt} disabled={busy} maxLength={500} onChange={(event) => setCoverAlt(event.target.value)} />
              </label>
            )}
            {busy && <p role="status">{labels.quickCreating} <progress max={100} value={progress} /> {progress}%</p>}
            {fileError && <p role="alert" className="blog-rich-text__error">{fileError}</p>}
            {error && <p role="alert" className="blog-rich-text__error">{error}</p>}
            {(conflictPost || createdPost) && (
              <button className="blog-quick-dialog__open-draft" type="button" disabled={busy} onClick={() => void (async () => {
                try {
                  if (conflictPost) onCreated(conflictPost);
                  else if (createdPost) onCreated(await repository.get(createdPost.id));
                } catch (reason) {
                  setError(reason instanceof Error && reason.message ? reason.message : labels.quickCreateError);
                }
              })()}>
                {labels.quickOpenDraft}
              </button>
            )}
            <div className="blog-quick-dialog__actions">
              <button type="button" disabled={busy} onClick={() => setShowPrompt(true)}>{labels.quickShowPrompt}</button>
              <button type="button" disabled={busy} onClick={onClose}>{labels.quickCancel}</button>
              <button type="submit" disabled={busy || !!conflictPost}>{labels.quickCreateButton}</button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
