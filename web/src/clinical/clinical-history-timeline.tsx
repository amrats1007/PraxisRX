import type { ReactNode } from "react";
import { CalendarDays } from "lucide-react";
import { fileDate } from "../patients/patient-file-date";
import { useApp } from "../shared/ui";
import "./clinical-history-timeline.css";

export function ClinicalHistoryTimeline({ children }: { children: ReactNode }) {
  const { lang } = useApp();
  return (
    <ol
      className="clinical-history-visits clinical-history-timeline"
      role="list"
      aria-label={lang === "ar" ? "التسلسل الزمني للزيارات" : "Visit Timeline"}
    >
      {children}
    </ol>
  );
}

export function ClinicalHistoryTimelineEntry({
  date,
  visitId,
  status,
  children,
}: {
  date: string;
  visitId?: string;
  status?: string;
  children: ReactNode;
}) {
  const { lang } = useApp();
  return (
    <li className="clinical-history-timeline-entry" data-visit-id={visitId}>
      <header className="clinical-history-timeline-heading">
        <h4 className="clinical-history-date">
          <CalendarDays size={18} aria-hidden="true" />
          <time dateTime={date || undefined} dir="ltr">
            {fileDate(date, lang)}
          </time>
        </h4>
        {status && <span className="file-history-lifecycle">{status}</span>}
      </header>
      {children}
    </li>
  );
}
