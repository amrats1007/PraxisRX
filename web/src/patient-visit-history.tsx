import { ActionButton } from "./action-button";
import { emptyDataText } from "./i18n";
import { type Row } from "./api";
import { Badge, Card, State, useApp, useResource } from "./ui";
import { fileDate } from "./patient-file-date";
import { visitDateValue } from "./visit-date";
import { hasPermission } from "./workspace-model";
import { receptionLabel } from "./reception-model";
export function PatientVisitHistory({
  patientId,
  onVisit,
}: {
  patientId: string;
  onVisit: (visit: Row) => void;
}) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar",
    can = hasPermission(actor, "clinical.read");
  const visits = useResource<Row[]>(
    can && !receptionAccessPending
      ? `/staff/visits?patientId=${encodeURIComponent(patientId)}&limit=25`
      : null,
  );
  if (!can) return null;
  return (
    <State resource={visits}>
      {(visits.data || []).map((visit) => (
        <Card
          key={visit.id}
          title={fileDate(visitDateValue(visit), lang)}
          aside={<Badge>{receptionLabel(visit.status, lang)}</Badge>}
        >
          <p>{visit.chiefComplaint}</p>
          <p className="muted">
            {ar
              ? "الزيارة محفوظة لهوية المريض الأصلية"
              : "This visit retains its original patient identity"}
          </p>
          <ActionButton
            action="open"
            onClick={() => onVisit(visit)}
            disabled={receptionAccessPending}
          >
            {ar ? "فتح الزيارة" : "Open visit"}
          </ActionButton>
        </Card>
      ))}
      {visits.data?.length === 0 && (
        <p data-empty-state="true" className="callout">
          {emptyDataText(ar, "patientVisits")}
        </p>
      )}
      {visits.hasMore && (
        <button disabled={visits.loadingMore} onClick={visits.loadMore}>
          {ar ? "تحميل زيارات أقدم" : "Load older visits"}
        </button>
      )}
    </State>
  );
}
