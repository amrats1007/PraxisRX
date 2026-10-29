import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

import { ActionButton } from "./action-button";
import "./modal.css";
import { DataLoadingIndicator } from "./data-loading-indicator";
import { useAdministrationDesign } from "./administration-design";

export interface ModalProps {
  title: string;
  titleIcon?: ReactNode;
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
  titleIcon,
  subtitle,
  children,
  onClose,
  closeLabel,
  id,
  className,
  footer,
}: ModalProps) {
  const administrative = useAdministrationDesign();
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
      className={`app-modal${administrative ? " admin-modal" : ""}${className ? ` ${className}` : ""}`}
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
      <DataLoadingIndicator embedded />
      <div className="modal-heading">
        {subtitle ? (
          <div className="modal-title-meta">
            <h2 id={titleId} dir="auto">
              {titleIcon && (
                <span className="modal-title-icon">{titleIcon}</span>
              )}
              {title}
            </h2>
            <p className="modal-subtitle">{subtitle}</p>
          </div>
        ) : (
          <h2 id={titleId} dir="auto">
            {titleIcon && <span className="modal-title-icon">{titleIcon}</span>}
            {title}
          </h2>
        )}
        <ActionButton
          action="close"
          iconOnly
          type="button"
          className="modal-close"
          aria-label={closeLabel}
          onClick={onClose}
          autoFocus
        />
      </div>
      <div className="modal-content" tabIndex={0}>
        {children}
      </div>
      {footer}
    </dialog>
  );
}
