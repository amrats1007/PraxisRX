import { Fragment } from "react";
import type { Row } from "./api";
import { Empty, State, useApp, useResource } from "./ui";
import { ReceptionPagination } from "./reception-pagination";
import {
  PatientVisitDetails,
  usePatientVisitDetails,
} from "./patient-visit-details";

export function PatientDirectoryVisits({
  patientId,
  clinic,
}: {
  patientId: string;
  clinic: Row;
}) {
  const { lang, receptionAccessPending } = useApp();
  const visits = useResource<Row[]>(
    !receptionAccessPending
      ? `/staff/visits?patientId=${encodeURIComponent(patientId)}&limit=10`
      : null,
    "page",
  );
  const details = usePatientVisitDetails(visits.data || []);
  return (
    <div className="patient-directory-visits">
      <State
        resource={{
          loading: visits.loading,
          error: visits.error,
          reload: visits.reload,
        }}
      >
        {visits.data?.length ? (
          <div
            className="patient-directory-visit-list"
            role="region"
            aria-label={lang === "ar" ? "الزيارات السابقة" : "Previous visits"}
            tabIndex={0}
          >
            {visits.data.map((visit, index) => (
              <Fragment key={visit.id}>
                {index > 0 && (
                  <hr className="patient-directory-visit-separator" />
                )}
                <PatientVisitDetails
                  visit={visit}
                  clinic={clinic}
                  {...details}
                />
              </Fragment>
            ))}
          </div>
        ) : (
          <Empty context="patientVisits" />
        )}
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
