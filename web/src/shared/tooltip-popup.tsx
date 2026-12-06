import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./tooltip.css";

export function TooltipPopup({
  id,
  anchor,
  text,
  lang,
  onClose,
  onLeave,
}: {
  id: string;
  anchor: Element;
  text: string;
  lang: string;
  onClose: () => void;
  onLeave: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number }>();
  useLayoutEffect(() => {
    const element = panel.current!;
    if (typeof element.showPopover === "function") element.showPopover();
    const measure = () => {
      if (!anchor.isConnected || !anchor.getClientRects().length) {
        onClose();
        return;
      }
      const box = anchor.getBoundingClientRect(),
        size = element.getBoundingClientRect();
      const width = document.documentElement.clientWidth;
      const below = innerHeight - box.bottom - 16,
        above = box.top - 16;
      const top =
        below >= size.height || below >= above
          ? box.bottom + 8
          : box.top - size.height - 8;
      const next = {
        top: Math.max(8, Math.min(top, innerHeight - size.height - 8)),
        left: Math.max(
          12,
          Math.min(
            lang === "ar" ? box.right - size.width : box.left,
            width - size.width - 12,
          ),
        ),
      };
      setPosition((current) =>
        current?.top === next.top && current.left === next.left
          ? current
          : next,
      );
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(element);
    resize.observe(anchor);
    const scroll = (event: Event) => {
      if (!(event.target instanceof Node) || !element.contains(event.target))
        if (anchor.getAttribute("data-tooltip-follow") === "true") measure();
        else onClose();
    };
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !anchor.contains(event.target) &&
        !element.contains(event.target)
      )
        onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      const restore = element.contains(document.activeElement);
      onClose();
      if (restore && "focus" in anchor)
        (anchor as HTMLElement).focus({ preventScroll: true });
    };
    document.addEventListener("scroll", scroll, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key, true);
    document.fonts.addEventListener("loadingdone", measure);
    window.addEventListener("resize", onClose);
    return () => {
      resize.disconnect();
      document.removeEventListener("scroll", scroll, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key, true);
      document.fonts.removeEventListener("loadingdone", measure);
      window.removeEventListener("resize", onClose);
    };
  }, [anchor, text, lang, onClose]);
  return createPortal(
    <div
      ref={panel}
      id={id}
      role="tooltip"
      popover="manual"
      className="system-tooltip-surface system-tooltip-popup"
      dir={lang === "ar" ? "rtl" : "ltr"}
      style={{ ...position, visibility: position ? "visible" : "hidden" }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") onLeave();
      }}
    >
      <div className="system-tooltip-content" tabIndex={0}>
        <bdi dir="auto">{text}</bdi>
      </div>
    </div>,
    anchor.closest("dialog[open]") || document.body,
  );
}
