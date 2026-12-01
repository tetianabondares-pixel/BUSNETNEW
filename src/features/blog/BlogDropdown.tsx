import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";

export type BlogDropdownOption = {
  value: string;
  label: string;
};

type Props = {
  label: string;
  value: string;
  options: BlogDropdownOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
};

export function BlogDropdown({ label, value, options, onChange, disabled = false }: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const focusIndexRef = useRef(0);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));

  useEffect(() => {
    if (!open) return;
    const option = menuRef.current?.querySelector<HTMLButtonElement>(`[data-option-index="${focusIndexRef.current}"]`);
    option?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [open]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const focusOption = (index: number) => {
    const nextIndex = (index + options.length) % options.length;
    focusIndexRef.current = nextIndex;
    menuRef.current?.querySelector<HTMLButtonElement>(`[data-option-index="${nextIndex}"]`)?.focus();
  };

  const openMenu = (index = selectedIndex) => {
    focusIndexRef.current = index;
    setOpen(true);
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openMenu(event.key === "ArrowDown" ? selectedIndex : Math.max(0, selectedIndex - 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      openMenu(0);
    } else if (event.key === "End") {
      event.preventDefault();
      openMenu(options.length - 1);
    }
  };

  const handleOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusOption(index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusOption(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusOption(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusOption(options.length - 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  const selectedOption = options.find((option) => option.value === value) ?? options[0];

  return (
    <div className={`blog-dropdown${open ? " is-open" : ""}`} ref={rootRef}>
      <button
        ref={triggerRef}
        className="blog-dropdown__trigger"
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        disabled={disabled}
        onClick={() => open ? setOpen(false) : openMenu()}
        onKeyDown={handleTriggerKeyDown}
      >
        <span>{selectedOption?.label ?? label}</span>
        <ChevronDown className="blog-dropdown__chevron" aria-hidden="true" size={17} />
      </button>
      {open && (
        <div
          ref={menuRef}
          id={id}
          className="blog-dropdown__menu"
          role="listbox"
          aria-label={label}
        >
          {options.map((option, index) => {
            const selected = option.value === value;
            return (
              <button
                key={option.value}
                className="blog-dropdown__option"
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={selected}
                data-option-index={index}
                onClick={() => {
                  if (option.value !== value) onChange(option.value);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                onKeyDown={(event) => handleOptionKeyDown(event, index)}
              >
                <span>{option.label}</span>
                {selected && <Check aria-hidden="true" size={16} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
