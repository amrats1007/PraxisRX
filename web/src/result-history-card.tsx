import type { ReactNode } from "react";
import { ChevronDown, FileText, FlaskConical } from "lucide-react";

export function resultStatusLabel(status: string, ar: boolean) {
  const labels: Record<string, [string, string]> = {
    ordered: ["بانتظار النتيجة", "Awaiting result"],
    resulted: ["بانتظار مراجعة الطبيب", "Awaiting doctor review"],
    result_received: ["بانتظار مراجعة الطبيب", "Awaiting doctor review"],
    captured: ["بانتظار مراجعة الطبيب", "Awaiting doctor review"],
    reviewed: ["معتمدة من الطبيب", "Reviewed by doctor"],
    reviewed_signed: ["معتمدة من الطبيب", "Reviewed by doctor"],
    cancelled: ["ملغى", "Cancelled"],
    superseded: ["نتيجة سابقة لها تصحيح", "Previous result with a correction"],
  };
  return labels[status]?.[ar ? 0 : 1] || status;
}

export function ResultHistoryCard({
  title,
  status,
  meta,
  children,
  reviewed = false,
  external = false,
  defaultOpen = false,
  compact = true,
}: {
  title: string;
  status: string;
  meta: ReactNode;
  children: ReactNode;
  reviewed?: boolean;
  external?: boolean;
  defaultOpen?: boolean;
  compact?: boolean;
}) {
  if (!compact)
    return (
      <article className="card">
        <h4>{title}</h4>
        <p>
          {status} · {meta}
        </p>
        {children}
      </article>
    );
  const Icon = external ? FileText : FlaskConical;
  return (
    <article className="visit-result-card">
      <details className="visit-result-details" open={defaultOpen}>
        <summary className="visit-result-heading">
          <span className="visit-result-icon">
            <Icon size={20} aria-hidden="true" />
          </span>
          <span className="visit-result-name">
            <h4>{title}</h4>
            <span className="visit-results-meta">{meta}</span>
          </span>
          <span
            className={"visit-result-status" + (reviewed ? " reviewed" : "")}
          >
            {status}
          </span>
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
