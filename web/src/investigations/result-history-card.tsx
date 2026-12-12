import type { ReactNode } from "react";
import { ChevronDown, FileText, FlaskConical } from "lucide-react";

export function resultStatusLabel(status: string, ar: boolean) {
  const labels: Record<string, [string, string]> = {
    ordered: ["بانتظار النتيجة", "Awaiting Result"],
    resulted: ["نتيجة محفوظة", "Saved Result"],
    captured: ["نتيجة محفوظة", "Saved Result"],
    cancelled: ["ملغى", "Cancelled"],
    superseded: ["نتيجة سابقة لها تصحيح", "Previous Result with a Correction"],
  };
  return labels[status]?.[ar ? 0 : 1] || status;
}

export function ResultHistoryCard({
  title,
  status,
  meta,
  children,
  external = false,
  defaultOpen = false,
  compact = true,
  clinical = false,
  visitSymbol,
  headingActions,
}: {
  title: ReactNode;
  status?: string;
  meta: ReactNode;
  children: ReactNode;
  external?: boolean;
  defaultOpen?: boolean;
  compact?: boolean;
  clinical?: boolean;
  visitSymbol?: ">" | "<";
  headingActions?: ReactNode;
}) {
  if (!compact)
    return (
      <article className={clinical ? "card clinical-external-result" : "card"}>
        {clinical ? (
          <header className="clinical-external-result-heading">
            <span className="clinical-investigations-icon">
              <FileText size={21} aria-hidden="true" />
            </span>
            <div>
              <h4>{title}</h4>
              {meta && <p>{meta}</p>}
            </div>
            {status && (
              <span className="clinical-investigation-status">{status}</span>
            )}
          </header>
        ) : (
          <>
            <h4>{title}</h4>
            <p>
              {status && <>{status} · </>}
              {meta}
            </p>
          </>
        )}
        {children}
      </article>
    );
  const Icon = external ? FileText : FlaskConical;
  return (
    <article
      className={`visit-result-card${external ? " external-result-card" : ""}${clinical ? " clinical-external-result" : ""}`}
    >
      <details className="visit-result-details" open={defaultOpen}>
        <summary
          className="visit-result-heading"
          onClick={(event) => {
            if ((event.target as Element).closest("button"))
              event.preventDefault();
          }}
        >
          {visitSymbol ? (
            <bdi className="visit-result-symbol" dir="ltr" aria-hidden="true">
              {visitSymbol}
            </bdi>
          ) : (
            <span className="visit-result-icon">
              <Icon size={20} aria-hidden="true" />
            </span>
          )}
          <span className="visit-result-name">
            <h4>{title}</h4>
            <span className="visit-results-meta">{meta}</span>
          </span>
          {status && <span className="visit-result-status">{status}</span>}
          {headingActions}
          <ChevronDown
            className="visit-result-chevron"
            size={18}
            aria-hidden="true"
          />
        </summary>
        <div className="visit-result-content">{children}</div>
      </details>
    </article>
  );
}
