import { useCallback, useEffect, useId, useRef, useState } from "react";
import { TooltipPopup } from "./tooltip-popup";

type Hint = { anchor: Element; text: string };
const textFor = (element: Element) => {
  const text = element.getAttribute("data-tooltip") || "";
  return text.trim() ? text : "";
};
const contains = (element: Element, target: EventTarget | null) =>
  target instanceof Node && element.contains(target);
const triggerFor = (target: EventTarget | null) =>
  target instanceof Element && !target.closest('[role="tooltip"]')
    ? target.closest("[data-tooltip]")
    : null;

export function SystemTooltips({ lang }: { lang: string }) {
  const id = useId();
  const [hint, setHint] = useState<Hint | null>(null);
  const active = useRef<Hint | null>(null);
  const suppressed = useRef<Element | null>(null);
  const hovered = useRef<Element | null>(null);
  const pending = useRef<Element | null>(null);
  const opening = useRef<ReturnType<typeof setTimeout>>(undefined);
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancelClose = useCallback(() => clearTimeout(closing.current), []);
  const dismiss = useCallback(() => {
    clearTimeout(opening.current);
    clearTimeout(closing.current);
    pending.current = null;
    suppressed.current = active.current?.anchor || null;
    active.current = null;
    setHint(null);
  }, []);
  const leave = useCallback(() => {
    clearTimeout(closing.current);
    closing.current = setTimeout(() => {
      if (
        !active.current?.anchor.contains(document.activeElement) &&
        !document.getElementById(id)?.contains(document.activeElement)
      )
        dismiss();
    }, 140);
  }, [dismiss, id]);
  useEffect(() => {
    const show = (anchor: Element, delay: number) => {
      clearTimeout(opening.current);
      cancelClose();
      if (!textFor(anchor) || suppressed.current === anchor) return;
      if (active.current?.anchor === anchor) return;
      if (active.current) {
        active.current = null;
        setHint(null);
      }
      pending.current = anchor;
      const open = () => {
        pending.current = null;
        if (
          !anchor.isConnected ||
          !textFor(anchor) ||
          !anchor.getClientRects().length
        )
          return;
        const next = { anchor, text: textFor(anchor) };
        active.current = next;
        setHint(next);
      };
      if (delay) opening.current = setTimeout(open, delay);
      else open();
    };
    const over = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const anchor = triggerFor(event.target);
      if (
        !anchor ||
        (contains(anchor, event.relatedTarget) &&
          (active.current?.anchor === anchor || pending.current === anchor))
      )
        return;
      hovered.current = anchor;
      show(anchor, 400);
    };
    const out = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const anchor = triggerFor(event.target);
      if (!anchor || contains(anchor, event.relatedTarget)) return;
      hovered.current = null;
      if (pending.current === anchor) {
        clearTimeout(opening.current);
        pending.current = null;
      }
      if (suppressed.current === anchor) suppressed.current = null;
      if (active.current?.anchor === anchor) leave();
    };
    const focus = (event: FocusEvent) => {
      if (
        event.target instanceof Node &&
        document.getElementById(id)?.contains(event.target)
      ) {
        cancelClose();
        return;
      }
      const anchor = triggerFor(event.target);
      if (anchor) show(anchor, 0);
      else dismiss();
    };
    const blur = (event: FocusEvent) => {
      const anchor = triggerFor(event.target);
      if (!anchor || contains(anchor, event.relatedTarget)) return;
      if (
        event.relatedTarget instanceof Node &&
        document.getElementById(id)?.contains(event.relatedTarget)
      )
        return;
      if (suppressed.current === anchor) suppressed.current = null;
      if (hovered.current !== anchor) leave();
    };
    let touch: { x: number; y: number } | undefined;
    const down = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return;
      const anchor = triggerFor(event.target);
      if (!anchor) return;
      touch = { x: event.clientX, y: event.clientY };
      suppressed.current = null;
      show(anchor, 500);
    };
    const cancelTouch = () => {
      if (touch) {
        clearTimeout(opening.current);
        pending.current = null;
        touch = undefined;
      }
    };
    const move = (event: PointerEvent) => {
      if (
        touch &&
        Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 12
      )
        cancelTouch();
    };
    const key = (event: KeyboardEvent) => {
      if (
        event.altKey &&
        event.key === "ArrowDown" &&
        !(
          event.target instanceof Element &&
          event.target.closest(
            'input, select, textarea, [aria-haspopup], [role="combobox"], [role="listbox"], [role="slider"], [role="spinbutton"]',
          )
        ) &&
        active.current?.anchor.contains(event.target as Node)
      ) {
        event.preventDefault();
        document
          .getElementById(id)
          ?.querySelector<HTMLElement>(".system-tooltip-content")
          ?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("pointerover", over, true);
    document.addEventListener("pointerout", out, true);
    document.addEventListener("focusin", focus, true);
    document.addEventListener("focusout", blur, true);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", cancelTouch, true);
    document.addEventListener("pointercancel", cancelTouch, true);
    document.addEventListener("pointermove", move, true);
    document.addEventListener("keydown", key, true);
    return () => {
      clearTimeout(opening.current);
      clearTimeout(closing.current);
      document.removeEventListener("pointerover", over, true);
      document.removeEventListener("pointerout", out, true);
      document.removeEventListener("focusin", focus, true);
      document.removeEventListener("focusout", blur, true);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", cancelTouch, true);
      document.removeEventListener("pointercancel", cancelTouch, true);
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [id, lang, cancelClose, dismiss, leave]);
  useEffect(() => {
    if (!hint) return;
    const { anchor } = hint;
    const tokens = new Set(
      (anchor.getAttribute("aria-describedby") || "")
        .split(/\s+/)
        .filter(Boolean),
    );
    const description = anchor.getAttribute("aria-description");
    // A described-by reference overrides aria-description. Keep existing,
    // different instructions authoritative instead of replacing them with a label.
    if (tokens.size || !description || description === hint.text) {
      tokens.add(id);
      anchor.setAttribute("aria-describedby", [...tokens].join(" "));
    }
    const changed = () => {
      if (active.current?.anchor !== anchor) return;
      const text = textFor(anchor);
      if (!anchor.isConnected || !text || !anchor.getClientRects().length) {
        dismiss();
        return;
      }
      if (text !== active.current?.text) {
        const next = { anchor, text };
        active.current = next;
        setHint(next);
      }
    };
    const observer = new MutationObserver(changed);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-tooltip", "hidden", "class", "style"],
    });
    return () => {
      observer.disconnect();
      const described = (anchor.getAttribute("aria-describedby") || "")
        .split(/\s+/)
        .filter((value) => value && value !== id);
      if (described.length)
        anchor.setAttribute("aria-describedby", described.join(" "));
      else anchor.removeAttribute("aria-describedby");
    };
  }, [hint?.anchor, id, dismiss]);
  return hint ? (
    <TooltipPopup
      id={id}
      {...hint}
      lang={lang}
      onClose={dismiss}
      onEnter={cancelClose}
      onLeave={leave}
    />
  ) : null;
}
