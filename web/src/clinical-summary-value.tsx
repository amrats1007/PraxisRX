import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ModalProps } from "./modal";
import { ClinicalDetailsModal } from "./clinical-details-modal";
import { useApp } from "./ui";
import { isEmptyDataText } from "./i18n";
import { emptyValueProps } from "./empty-value";

/** Keep overview content to one line; the saved text is never shortened. */
export function ClinicalSummaryValue({
  text,
  title,
  children,
  details,
  forceDetails = false,
  detailsLabel,
  detailsDialog,
  actions,
}: {
  text: string;
  title: string;
  children?: ReactNode;
  details?: ReactNode;
  forceDetails?: boolean;
  detailsLabel?: string;
  detailsDialog?: Pick<
    ModalProps,
    "titleIcon" | "titleBadge" | "subtitle" | "className"
  > & {
    closeAction?: boolean;
  };
  actions?: ReactNode;
}) {
  const { lang } = useApp();
  const preview = useRef<HTMLParagraphElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [opened, setOpened] = useState(false);
  const id = useId();
  const empty = !children && isEmptyDataText(text);
  const showDetails = !empty && (forceDetails || overflow);
  useLayoutEffect(() => {
    const node = preview.current!;
    const container = node.parentElement!;
    let active = true;
    const measure = () => {
      if (active)
        setOverflow(
          node.scrollWidth > node.clientWidth + 1 || /[\r\n]/.test(text.trim()),
        );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(node);
    void document.fonts?.ready.then(measure);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [text, children]);
  return (
    <div className="clinical-summary-value">
      <p
        ref={preview}
        className="clinical-summary-preview"
        data-empty-state={empty ? "compact" : undefined}
        dir={children ? undefined : "auto"}
        {...(!children ? emptyValueProps(text, lang) : {})}
      >
        {children || text}
      </p>
      {(showDetails || actions) && (
        <div className="clinical-summary-actions">
          {showDetails && (
            <button
              type="button"
              className="clinical-overview-link clinical-summary-view"
              aria-haspopup="dialog"
              aria-expanded={opened}
              aria-controls={opened ? id : undefined}
              onClick={(event) => {
                // Safari does not focus a button on a pointer click by default.
                // Establish the trigger before Modal captures the return target.
                event.currentTarget.focus({ preventScroll: true });
                setOpened(true);
              }}
            >
              {detailsLabel || (lang === "ar" ? "عرض" : "View")}
            </button>
          )}
          {actions}
        </div>
      )}
      {opened && (
        <ClinicalDetailsModal
          id={id}
          title={title}
          titleIcon={detailsDialog?.titleIcon}
          titleBadge={detailsDialog?.titleBadge}
          subtitle={detailsDialog?.subtitle}
          closeLabel={lang === "ar" ? "إغلاق" : "Close"}
          className={detailsDialog?.className}
          onClose={() => setOpened(false)}
          closeAction={detailsDialog?.closeAction}
        >
          {details || (
            <p
              className="clinical-summary-full-text"
              dir="auto"
              data-empty-state={isEmptyDataText(text) || undefined}
              {...emptyValueProps(text, lang)}
            >
              {text}
            </p>
          )}
        </ClinicalDetailsModal>
      )}
    </div>
  );
}
