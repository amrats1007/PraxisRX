import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check } from "lucide-react";
import "./toast.css";

export function Toast({ message, error }: { message: string; error: boolean }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const update = () => {
      const dialogs = Array.from(
        document.querySelectorAll<HTMLDialogElement>("dialog[open]"),
      );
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
  return (
    target &&
    createPortal(
      <div
        className={"toast " + (error ? "error" : "")}
        role={error ? "alert" : "status"}
      >
        {error ? (
          <AlertCircle size={20} aria-hidden="true" />
        ) : (
          <Check size={20} aria-hidden="true" />
        )}
        <span>{message}</span>
      </div>,
      target,
    )
  );
}
