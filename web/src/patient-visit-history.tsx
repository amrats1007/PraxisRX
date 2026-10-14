import { type Row } from "./api";
import { Badge, Card, State, date, useApp, useResource } from "./ui";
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
          title={date(visit.arrivedAt || visit.createdAt, lang)}
          aside={<Badge>{receptionLabel(visit.status, lang)}</Badge>}
        >
          <p>{visit.chiefComplaint}</p>
          <p className="muted">
            {ar
              ? "الزيارة محفوظة لهوية الطفل الأصلية"
              : "This visit retains its original child identity"}
          </p>
          <button
            onClick={() => onVisit(visit)}
            disabled={receptionAccessPending}
          >
            {ar ? "فتح الزيارة" : "Open visit"}
          </button>
        </Card>
      ))}
      {visits.data?.length === 0 && (
        <p className="callout">
          {ar ? "لا توجد زيارات محفوظة" : "No saved visits"}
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
