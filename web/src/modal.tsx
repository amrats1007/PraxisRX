import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { ActionButton } from "./action-button";
import "./modal.css";
import { DataLoadingIndicator } from "./data-loading-indicator";
import { useAdministrationDesign } from "./administration-design";
import { ResourceLoadingBoundary } from "./resource-loading-boundary";

export interface ModalProps {
  title: string;
  titleIcon?: ReactNode;
  titleBadge?: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  onClose: () => void;
  closeLabel: string;
  id?: string;
  className?: string;
  footer?: ReactNode;
  /** Initial reads owned by the caller; an open dialog stays open on refresh. */
  loading?: boolean;
}

export default function Modal({
  title,
  titleIcon,
  titleBadge,
  subtitle,
  children,
  onClose,
  closeLabel,
  id,
  className,
  footer,
  loading = false,
}: ModalProps) {
  const administrative = useAdministrationDesign();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [ready, setReady] = useState(false);
  const reveal = useCallback(() => setReady(true), []);

  useLayoutEffect(() => {
    if (!ready) return;
    const element = dialog.current!;
    const trigger = document.activeElement;
    element.showModal();
    const close = element.querySelector<HTMLElement>(".modal-close");
    // Leave the form visible until a touch user chooses a field to edit.
    const firstInput = document.documentElement.hasAttribute("data-finger")
      ? undefined
      : Array.from(
          element.querySelectorAll<HTMLElement>(
            'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea, [contenteditable="true"]',
          ),
        ).find(
          (field) =>
            !field.matches(":disabled, [readonly]") &&
            !field.closest("[inert]") &&
            field.tabIndex >= 0 &&
            field.getClientRects().length > 0 &&
            getComputedStyle(field).visibility === "visible",
        );
    (firstInput || close)?.focus({ preventScroll: true });
    return () => {
      element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, [ready]);

  return (
    <ResourceLoadingBoundary
      transitionKey={titleId}
      onReady={reveal}
      loading={loading}
    >
      {!ready && <DataLoadingIndicator />}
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
        {ready && <DataLoadingIndicator embedded />}
        <div className="modal-heading">
          {subtitle ? (
            <div className="modal-title-meta">
              <h2 id={titleId} dir="auto">
                {titleIcon && (
                  <span className="modal-title-icon">{titleIcon}</span>
                )}
                {title}
                {titleBadge && <> {titleBadge}</>}
              </h2>
              <p className="modal-subtitle">{subtitle}</p>
            </div>
          ) : (
            <h2 id={titleId} dir="auto">
              {titleIcon && (
                <span className="modal-title-icon">{titleIcon}</span>
              )}
              {title}
              {titleBadge && <> {titleBadge}</>}
            </h2>
          )}
          <ActionButton
            action="close"
            iconOnly
            type="button"
            className="modal-close"
            aria-label={closeLabel}
            onClick={onClose}
          />
        </div>
        <div className="modal-content" tabIndex={0}>
          {children}
        </div>
        {footer}
      </dialog>
    </ResourceLoadingBoundary>
  );
}
