import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, X } from "lucide-react";
import { useApp } from "./ui";
import "./toast.css";

export function Toast({
  message,
  error,
  onClose,
}: {
  message: string;
  error: boolean;
  onClose: () => void;
}) {
  const { lang } = useApp();
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const update = () => {
      const dialogs = Array.from(
        document.querySelectorAll<HTMLDialogElement>("dialog[open]"),
      );
      // Keep live announcements in the active modal's accessible subtree.
      // The popover top layer still positions the toast against the viewport.
      setTarget(dialogs.at(-1) || document.body);
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element || typeof element.showPopover !== "function") return;
    element.showPopover();
    return () => {
      if (element.matches(":popover-open")) element.hidePopover();
    };
  }, [target, message, error]);
  return (
    target &&
    createPortal(
      <div
        ref={panel}
        popover="manual"
        className={"toast " + (error ? "error" : "")}
        role={error ? "alert" : "status"}
      >
        {error ? (
          <AlertCircle size={20} aria-hidden="true" />
        ) : (
          <Check size={20} aria-hidden="true" />
        )}
        <span>{message}</span>
        <button
          type="button"
          className="toast-close"
          aria-label={lang === "ar" ? "إغلاق الرسالة" : "Dismiss notification"}
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>,
      target,
    )
  );
}
