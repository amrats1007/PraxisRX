import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ModalProps } from "../shared/modal";
import { ClinicalDetailsModal } from "./clinical-details-modal";
import { useApp } from "../shared/ui";
import { emptyValueProps } from "../shared/empty-value";

/** Whether wrapping content (text or chips) takes more than one line. */
function spansLines(node: HTMLElement) {
  const chips = Array.from(
    node.querySelectorAll<HTMLElement>(".reception-pill"),
  );
  const style = getComputedStyle(node);
  const line = chips.length
    ? Math.max(...chips.map((chip) => chip.getBoundingClientRect().height))
    : parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4;
  const range = document.createRange();
  range.selectNodeContents(node);
  const height = range.getBoundingClientRect().height;
  return line > 0 && height > line * 1.5;
}

/** Keep overview content to one line; the saved text is never shortened. */
export function ClinicalSummaryValue({
  text,
  hasData,
  title,
  children,
  details,
  forceDetails = false,
  detailsLabel,
  detailsDialog,
  actions,
  fill = false,
}: {
  text: string;
  /** Action availability comes from source data and access, never translated text. */
  hasData: boolean;
  title: string;
  children?: ReactNode;
  details?: ReactNode;
  forceDetails?: boolean;
  detailsLabel?: string;
  detailsDialog?: Partial<Pick<ModalProps, "subtitle" | "className">> & {
    closeAction?: boolean;
  };
  actions?: ReactNode;
  /** Wrap over as many whole lines as the stretched card holds, ending in
      "…" (the layout sets the card's height, not the text). */
  fill?: boolean;
}) {
  const { lang } = useApp();
  const preview = useRef<HTMLParagraphElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [opened, setOpened] = useState(false);
  const id = useId();
  const empty = !hasData;
  const showDetails = hasData && (forceDetails || overflow);
  useLayoutEffect(() => {
    if (!hasData) setOpened(false);
  }, [hasData]);
  useLayoutEffect(() => {
    const node = preview.current!;
    const container = node.parentElement!;
    let active = true;
    const measure = () => {
      if (!active) return;
      // Touch screens show the whole text over several lines (touch-clinical.css);
      // there, more than one line is what one line would have cut off.
      const style = getComputedStyle(node);
      if (fill) {
        const line = parseFloat(style.lineHeight) || 20;
        node.style.setProperty(
          "--summary-fill-lines",
          String(Math.max(1, Math.floor((container.clientHeight + 1) / line))),
        );
        setOverflow(
          node.scrollHeight > node.clientHeight + 1 ||
            node.scrollWidth > node.clientWidth + 1,
        );
        return;
      }
      const wraps = style.whiteSpace !== "nowrap";
      setOverflow(
        (wraps ? spansLines(node) : node.scrollWidth > node.clientWidth + 1) ||
          /[\r\n]/.test(text.trim()),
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
  }, [text, children, fill]);
  return (
    <div className="clinical-summary-value">
      <p
        ref={preview}
        className="clinical-summary-preview"
        data-fill={fill || undefined}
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
      {opened && hasData && (
        <ClinicalDetailsModal
          id={id}
          title={title}
          subtitle={
            detailsDialog?.subtitle ||
            (lang === "ar"
              ? "التفاصيل الكاملة المسجلة"
              : "Full recorded details")
          }
          closeLabel={lang === "ar" ? "إغلاق" : "Close"}
          className={detailsDialog?.className}
          onClose={() => setOpened(false)}
          closeAction={detailsDialog?.closeAction}
        >
          {details || (
            <p
              className="clinical-summary-full-text"
              dir="auto"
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
