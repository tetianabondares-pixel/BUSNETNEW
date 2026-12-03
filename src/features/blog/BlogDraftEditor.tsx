import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ChangeEvent } from "react";
import type { BlogAdminRepository, BlogDraft, BlogPublication, BlogTranslationRevision } from "./blog-types";
import { BlogBlocksEditor, type BlogBlocksLabels } from "./BlogBlocksEditor";
import { DraftAutosave, type DraftSaveState } from "./draft-autosave";
import { hasUnsupportedContentBlocks, validateContentIssues } from "./content-blocks.mjs";
import "./blog-editor.css";

export type BlogDraftEditorHandle = {
  flush: () => Promise<boolean>;
  canClose: () => boolean;
  revision: () => BlogTranslationRevision;
  copyFrom: (source: BlogDraft) => boolean;
};

export type BlogDraftEditorLabels = {
  title: string;
  excerpt: string;
  slug: string;
  save: string;
  saveComplete: string;
  retry: string;
  saving: string;
  publishing: string;
  publishComplete: string;
  saved: string;
  unsaved: string;
  lastSaved: string;
  conflict: string;
  keepLocal: string;
  useServer: string;
  confirmKeepLocal: string;
  confirmUseServer: string;
  publish: string;
  publishChanges: string;
  unpublish: string;
  published: string;
  publishedWithChanges: string;
  draft: string;
  confirmPublish: string;
  confirmUnpublish: string;
  publishConflict: string;
  unpublishConflict: string;
  notPublished: string;
  reloadAfterConflict: string;
  confirmReload: string;
  operationFailed: string;
  editorChanged: string;
  unsupportedContent: string;
  contentBlock: string;
  contentTextRequired: string;
  contentItemsRequired: string;
  contentFieldInvalid: string;
  invalidDraft: string;
  seo: string;
  autoSeo: string;
  seoTitle: string;
  seoDescription: string;
  ogTitle: string;
  ogDescription: string;
  cover: string;
  uploadCover: string;
  replaceCover: string;
  removeCover: string;
  coverAlt: string;
  uploading: string;
  previewUnavailable: string;
  useCoverAsOg: string;
  uploadCoverFirst: string;
  uploadOgImage: string;
  replaceOgImage: string;
  removeOgImage: string;
  googlePreview: string;
  socialPreview: string;
  categories: string;
  tags: string;
  commaSeparated: string;
  blocks: BlogBlocksLabels;
};

type Props = {
  postId: string;
  initialDraft: BlogDraft;
  initialPublication: BlogPublication | null;
  initialPublicationRevision: number | null;
  repository: BlogAdminRepository;
  mediaPreviews: Record<string, string>;
  labels: BlogDraftEditorLabels;
  onPublicationChange: (publication: BlogPublication | null, revision: number | null) => void;
  onPublished: () => void;
  onSaveStateChange: (state: DraftSaveState) => void;
  disabled?: boolean;
};

const seoFields = [
  { field: "metaTitle", label: "seoTitle" },
  { field: "metaDescription", label: "seoDescription" },
  { field: "ogTitle", label: "ogTitle" },
  { field: "ogDescription", label: "ogDescription" },
] as const;

export const BlogDraftEditor = forwardRef<BlogDraftEditorHandle, Props>(function BlogDraftEditor(
  { postId, initialDraft, initialPublication, initialPublicationRevision, repository, mediaPreviews, labels, onPublicationChange, onPublished, onSaveStateChange, disabled: externalDisabled = false },
  ref,
) {
  const [state, setState] = useState<DraftSaveState>({
    draft: structuredClone(initialDraft), status: "saved", lastSavedAt: initialDraft.updatedAt, conflict: null, error: null,
  });
  const [publication, setPublication] = useState(initialPublication);
  const [publicationRevision, setPublicationRevision] = useState(initialPublicationRevision);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [operationError, setOperationError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [publishConflict, setPublishConflict] = useState(false);
  const [uploadedPreviews, setUploadedPreviews] = useState<Record<string, string>>({});
  const [uploadProgress, setUploadProgress] = useState(0);
  const [mediaUploading, setMediaUploading] = useState<"cover" | "og" | null>(null);
  const [categoriesText, setCategoriesText] = useState(initialDraft.categories.join(", "));
  const [tagsText, setTagsText] = useState(initialDraft.tags.join(", "));
  const mediaPreviewRequests = useRef(new Set<string>());
  const busyRef = useRef(false);
  const uploadingRef = useRef(false);
  const coverInput = useRef<HTMLInputElement>(null);
  const ogInput = useRef<HTMLInputElement>(null);
  const identity = useRef({ postId, locale: initialDraft.locale });
  const onSaveStateChangeRef = useRef(onSaveStateChange);
  onSaveStateChangeRef.current = onSaveStateChange;
  const createSession = (draft: BlogDraft) =>
    new DraftAutosave(draft, (value, version) => repository.saveDraft(postId, value, version), (next) => {
      setState(next);
      onSaveStateChangeRef.current(next);
    });
  const sessionRef = useRef<DraftAutosave | null>(null);
  if (!sessionRef.current) sessionRef.current = createSession(initialDraft);
  const withLock = async (action: () => Promise<boolean>): Promise<boolean> => {
    if (busyRef.current || uploadingRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try {
      return await action();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  useImperativeHandle(ref, () => ({
    flush: () => withLock(() => sessionRef.current!.flush()),
    canClose: () => !busyRef.current && !uploadingRef.current && sessionRef.current!.close(),
    revision: () => ({
      translationId: sessionRef.current!.snapshot().draft.translationId,
      draftVersion: sessionRef.current!.snapshot().draft.version,
      publicationRevision,
    }),
    copyFrom: (source) => {
      if (busyRef.current || uploadingRef.current) return false;
      const current = sessionRef.current!;
      const draft = current.snapshot().draft;
      if (hasUnsupportedContentBlocks(source.content) || hasUnsupportedContentBlocks(draft.content)) return false;
      if (source.locale === draft.locale) return false;
      current.update({
        ...draft,
        title: source.title,
        excerpt: source.excerpt,
        content: source.content.map((block) => ({ ...structuredClone(block), id: crypto.randomUUID() })),
        coverId: source.coverId,
        coverAlt: source.coverAlt,
      });
      return true;
    },
  }));

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (busyRef.current || uploadingRef.current || !sessionRef.current?.close()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const splitValues = (value: string) => value.split(",").map((item) => item.trim()).filter(Boolean);
  useEffect(() => {
    if (JSON.stringify(splitValues(categoriesText)) !== JSON.stringify(state.draft.categories)) {
      setCategoriesText(state.draft.categories.join(", "));
    }
    if (JSON.stringify(splitValues(tagsText)) !== JSON.stringify(state.draft.tags)) {
      setTagsText(state.draft.tags.join(", "));
    }
  }, [state.draft.categories, state.draft.tags, categoriesText, tagsText]);

  const update = (patch: Partial<BlogDraft>) => {
    setActionNotice("");
    const current = sessionRef.current!;
    current.update({ ...current.snapshot().draft, ...patch });
  };

  const uploadImage = async (event: ChangeEvent<HTMLInputElement>, target: "cover" | "og") => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busyRef.current || uploadingRef.current) return;
    uploadingRef.current = true;
    setUploading(true);
    setMediaUploading(target);
    setUploadProgress(0);
    setOperationError("");
    setActionNotice("");
    try {
      const media = await repository.uploadMedia(postId, file, (progress) => setUploadProgress(Math.max(0, Math.min(100, progress))));
      setUploadedPreviews((previous) => ({ ...previous, [media.id]: media.previewUrl }));
      if (target === "cover") update({ coverId: media.id, coverAlt: media.alt });
      else update({ seo: { ...sessionRef.current!.snapshot().draft.seo, ogImageId: media.id } });
    } catch (reason) {
      setOperationError(reason instanceof Error && reason.message ? reason.message : labels.operationFailed);
    } finally {
      uploadingRef.current = false;
      setUploading(false);
      setMediaUploading(null);
    }
  };

  const publish = () => {
    if (!window.confirm(labels.confirmPublish)) return;
    void withLock(async () => {
      setOperationError("");
      setActionNotice(labels.publishing);
      if (!await sessionRef.current!.flush()) {
        setActionNotice("");
        return false;
      }
      const draft = sessionRef.current!.snapshot().draft;
      const contentIssues = validateContentIssues(draft.content);
      if (contentIssues.length) {
        setOperationError(contentIssues.map((issue) => {
          const block = /^content\[(\d+)\]/.exec(issue.path);
          const location = block ? `${labels.contentBlock} ${Number(block[1]) + 1} (${issue.path})` : issue.path;
          const message = issue.reason === "expected non-empty text" ? labels.contentTextRequired
            : issue.reason === "expected a non-empty array" || issue.reason === "expected at least one content block"
              ? labels.contentItemsRequired : labels.contentFieldInvalid;
          return `${location}: ${message}`;
        }).join("; "));
        setActionNotice("");
        return false;
      }
      if (!draft.title.trim() || !draft.excerpt.trim() ||
          !/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(draft.slug) ||
          draft.slug.length > 200 ||
          draft.content.some((block) => block.type === "image" && !block.alt.trim()) ||
          (draft.coverId && !draft.coverAlt.trim())) {
        setOperationError(labels.invalidDraft);
        setActionNotice("");
        return false;
      }
      try {
        const result = await repository.publish(postId, draft.locale, {
          translationId: draft.translationId,
          draftVersion: draft.version,
          publicationRevision,
        });
        if (result.kind === "conflict") {
          setPublishConflict(true);
          setOperationError(labels.publishConflict);
          setActionNotice("");
          return false;
        }
        setPublication(result.publication);
        setPublicationRevision(result.publication.revision);
        onPublicationChange(result.publication, result.publication.revision);
        onPublished();
        setActionNotice(labels.publishComplete);
        return true;
      } catch (reason) {
        setOperationError(reason instanceof Error && reason.message ? reason.message : labels.operationFailed);
        setActionNotice("");
        return false;
      }
    });
  };

  const unpublish = () => {
    if (!window.confirm(labels.confirmUnpublish)) return;
    void withLock(async () => {
      setOperationError("");
      if (!await sessionRef.current!.flush()) return false;
      try {
        const draft = sessionRef.current!.snapshot().draft;
        if (publicationRevision === null) throw new Error(labels.unpublishConflict);
        const result = await repository.unpublish(postId, draft.locale, {
          translationId: draft.translationId,
          draftVersion: draft.version,
          publicationRevision,
        });
        if (result.kind === "conflict") throw new Error(labels.unpublishConflict);
        if (result.kind === "not_published") throw new Error(labels.notPublished);
        const nextRevision = publicationRevision + 1;
        setPublication(null);
        setPublicationRevision(nextRevision);
        onPublicationChange(null, nextRevision);
        return true;
      } catch (reason) {
        setOperationError(reason instanceof Error && reason.message ? reason.message : labels.operationFailed);
        return false;
      }
    });
  };

  const draft = state.draft;
  const mediaIds = Array.from(new Set([
    draft.coverId,
    draft.seo.ogImageId,
    ...draft.content.flatMap((block) => block?.type === "image" ? [block.mediaId] : []),
  ].filter((id): id is string => typeof id === "string" && id.length > 0)))
    .filter((id) => !uploadedPreviews[id] && !mediaPreviews[id]);
  const mediaIdsKey = mediaIds.join(",");
  useEffect(() => {
    const requestedIds = mediaIdsKey.split(",").filter((id) => id && !mediaPreviewRequests.current.has(id));
    if (requestedIds.length === 0) return;
    requestedIds.forEach((id) => mediaPreviewRequests.current.add(id));
    void repository.getMediaPreviews(postId, requestedIds).then((previews) => {
      requestedIds.forEach((id) => mediaPreviewRequests.current.delete(id));
      setUploadedPreviews((previous) => ({ ...previous, ...previews }));
    }).catch((reason) => {
      requestedIds.forEach((id) => mediaPreviewRequests.current.delete(id));
      setOperationError(reason instanceof Error && reason.message ? reason.message : labels.operationFailed);
    });
  }, [postId, mediaIdsKey, repository, labels.operationFailed]);

  const unsupportedContent = hasUnsupportedContentBlocks(draft.content);
  const disabled = externalDisabled || busy || uploading || unsupportedContent;
  const hasChanges = publication && (publication.publishedDraftVersion !== draft.version || state.status !== "saved");
  const coverUrl = draft.coverId
    ? (uploadedPreviews[draft.coverId] || mediaPreviews[draft.coverId])
    : undefined;
  const ogUrl = draft.seo.ogImageId
    ? (uploadedPreviews[draft.seo.ogImageId] || mediaPreviews[draft.seo.ogImageId])
    : undefined;

  if (identity.current.postId !== postId || identity.current.locale !== initialDraft.locale) {
    return <p role="alert">{labels.editorChanged}</p>;
  }

  return (
    <section className="blog-draft-editor">
      <div className="blog-draft-editor__status" role="status">
        <strong>{publication ? (hasChanges ? labels.publishedWithChanges : labels.published) : labels.draft}</strong>
        <span>{state.status === "saving" ? labels.saving : state.status === "saved" ? labels.saved : labels.unsaved}</span>
        {state.lastSavedAt && <span>{labels.lastSaved}: <time dateTime={state.lastSavedAt}>{new Date(state.lastSavedAt).toLocaleString()}</time></span>}
      </div>
      {state.error && <p className="blog-rich-text__error" role="alert">{state.error}</p>}
      {state.status === "error" && <button type="button" disabled={disabled} onClick={() => void withLock(() => sessionRef.current!.retry())}>{labels.retry}</button>}
      {state.status === "conflict" && (
        <div role="alert">
          <p>{labels.conflict}</p>
          <button type="button" disabled={disabled} onClick={() => {
            if (window.confirm(labels.confirmKeepLocal)) sessionRef.current!.resolveConflict("keep-local");
          }}>{labels.keepLocal}</button>
          <button type="button" disabled={disabled} onClick={() => {
            if (window.confirm(labels.confirmUseServer)) sessionRef.current!.resolveConflict("use-server");
          }}>{labels.useServer}</button>
        </div>
      )}
      {operationError && <p className="blog-rich-text__error" role="alert">{operationError}</p>}
      {unsupportedContent && <p className="blog-rich-text__error" role="alert">{labels.unsupportedContent}</p>}
      {publishConflict && (
        <button type="button" disabled={disabled || state.status !== "saved"} onClick={() => {
          if (!window.confirm(labels.confirmReload)) return;
          void withLock(async () => {
            if (!sessionRef.current!.close()) return false;
            try {
              const post = await repository.get(postId);
              const translation = post.translations[initialDraft.locale];
              if (!translation) throw new Error(labels.operationFailed);
              sessionRef.current = createSession(translation.draft);
              setState(sessionRef.current.snapshot());
              onSaveStateChangeRef.current(sessionRef.current.snapshot());
              setPublication(translation.publication);
              setPublicationRevision(translation.publicationRevision);
              onPublicationChange(translation.publication, translation.publicationRevision);
              setPublishConflict(false);
              setOperationError("");
              return true;
            } catch (reason) {
              setOperationError(reason instanceof Error && reason.message ? reason.message : labels.operationFailed);
              return false;
            }
          });
        }}>{labels.reloadAfterConflict}</button>
      )}
      <div className="blog-draft-editor__layout">
        <div className="blog-draft-editor__main">
          <label className="blog-draft-editor__title">{labels.title}<input value={draft.title} disabled={disabled} onChange={(event) => update({ title: event.target.value })} /></label>
          <label className="blog-draft-editor__excerpt">{labels.excerpt}<textarea value={draft.excerpt} disabled={disabled} onChange={(event) => update({ excerpt: event.target.value })} /></label>
          <section className="blog-draft-editor__content">
            <h2>{labels.blocks.richText.label}</h2>
            {!unsupportedContent && <BlogBlocksEditor
              value={draft.content}
              onChange={(content) => update({ content })}
              uploadMedia={(file, progress) => repository.uploadMedia(postId, file, progress)}
              onUploadStateChange={(active) => { uploadingRef.current = active; setUploading(active); }}
              onUseAsCover={(mediaId, alt, previewUrl) => {
                if (previewUrl) setUploadedPreviews((previous) => ({ ...previous, [mediaId]: previewUrl }));
                update({ coverId: mediaId, coverAlt: alt });
              }}
              getMediaPreview={async (mediaId) => {
                const previews = await repository.getMediaPreviews(postId, [mediaId]);
                const previewUrl = previews[mediaId];
                if (!previewUrl) throw new Error(labels.previewUnavailable);
                setUploadedPreviews((previous) => ({ ...previous, ...previews }));
                return previewUrl;
              }}
              coverMediaId={draft.coverId}
              mediaPreviews={{ ...mediaPreviews, ...uploadedPreviews }}
              labels={labels.blocks}
              disabled={disabled}
            />}
          </section>
        </div>
        <aside className="blog-draft-editor__sidebar">
          <section className="blog-draft-editor__card blog-draft-editor__cover">
            <h2>{labels.cover}</h2>
            <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => void uploadImage(event, "cover")} />
            {coverUrl ? <img src={coverUrl} alt={draft.coverAlt} /> : draft.coverId ? <p>{labels.previewUnavailable}</p> : null}
            {mediaUploading === "cover" && <p role="status">{labels.uploading} <progress max={100} value={uploadProgress} /> {Math.round(uploadProgress)}%</p>}
            <button className="blog-draft-editor__cover-button" type="button" disabled={disabled} onClick={() => coverInput.current?.click()}>{draft.coverId ? labels.replaceCover : labels.uploadCover}</button>
            {draft.coverId && (
              <>
                <label>{labels.coverAlt}<input value={draft.coverAlt} disabled={disabled} onChange={(event) => update({ coverAlt: event.target.value })} /></label>
                <button className="blog-draft-editor__secondary-button" type="button" disabled={disabled} onClick={() => update({ coverId: null, coverAlt: "" })}>{labels.removeCover}</button>
              </>
            )}
          </section>
          <section className="blog-draft-editor__card blog-draft-editor__metadata">
            <label>{labels.slug}<input value={draft.slug} disabled={disabled} onChange={(event) => update({ slug: event.target.value })} /></label>
            <label>{labels.categories}<input value={categoriesText} disabled={disabled} placeholder={labels.commaSeparated} onChange={(event) => {
              setCategoriesText(event.target.value);
              update({ categories: splitValues(event.target.value) });
            }} /></label>
            <label>{labels.tags}<input value={tagsText} disabled={disabled} placeholder={labels.commaSeparated} onChange={(event) => {
              setTagsText(event.target.value);
              update({ tags: splitValues(event.target.value) });
            }} /></label>
          </section>
          <details className="blog-draft-editor__card blog-draft-editor__seo">
            <summary>{labels.seo}</summary>
            <button type="button" disabled={disabled} onClick={() => update({ seo: {
              ...sessionRef.current!.snapshot().draft.seo,
              metaTitle: draft.title,
              metaDescription: draft.excerpt,
              ogTitle: draft.title,
              ogDescription: draft.excerpt,
            } })}>{labels.autoSeo}</button>
            {seoFields.map(({ field, label }) => (
              <label key={field}>{labels[label]}
                <input value={draft.seo[field]} disabled={disabled} onChange={(event) => update({ seo: { ...sessionRef.current!.snapshot().draft.seo, [field]: event.target.value } })} />
              </label>
            ))}
            <button type="button" disabled={disabled || !draft.coverId} title={!draft.coverId ? labels.uploadCoverFirst : undefined} onClick={() => update({ seo: {
              ...sessionRef.current!.snapshot().draft.seo, ogImageId: draft.coverId,
            } })}>{labels.useCoverAsOg}</button>
            {!draft.coverId && <small className="blog-draft-editor__field-hint">{labels.uploadCoverFirst}</small>}
            <input ref={ogInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => void uploadImage(event, "og")} />
            {mediaUploading === "og" && <p role="status">{labels.uploading} <progress max={100} value={uploadProgress} /> {Math.round(uploadProgress)}%</p>}
            <button type="button" disabled={disabled} onClick={() => ogInput.current?.click()}>{draft.seo.ogImageId ? labels.replaceOgImage : labels.uploadOgImage}</button>
            {draft.seo.ogImageId && <button type="button" disabled={disabled} onClick={() => update({ seo: {
              ...sessionRef.current!.snapshot().draft.seo, ogImageId: null,
            } })}>{labels.removeOgImage}</button>}
            <section className="blog-draft-editor__seo-preview">
              <h3>{labels.googlePreview}</h3>
              <p>{draft.seo.metaTitle || draft.title}</p>
              <p>{draft.seo.metaDescription || draft.excerpt}</p>
            </section>
            <section className="blog-draft-editor__seo-preview">
              <h3>{labels.socialPreview}</h3>
              {ogUrl && <img className="blog-draft-editor__preview-image" alt="" src={ogUrl} />}
              <p>{draft.seo.ogTitle || draft.seo.metaTitle || draft.title}</p>
              <p>{draft.seo.ogDescription || draft.seo.metaDescription || draft.excerpt}</p>
            </section>
          </details>
        </aside>
      </div>
      <div className="blog-draft-editor__actions">
        {actionNotice && <span className="blog-draft-editor__action-status" role="status">{actionNotice}</span>}
        {publication && <button className="blog-draft-editor__secondary-button" type="button" disabled={disabled || state.status === "conflict" || state.status === "error" || publishConflict} onClick={unpublish}>{labels.unpublish}</button>}
        <button className="blog-draft-editor__secondary-button" type="button" disabled={disabled || state.status === "conflict" || state.status === "error"} onClick={() => void withLock(async () => {
          setOperationError("");
          setActionNotice(labels.saving);
          const saved = await sessionRef.current!.flush();
          setActionNotice(saved ? labels.saveComplete : "");
          return saved;
        })}>{actionNotice === labels.saving ? labels.saving : labels.save}</button>
        <button className="blog-draft-editor__publish-button" type="button" disabled={disabled || state.status === "conflict" || state.status === "error" || !!publishConflict} onClick={publish}>{actionNotice === labels.publishing ? labels.publishing : publication ? labels.publishChanges : labels.publish}</button>
      </div>
    </section>
  );
});
