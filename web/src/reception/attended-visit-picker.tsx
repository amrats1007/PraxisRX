import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown } from "lucide-react";
import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import "./attended-visit-picker.css";

export type VisitChoice = { value: string; label: string };

/**
 * A select-like field whose list opens as the same panel as the patient
 * search results, in every browser. A hidden select carries the value, so the
 * surrounding form reads, resets and submits it like any other control.
 */
export function AttendedVisitPicker({
  name,
  label,
  options,
  lang,
  required = false,
}: {
  name: string;
  label: string;
  options: VisitChoice[];
  lang: "ar" | "en";
  required?: boolean;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const labelId = `${id}-label`;
  const rootRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [placement, setPlacement] = useState<"below" | "above">("below");
  const selected = options.find((option) => option.value === value);
  const placeholder = fieldPlaceholder(label, "select", lang) || label;

  // A form reset (after a save) or a restored value is read back from the
  // hidden select.
  useEffect(() => {
    const form = selectRef.current?.form;
    if (!form) return;
    const sync = () =>
      setTimeout(() => setValue(selectRef.current?.value || ""));
    form.addEventListener("reset", sync);
    return () => form.removeEventListener("reset", sync);
  }, []);
  // A value whose visit left the list is no longer a choice.
  useEffect(() => {
    if (value && !options.some((option) => option.value === value)) choose("");
  }, [options]);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  useEffect(() => {
    if (!open || active < 0) return;
    document
      .getElementById(`${id}-${active}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active, id]);

  function choose(next: string) {
    setValue(next);
    const select = selectRef.current;
    if (!select || select.value === next) return;
    select.value = next;
    // The form listens for changes to update its draft and Save state.
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function show() {
    // Open toward the side with room: below unless the list would not fit
    // there and there is more space above.
    const field = buttonRef.current?.getBoundingClientRect();
    if (field) {
      const listHeight = Math.min(
        320,
        window.innerHeight / 2,
        options.length * 48 + 8,
      );
      const below = window.innerHeight - field.bottom;
      const above = field.top;
      setPlacement(below < listHeight + 8 && above > below ? "above" : "below");
    }
    setOpen(true);
    setActive(
      Math.max(
        0,
        options.findIndex((o) => o.value === value),
      ),
    );
  }
  function pick(index: number) {
    const option = options[index];
    if (!option) return;
    choose(option.value);
    setOpen(false);
    buttonRef.current?.focus();
  }
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const last = options.length - 1;
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return show();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => Math.min(last, Math.max(0, current + step)));
    } else if (open && (event.key === "Home" || event.key === "End")) {
      event.preventDefault();
      setActive(event.key === "Home" ? 0 : last);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (open && active >= 0) pick(active);
      else show();
    } else if (event.key === "Tab" && open) {
      setOpen(false);
    }
  }

  return (
    <div className="field attended-visit-picker" ref={rootRef}>
      <span id={labelId}>
        {label}
        <RequiredMark required={required} />
      </span>
      <select
        ref={selectRef}
        name={name}
        defaultValue=""
        onChange={(event) => setValue(event.target.value)}
        hidden
        aria-hidden="true"
        tabIndex={-1}
      >
        <option value="" />
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <div className="attended-visit-picker-anchor">
        <button
          ref={buttonRef}
          type="button"
          role="combobox"
          className="attended-visit-picker-control"
          aria-labelledby={labelId}
          aria-required={required || undefined}
          aria-haspopup="listbox"
          aria-controls={listId}
          aria-expanded={open}
          aria-activedescendant={
            open && active >= 0 ? `${id}-${active}` : undefined
          }
          data-empty={!selected || undefined}
          disabled={!options.length}
          onClick={(event) => {
            // Safari does not focus a clicked button; the keys need the focus.
            event.currentTarget.focus();
            if (open) setOpen(false);
            else show();
          }}
          onKeyDown={onKeyDown}
        >
          <span>{selected?.label || placeholder}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        {open && (
          <div
            role="listbox"
            id={listId}
            aria-labelledby={labelId}
            className="attended-visit-picker-list"
            data-placement={placement}
          >
            {options.map((option, index) => (
              <div
                key={option.value}
                id={`${id}-${index}`}
                role="option"
                aria-selected={option.value === value}
                data-active={index === active || undefined}
                onPointerDown={(event) => event.preventDefault()}
                onPointerEnter={() => setActive(index)}
                onClick={() => pick(index)}
              >
                {option.label}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
