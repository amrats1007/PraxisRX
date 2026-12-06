import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import { useTooltipHoverDelay } from "../shared/tooltip-delay";
import "./reception-note-preview.css";

export function ReceptionNotePreview({
  text,
  label,
  Icon,
  className,
  lang,
}: {
  text: string;
  label: string;
  Icon: LucideIcon;
  className: string;
  lang: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number }>();
  const hover = useTooltipHoverDelay();
  const show = () => {
    hover.cancel();
    setOpen(true);
  };
  useLayoutEffect(() => {
    if (!open || !trigger.current || !panel.current) return;
    const anchor = trigger.current.getBoundingClientRect();
    const bounds = panel.current.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const below = innerHeight - anchor.bottom - 16;
    const above = anchor.top - 16;
    const top =
      below >= bounds.height || below >= above
        ? anchor.bottom + 8
        : anchor.top - bounds.height - 8;
    setPosition({
      top: Math.max(8, Math.min(top, innerHeight - bounds.height - 8)),
      left: Math.max(
        12,
        Math.min(
          lang === "ar" ? anchor.right - bounds.width : anchor.left,
          viewportWidth - bounds.width - 12,
        ),
      ),
    });
  }, [open, text, lang]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent | FocusEvent) => {
      if (
        event.target instanceof Node &&
        !trigger.current?.contains(event.target) &&
        !panel.current?.contains(event.target)
      )
        setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (panel.current?.contains(document.activeElement))
        trigger.current?.focus({ preventScroll: true });
      setOpen(false);
    };
    const move = (event: Event) => {
      if (event.target instanceof Node && panel.current?.contains(event.target))
        return;
      setOpen(false);
    };
    const leaveWindow = () => setOpen(false);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape, true);
    document.addEventListener("scroll", move, true);
    window.addEventListener("resize", move);
    window.addEventListener("blur", leaveWindow);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape, true);
      document.removeEventListener("scroll", move, true);
      window.removeEventListener("resize", move);
      window.removeEventListener("blur", leaveWindow);
    };
  }, [open]);
  return (
    <span className="reception-note-preview">
      <button
        ref={trigger}
        type="button"
        className={`reception-fact reception-note-trigger ${className}`}
        aria-label={label}
        aria-describedby={open ? id : undefined}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") hover.start(show);
        }}
        onPointerLeave={(event) => {
          hover.cancel();
          if (
            event.pointerType === "mouse" &&
            !panel.current?.contains(document.activeElement)
          )
            setOpen(false);
        }}
        onFocus={show}
        onClick={show}
        onKeyDown={(event) => {
          if (open && event.key === "ArrowDown") {
            event.preventDefault();
            panel.current
              ?.querySelector<HTMLElement>(".reception-note-tooltip-text")
              ?.focus({ preventScroll: true });
          }
        }}
      >
        <Icon size={14} aria-hidden="true" />
        <span>
          <bdi dir="auto">{text}</bdi>
        </span>
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            id={id}
            role="tooltip"
            className="reception-note-tooltip system-tooltip-surface"
            dir={lang === "ar" ? "rtl" : "ltr"}
            style={{ ...position, visibility: position ? "visible" : "hidden" }}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") setOpen(false);
            }}
          >
            <div
              className="reception-note-tooltip-text system-tooltip-content"
              tabIndex={0}
            >
              <bdi dir="auto">{text}</bdi>
            </div>
          </div>,
          document.body,
        )}
    </span>
  );
}
