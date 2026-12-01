import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import type { TextRun } from "./blog-types";
import { documentToRuns, isAllowedBlogLink, runsToDocument, splitPastedParagraphs } from "./rich-text";
import "./blog-editor.css";

export type RichTextLabels = {
  label: string;
  bold: string;
  italic: string;
  link: string;
  linkUrl: string;
  applyLink: string;
  removeLink: string;
  undo: string;
  redo: string;
  invalidLink: string;
  selectText: string;
  pasteError: string;
  pastePlainText: string;
  paragraphsSplit: string;
  singleParagraph: string;
  formatError: string;
};

type Props = {
  value: TextRun[];
  onChange: (value: TextRun[]) => void;
  onPasteParagraphs?: (paragraphs: string[], canReplaceBlock: boolean) => boolean;
  labels: RichTextLabels;
  disabled?: boolean;
};

export function RichTextField({ value, onChange, onPasteParagraphs, labels, disabled = false }: Props) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const onChangeRef = useRef(onChange);
  const onPasteParagraphsRef = useRef(onPasteParagraphs);
  const labelsRef = useRef(labels);
  onChangeRef.current = onChange;
  onPasteParagraphsRef.current = onPasteParagraphs;
  labelsRef.current = labels;

  const editor = useEditor({
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({
        blockquote: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        listKeymap: false,
        heading: false,
        horizontalRule: false,
        hardBreak: false,
        code: false,
        codeBlock: false,
        strike: false,
        underline: false,
        link: { openOnClick: false, autolink: false, linkOnPaste: false },
      }),
    ],
    content: runsToDocument(value),
    editable: !disabled,
    editorProps: {
      attributes: {
        class: "blog-rich-text__content",
        role: "textbox",
        "aria-label": labels.label,
        "aria-multiline": "false",
      },
      handleKeyDown(_view, event) {
        if (event.key !== "Enter") return false;
        event.preventDefault();
        setNotice(labelsRef.current.singleParagraph);
        return true;
      },
      handlePaste(view, event) {
        event.preventDefault();
        const plain = event.clipboardData?.getData("text/plain");
        if (!plain) {
          setError(labelsRef.current.pasteError);
          return true;
        }
        const paragraphs = splitPastedParagraphs(plain);
        const { doc, selection } = view.state;
        const canReplaceBlock = !doc.textContent ||
          (selection.from === 1 && selection.to === doc.content.size - 1);
        if (paragraphs.length > 1 && onPasteParagraphsRef.current?.(paragraphs, canReplaceBlock)) {
          setError("");
          const notice = event.clipboardData?.getData("text/html")
            ? `${labelsRef.current.paragraphsSplit} ${labelsRef.current.pastePlainText}`
            : labelsRef.current.paragraphsSplit;
          setNotice(notice);
          return true;
        }
        view.dispatch(view.state.tr.insertText(plain.replace(/\r\n?|\n/g, " ")));
        setError("");
        setNotice(event.clipboardData?.getData("text/html") ? labelsRef.current.pastePlainText : "");
        return true;
      },
      handleDrop() {
        setError(labelsRef.current.pasteError);
        return true;
      },
    },
    onUpdate({ editor: current }) {
      try {
        onChangeRef.current(documentToRuns(current.getJSON()));
        setError("");
      } catch {
        setError(labelsRef.current.formatError);
      }
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!disabled);
    editor.view.dom.setAttribute("aria-label", labels.label);
  }, [editor, disabled, labels.label]);

  useEffect(() => {
    if (!editor) return;
    try {
      const current = documentToRuns(editor.getJSON());
      const matches = current.length === value.length && current.every((run, index) =>
        run.text === value[index].text &&
        Boolean(run.bold) === Boolean(value[index].bold) &&
        Boolean(run.italic) === Boolean(value[index].italic) &&
        (run.href || "") === (value[index].href || ""));
      if (!matches) {
        editor.commands.setContent(runsToDocument(value), { emitUpdate: false });
      }
    } catch {
      setError(labels.formatError);
    }
  }, [editor, value, labels.formatError]);

  if (!editor) return null;

  const applyLink = () => {
    if (!isAllowedBlogLink(link)) {
      setError(labels.invalidLink);
      return;
    }
    if (editor.state.selection.empty && !editor.isActive("link")) {
      setError(labels.selectText);
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: link.trim() }).run();
    setLinkOpen(false);
    setError("");
  };

  return (
    <div
      className={`blog-rich-text${editing ? " is-editing" : " is-compact"}`}
      onFocusCapture={() => setEditing(true)}
      onBlur={(event) => {
        const nextTarget = event.relatedTarget;
        if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
          setEditing(false);
          setLinkOpen(false);
          setNotice("");
        }
      }}
    >
      {editing && (
        <div className="blog-rich-text__toolbar" role="toolbar" aria-label={labels.label}>
          <button type="button" disabled={disabled} aria-label={labels.bold} aria-pressed={editor.isActive("bold")} onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()}><strong>B</strong></button>
          <button type="button" disabled={disabled} aria-label={labels.italic} aria-pressed={editor.isActive("italic")} onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()}><em>I</em></button>
          <button type="button" disabled={disabled} aria-label={labels.link} aria-expanded={linkOpen} onMouseDown={(event) => event.preventDefault()} onClick={() => { setLink(editor.getAttributes("link").href ?? ""); setLinkOpen((open) => !open); }}>{labels.link}</button>
          <button type="button" disabled={disabled || !editor.can().undo()} aria-label={labels.undo} onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().undo().run()}>↶</button>
          <button type="button" disabled={disabled || !editor.can().redo()} aria-label={labels.redo} onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().redo().run()}>↷</button>
        </div>
      )}
      {linkOpen && (
        <div className="blog-rich-text__link">
          <label>{labels.linkUrl}<input type="url" value={link} onChange={(event) => setLink(event.target.value)} disabled={disabled} /></label>
          <button type="button" disabled={disabled} onClick={applyLink}>{labels.applyLink}</button>
          <button type="button" disabled={disabled || !editor.isActive("link")} onClick={() => { editor.chain().focus().extendMarkRange("link").unsetLink().run(); setLinkOpen(false); }}>{labels.removeLink}</button>
        </div>
      )}
      <EditorContent editor={editor} />
      {error && <p className="blog-rich-text__error" role="alert">{error}</p>}
      {notice && <p className="blog-rich-text__notice" role="status">{notice}</p>}
    </div>
  );
}
