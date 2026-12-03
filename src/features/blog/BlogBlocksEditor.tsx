import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Eye, X } from "lucide-react";
import type { BlogBlock, BlogMedia, TextRun } from "./blog-types";
import { BlogDropdown } from "./BlogDropdown";
import { RichTextField, type RichTextLabels } from "./RichTextField";
import "./blog-editor.css";

export type BlogBlocksLabels = {
  richText: RichTextLabels;
  addBlock: string;
  paragraph: string;
  heading2: string;
  heading3: string;
  quote: string;
  bulletList: string;
  numberedList: string;
  image: string;
  separator: string;
  table: string;
  callout: string;
  faq: string;
  steps: string;
  checklist: string;
  highlight: string;
  header: string;
  row: string;
  column: string;
  addRow: string;
  removeRow: string;
  addColumn: string;
  removeColumn: string;
  question: string;
  answer: string;
  variant: string;
  info: string;
  warning: string;
  tip: string;
  moveUp: string;
  moveDown: string;
  duplicate: string;
  remove: string;
  addListItem: string;
  removeListItem: string;
  replaceImage: string;
  imageAlt: string;
  imageCaption: string;
  previewUnavailable: string;
  viewImage: string;
  closePreview: string;
  useAsCover: string;
  coverInUse: string;
  uploading: string;
  uploadFailed: string;
};

type Props = {
  value: BlogBlock[];
  onChange: (value: BlogBlock[]) => void;
  uploadMedia: (file: File, onProgress: (progress: number) => void) => Promise<BlogMedia>;
  onUploadStateChange: (uploading: boolean) => void;
  onUseAsCover: (mediaId: string, alt: string, previewUrl: string | undefined) => void;
  getMediaPreview: (mediaId: string) => Promise<string>;
  coverMediaId: string | null;
  mediaPreviews: Record<string, string>;
  labels: BlogBlocksLabels;
  disabled?: boolean;
};

type BlockKind = "paragraph" | "heading2" | "heading3" | "quote" | "bulletList" | "numberedList" | "separator" | "table" | "callout" | "faq" | "steps" | "checklist" | "highlight";

function isBlockKind(value: string): value is BlockKind {
  return ["paragraph", "heading2", "heading3", "quote", "bulletList", "numberedList", "separator", "table", "callout", "faq", "steps", "checklist", "highlight"].includes(value);
}

function makeBlock(kind: BlockKind): BlogBlock {
  const id = crypto.randomUUID();
  if (kind === "heading2" || kind === "heading3") {
    return { id, type: "heading", level: kind === "heading2" ? 2 : 3, runs: [] };
  }
  if (kind === "bulletList" || kind === "numberedList") {
    return { id, type: "list", ordered: kind === "numberedList", items: [[]] };
  }
  if (kind === "separator") return { id, type: "separator" };
  if (kind === "table") return { id, type: "table", schemaVersion: 2, headers: [[]], rows: [[[]]] };
  if (kind === "faq") return { id, type: "faq", schemaVersion: 2, items: [{ question: [], answer: [] }] };
  if (kind === "steps" || kind === "checklist") return { id, type: kind, schemaVersion: 2, items: [[]] };
  if (kind === "callout") return { id, type: "callout", schemaVersion: 2, variant: "info", runs: [] };
  if (kind === "highlight") return { id, type: "highlight", schemaVersion: 2, runs: [] };
  return { id, type: kind, runs: [] };
}

export function BlogBlocksEditor({
  value, onChange, uploadMedia, onUploadStateChange, onUseAsCover, getMediaPreview, coverMediaId, mediaPreviews, labels, disabled = false,
}: Props) {
  const current = useRef(value);
  const insertAfter = useRef<string | null>(null);
  const replaceId = useRef<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploadedPreviews, setUploadedPreviews] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [listRevisions, setListRevisions] = useState<Record<string, number>>({});
  const [previewImage, setPreviewImage] = useState<{ url: string; alt: string } | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const readOnly = disabled || uploading;
  current.current = value;

  useEffect(() => {
    if (!previewImage) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewImage(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [previewImage]);

  const commit = (update: (blocks: BlogBlock[]) => BlogBlock[]) => {
    const next = update(current.current);
    current.current = next;
    onChange(next);
  };

  const insert = (after: string | null, block: BlogBlock) => {
    commit((blocks) => {
      const index = after === null ? -1 : blocks.findIndex((item) => item.id === after);
      if (after !== null && index < 0) throw new Error("Block no longer exists");
      return [...blocks.slice(0, index + 1), block, ...blocks.slice(index + 1)];
    });
  };

  const edit = (id: string, update: (block: BlogBlock) => BlogBlock) => {
    commit((blocks) => blocks.map((block) => block.id === id ? update(block) : block));
  };

  const changeRuns = (id: string, runs: TextRun[]) => edit(id, (block) =>
    block.type === "paragraph" || block.type === "heading" || block.type === "quote" || block.type === "callout" || block.type === "highlight"
      ? { ...block, runs }
      : block);

  const pasteParagraphs = (id: string, paragraphs: string[], canReplaceBlock: boolean) => {
    const block = current.current.find((item) => item.id === id);
    if (block?.type !== "paragraph") return false;
    if (block.runs.some((run) => run.text.length > 0) && !canReplaceBlock) return false;

    commit((blocks) => {
      const index = blocks.findIndex((item) => item.id === id);
      const target = blocks[index];
      if (index < 0 || target?.type !== "paragraph") return blocks;
      const next = [...blocks];
      next[index] = { ...target, runs: [{ text: paragraphs[0] }] };
      next.splice(index + 1, 0, ...paragraphs.slice(1).map((text) => ({
        id: crypto.randomUUID(),
        type: "paragraph" as const,
        runs: [{ text }],
      })));
      return next;
    });
    return true;
  };

  const move = (id: string, offset: number) => commit((blocks) => {
    const index = blocks.findIndex((item) => item.id === id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= blocks.length) return blocks;
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });

  const pickImage = (after: string | null, replace: string | null = null) => {
    insertAfter.current = after;
    replaceId.current = replace;
    fileInput.current?.click();
  };

  const viewImage = async (mediaId: string, alt: string) => {
    setError("");
    setPreviewingId(mediaId);
    try {
      const url = await getMediaPreview(mediaId);
      setPreviewImage({ url, alt });
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : labels.previewUnavailable);
    } finally {
      setPreviewingId(null);
    }
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    onUploadStateChange(true);
    setUploading(true);
    setProgress(0);
    try {
      const media = await uploadMedia(file, (amount) => setProgress(Math.max(0, Math.min(100, amount))));
      setUploadedPreviews((previous) => ({ ...previous, [media.id]: media.previewUrl }));
      if (replaceId.current) {
        const id = replaceId.current;
        if (!current.current.some((block) => block.id === id && block.type === "image")) {
          throw new Error("Image block no longer exists");
        }
        edit(id, (block) => block.type === "image" ? { ...block, mediaId: media.id } : block);
      } else {
        insert(insertAfter.current, {
          id: crypto.randomUUID(), type: "image", mediaId: media.id, alt: media.alt, caption: media.caption,
        });
      }
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : labels.uploadFailed);
    } finally {
      setUploading(false);
      onUploadStateChange(false);
      replaceId.current = null;
      insertAfter.current = null;
    }
  };

  const insertControl = (after: string | null) => (
    <label className="blog-blocks__add">
      <span>{labels.addBlock}</span>
      <BlogDropdown
        label={labels.addBlock}
        value=""
        disabled={disabled || uploading}
        options={[
          { value: "", label: labels.addBlock },
          { value: "paragraph", label: labels.paragraph },
          { value: "heading2", label: labels.heading2 },
          { value: "heading3", label: labels.heading3 },
          { value: "quote", label: labels.quote },
          { value: "bulletList", label: labels.bulletList },
          { value: "numberedList", label: labels.numberedList },
          { value: "image", label: labels.image },
          { value: "separator", label: labels.separator },
          { value: "table", label: labels.table },
          { value: "callout", label: labels.callout },
          { value: "faq", label: labels.faq },
          { value: "steps", label: labels.steps },
          { value: "checklist", label: labels.checklist },
          { value: "highlight", label: labels.highlight },
        ]}
        onChange={(kind) => {
          if (kind === "image") pickImage(after);
          else if (isBlockKind(kind)) insert(after, makeBlock(kind));
        }}
      />
    </label>
  );

  return (
    <section className="blog-blocks">
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => void handleUpload(event)} />
      {uploading && <p role="status">{labels.uploading} <progress max={100} value={progress} /> {Math.round(progress)}%</p>}
      {error && <p role="alert" className="blog-rich-text__error">{error}</p>}
      {previewImage && (
        <div className="blog-image-preview" role="presentation" onClick={() => setPreviewImage(null)}>
          <div
            className="blog-image-preview__content"
            role="dialog"
            aria-modal="true"
            aria-label={previewImage.alt || labels.viewImage}
            onClick={(event) => event.stopPropagation()}
          >
            <button type="button" className="blog-image-preview__close" aria-label={labels.closePreview} onClick={() => setPreviewImage(null)}>
              <X aria-hidden="true" />
            </button>
            <img src={previewImage.url} alt={previewImage.alt} />
          </div>
        </div>
      )}
      {insertControl(null)}
      {value.map((block, index) => (
        <div className="blog-blocks__item" key={block.id}>
          <div className="blog-blocks__actions">
            <span>{block.type === "heading" ? `H${block.level}` : labels[block.type === "list" ? (block.ordered ? "numberedList" : "bulletList") : block.type]}</span>
            <button type="button" disabled={readOnly || index === 0} onClick={() => move(block.id, -1)} aria-label={labels.moveUp}>↑</button>
            <button type="button" disabled={readOnly || index === value.length - 1} onClick={() => move(block.id, 1)} aria-label={labels.moveDown}>↓</button>
            <button type="button" disabled={readOnly} onClick={() => insert(block.id, { ...structuredClone(block), id: crypto.randomUUID() })}>{labels.duplicate}</button>
            <button type="button" disabled={readOnly} onClick={() => commit((blocks) => blocks.filter((item) => item.id !== block.id))}>{labels.remove}</button>
          </div>
          {block.type === "paragraph" && (
            <RichTextField
              value={block.runs}
              onChange={(runs) => changeRuns(block.id, runs)}
              onPasteParagraphs={(paragraphs, canReplaceBlock) => pasteParagraphs(block.id, paragraphs, canReplaceBlock)}
              labels={labels.richText}
              disabled={readOnly}
            />
          )}
          {(block.type === "heading" || block.type === "quote" || block.type === "callout" || block.type === "highlight") && (
            <RichTextField value={block.runs} onChange={(runs) => changeRuns(block.id, runs)} labels={labels.richText} disabled={readOnly} />
          )}
          {block.type === "callout" && <label>{labels.variant}
            <select value={block.variant} disabled={readOnly} onChange={(event) => {
              const variant = event.target.value;
              if (variant === "info" || variant === "warning" || variant === "tip") edit(block.id, (currentBlock) =>
                currentBlock.type === "callout" ? { ...currentBlock, variant } : currentBlock);
            }}>
              <option value="info">{labels.info}</option><option value="warning">{labels.warning}</option><option value="tip">{labels.tip}</option>
            </select>
          </label>}
          {(block.type === "list" || block.type === "steps" || block.type === "checklist") && (
            <div className="blog-blocks__list">
              {block.items.map((item, itemIndex) => (
                <div className="blog-blocks__list-item" key={`${itemIndex}-${listRevisions[block.id] ?? 0}`}>
                  <RichTextField value={item} labels={labels.richText} disabled={readOnly} onChange={(runs) => edit(block.id, (currentBlock) =>
                    currentBlock.type === "list" || currentBlock.type === "steps" || currentBlock.type === "checklist"
                      ? { ...currentBlock, items: currentBlock.items.map((entry, currentIndex) => currentIndex === itemIndex ? runs : entry) }
                      : currentBlock)} />
                  <button type="button" disabled={readOnly} onClick={() => {
                    setListRevisions((revisions) => ({ ...revisions, [block.id]: (revisions[block.id] ?? 0) + 1 }));
                    edit(block.id, (currentBlock) => currentBlock.type === "list" || currentBlock.type === "steps" || currentBlock.type === "checklist"
                      ? { ...currentBlock, items: currentBlock.items.filter((_entry, currentIndex) => currentIndex !== itemIndex) }
                      : currentBlock);
                  }}>{labels.removeListItem}</button>
                </div>
              ))}
              <button type="button" disabled={readOnly} onClick={() => edit(block.id, (currentBlock) =>
                currentBlock.type === "list" || currentBlock.type === "steps" || currentBlock.type === "checklist"
                  ? { ...currentBlock, items: [...currentBlock.items, []] } : currentBlock)}>{labels.addListItem}</button>
            </div>
          )}
          {block.type === "faq" && <div className="blog-blocks__list">
            {block.items.map((item, itemIndex) => <div key={`${itemIndex}-${listRevisions[block.id] ?? 0}`}>
              {(["question", "answer"] as const).map((field) => <div key={field}>
                <span>{labels[field]} {itemIndex + 1}</span>
                <RichTextField value={item[field]} labels={{ ...labels.richText, label: `${labels[field]} ${itemIndex + 1}` }} disabled={readOnly}
                  onChange={(runs) => edit(block.id, (currentBlock) => currentBlock.type === "faq"
                    ? { ...currentBlock, items: currentBlock.items.map((entry, i) => i === itemIndex ? { ...entry, [field]: runs } : entry) } : currentBlock)} />
              </div>)}
              <button type="button" disabled={readOnly} onClick={() => {
                setListRevisions((revisions) => ({ ...revisions, [block.id]: (revisions[block.id] ?? 0) + 1 }));
                edit(block.id, (currentBlock) => currentBlock.type === "faq"
                  ? { ...currentBlock, items: currentBlock.items.filter((_item, i) => i !== itemIndex) } : currentBlock);
              }}>{labels.removeListItem}</button>
            </div>)}
            <button type="button" disabled={readOnly} onClick={() => edit(block.id, (currentBlock) =>
              currentBlock.type === "faq" ? { ...currentBlock, items: [...currentBlock.items, { question: [], answer: [] }] } : currentBlock)}>{labels.addListItem}</button>
          </div>}
          {block.type === "table" && <div className="blog-blocks__list">
            {block.headers.map((header, column) => <div key={`header-${column}-${listRevisions[block.id] ?? 0}`}>
              <span>{labels.header} {column + 1}</span>
              <RichTextField value={header} labels={{ ...labels.richText, label: `${labels.header} ${column + 1}` }} disabled={readOnly}
                onChange={(runs) => edit(block.id, (currentBlock) => currentBlock.type === "table"
                  ? { ...currentBlock, headers: currentBlock.headers.map((cell, i) => i === column ? runs : cell) } : currentBlock)} />
              <button type="button" disabled={readOnly || block.headers.length <= 1} onClick={() => {
                setListRevisions((revisions) => ({ ...revisions, [block.id]: (revisions[block.id] ?? 0) + 1 }));
                edit(block.id, (currentBlock) => currentBlock.type === "table" ? { ...currentBlock,
                  headers: currentBlock.headers.filter((_cell, i) => i !== column),
                  rows: currentBlock.rows.map((row) => row.filter((_cell, i) => i !== column)) } : currentBlock);
              }}>{labels.removeColumn} {column + 1}</button>
            </div>)}
            <button type="button" disabled={readOnly} onClick={() => edit(block.id, (currentBlock) => currentBlock.type === "table"
              ? { ...currentBlock, headers: [...currentBlock.headers, []], rows: currentBlock.rows.map((row) => [...row, []]) } : currentBlock)}>{labels.addColumn}</button>
            {block.rows.map((row, rowIndex) => <div key={`row-${rowIndex}-${listRevisions[block.id] ?? 0}`}>
              {row.map((cell, column) => <div key={column}>
                <span>{labels.row} {rowIndex + 1}, {labels.column} {column + 1}</span>
                <RichTextField value={cell} labels={{ ...labels.richText, label: `${labels.row} ${rowIndex + 1}, ${labels.column} ${column + 1}` }} disabled={readOnly}
                  onChange={(runs) => edit(block.id, (currentBlock) => currentBlock.type === "table" ? { ...currentBlock,
                    rows: currentBlock.rows.map((entry, i) => i === rowIndex ? entry.map((value, j) => j === column ? runs : value) : entry) } : currentBlock)} />
              </div>)}
              <button type="button" disabled={readOnly} onClick={() => {
                setListRevisions((revisions) => ({ ...revisions, [block.id]: (revisions[block.id] ?? 0) + 1 }));
                edit(block.id, (currentBlock) => currentBlock.type === "table"
                  ? { ...currentBlock, rows: currentBlock.rows.filter((_row, i) => i !== rowIndex) } : currentBlock);
              }}>{labels.removeRow} {rowIndex + 1}</button>
            </div>)}
            <button type="button" disabled={readOnly} onClick={() => edit(block.id, (currentBlock) => currentBlock.type === "table"
              ? { ...currentBlock, rows: [...currentBlock.rows, currentBlock.headers.map(() => [])] } : currentBlock)}>{labels.addRow}</button>
          </div>}
          {block.type === "image" && (
            <div className="blog-blocks__image">
              {uploadedPreviews[block.mediaId] || mediaPreviews[block.mediaId]
                ? <img src={uploadedPreviews[block.mediaId] || mediaPreviews[block.mediaId]} alt={block.alt} />
                : <p role="status">{labels.previewUnavailable}</p>}
              <button
                type="button"
                className="blog-blocks__preview-button"
                aria-label={labels.viewImage}
                title={labels.viewImage}
                disabled={previewingId === block.mediaId}
                onClick={() => void viewImage(block.mediaId, block.alt)}
              >
                <Eye aria-hidden="true" />
              </button>
              <label>{labels.imageAlt}<input value={block.alt} disabled={readOnly} onChange={(event) => edit(block.id, (currentBlock) =>
                currentBlock.type === "image" ? { ...currentBlock, alt: event.target.value } : currentBlock)} /></label>
              <label>{labels.imageCaption}<input value={block.caption} disabled={readOnly} onChange={(event) => edit(block.id, (currentBlock) =>
                currentBlock.type === "image" ? { ...currentBlock, caption: event.target.value } : currentBlock)} /></label>
              <button
                className="blog-blocks__cover-button"
                type="button"
                disabled={readOnly || block.mediaId === coverMediaId}
                aria-pressed={block.mediaId === coverMediaId}
                onClick={() => onUseAsCover(block.mediaId, block.alt, uploadedPreviews[block.mediaId] || mediaPreviews[block.mediaId])}
              >{block.mediaId === coverMediaId ? labels.coverInUse : labels.useAsCover}</button>
              <button type="button" disabled={disabled || uploading} onClick={() => pickImage(null, block.id)}>{labels.replaceImage}</button>
            </div>
          )}
          {block.type === "separator" && <hr />}
          {insertControl(block.id)}
        </div>
      ))}
    </section>
  );
}
