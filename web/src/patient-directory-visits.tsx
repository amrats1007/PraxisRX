import type { Row } from "./api";
import { Badge, Rows, State, date, useApp, useResource } from "./ui";
import { receptionLabel } from "./reception-model";
import { ReceptionPagination } from "./reception-pagination";

export function PatientDirectoryVisits({
  patientId,
  clinic,
}: {
  patientId: string;
  clinic: Row;
}) {
  const { lang, t, receptionAccessPending } = useApp();
  const visits = useResource<Row[]>(
    !receptionAccessPending
      ? `/staff/visits?patientId=${encodeURIComponent(patientId)}&limit=10`
      : null,
    "page",
  );
  return (
    <div className="patient-directory-visits">
      <State
        resource={{
          loading: visits.loading,
          error: visits.error,
          reload: visits.reload,
        }}
      >
        <Rows
          scrollLabel={
            lang === "ar"
              ? "الزيارات السابقة، قابلة للتمرير الأفقي"
              : "Previous visits, scroll horizontally for more columns"
          }
          rows={visits.data || []}
          columns={[
            {
              key: "arrivedAt",
              title: t("date"),
              render: (row) => date(row.arrivedAt || row.createdAt, lang),
            },
            {
              key: "visitType",
              title: lang === "ar" ? "نوع الزيارة" : "Visit type",
              render: (row) =>
                (clinic.visitTypes || []).find(
                  (type: Row) => type.id === row.visitType,
                )?.[lang === "ar" ? "nameAr" : "nameEn"] ||
                row.visitType ||
                "—",
            },
            {
              key: "status",
              title: t("status"),
              render: (row) => (
                <Badge>{receptionLabel(row.status, lang)}</Badge>
              ),
            },
            {
              key: "chiefComplaint",
              title: lang === "ar" ? "الشكوى" : "Complaint",
            },
          ]}
        />
      </State>
      {!visits.error && (
        <ReceptionPagination
          page={visits.page}
          hasPrevious={visits.hasPrevious}
          hasMore={visits.hasMore}
          loading={visits.fetching}
          onPrevious={visits.previousPage}
          onNext={visits.loadMore}
        />
      )}
    </div>
  );
}
