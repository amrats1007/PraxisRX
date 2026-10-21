import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import "./modal.css";
import { DataLoadingIndicator } from "./data-loading-indicator";

export interface ModalProps {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  onClose: () => void;
  closeLabel: string;
  id?: string;
  className?: string;
  footer?: ReactNode;
}

export default function Modal({
  title,
  subtitle,
  children,
  onClose,
  closeLabel,
  id,
  className,
  footer,
}: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const element = dialog.current!;
    const trigger = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      id={id}
      className={className ? `app-modal ${className}` : "app-modal"}
      aria-modal="true"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const focusable = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]',
          ),
        ).filter((element) => element.getClientRects().length > 0);
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
    >
      <div className="modal-heading">
        {subtitle ? (
          <div className="modal-title-meta">
            <h2 id={titleId} dir="auto">
              {title}
            </h2>
            <p className="modal-subtitle">{subtitle}</p>
          </div>
        ) : (
          <h2 id={titleId} dir="auto">
            {title}
          </h2>
        )}
        <button
          type="button"
          className="modal-close"
          aria-label={closeLabel}
          onClick={onClose}
          autoFocus
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <div className="modal-content" tabIndex={0}>
        <DataLoadingIndicator embedded />
        {children}
      </div>
      {footer}
    </dialog>
  );
}
