import { useEffect, useRef, useState } from "react";
import "./NeonCreateButton.css";

export type NeonCreateAction = "new-article" | "drafts" | "editor";

export type NeonCreateLabels = {
  menuHeading: string;
  buttonLabel: string;
  newArticle: string;
  newArticleDescription: string;
  drafts: string;
  draftsDescription: string;
  editor: string;
  editorDescription: string;
};

interface Props {
  onAction: (action: NeonCreateAction) => void;
  labels: NeonCreateLabels;
  disabled?: boolean;
}

export default function NeonCreateButton({ onAction, labels, disabled = false }: Props) {
  const [open, setOpen] = useState(false);
  const [rotation, setRotation] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && open) {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const selectAction = (action: NeonCreateAction) => {
    setOpen(false);
    onAction(action);
  };

  return (
    <div className="neon-create" ref={rootRef}>
      <div
        className="neon-create__menu"
        id="neon-create-menu"
        aria-label={labels.menuHeading}
        hidden={!open}
      >
        <div className="neon-create__heading">{labels.menuHeading}</div>
        <button type="button" onClick={() => selectAction("new-article")}>
          <span className="neon-create__menu-icon" aria-hidden="true">✦</span>
          <span>
            <strong>{labels.newArticle}</strong>
            <small>{labels.newArticleDescription}</small>
          </span>
        </button>
        <button type="button" onClick={() => selectAction("drafts")}>
          <span className="neon-create__menu-icon" aria-hidden="true">◷</span>
          <span>
            <strong>{labels.drafts}</strong>
            <small>{labels.draftsDescription}</small>
          </span>
        </button>
        <button type="button" onClick={() => selectAction("editor")}>
          <span className="neon-create__menu-icon" aria-hidden="true">✎</span>
          <span>
            <strong>{labels.editor}</strong>
            <small>{labels.editorDescription}</small>
          </span>
        </button>
      </div>

      <button
        ref={buttonRef}
        className="neon-create__button"
        onClick={() => {
          setOpen((isOpen) => !isOpen);
          setRotation((value) => value + 1);
        }}
        aria-label={labels.buttonLabel}
        aria-expanded={open}
        aria-controls="neon-create-menu"
        disabled={disabled}
        type="button"
      >
        <svg key={rotation} className={`neon-create__plus${rotation ? " is-spinning" : ""}`} viewBox="0 0 48 48" aria-hidden="true">
          <path d="M24 9 V39 M9 24 H39" />
        </svg>
      </button>
    </div>
  );
}
