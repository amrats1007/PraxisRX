import { Fragment } from "react";
import type { Row } from "../shared/api";
import { PatientAppointmentDetails } from "./patient-appointment-details";
import { Empty, State, useApp, useResource } from "../shared/ui";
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
  const visits = useResource<{ items: Row[]; counts: { all: number } }>(
    !receptionAccessPending
      ? `/staff/patient-visit-history?context=directory&patientId=${encodeURIComponent(patientId)}&limit=100`
      : null,
    "all",
  );
  const items = visits.data?.items || [];
  const details = usePatientVisitDetails(
    items.filter((item) => item.kind === "visit"),
  );
  return (
    <div className="patient-directory-visits">
      <State
        resource={{
          loading: visits.loading,
          error: visits.error,
          errorCode: visits.errorCode,
          reload: visits.reload,
        }}
      >
        {items.length ? (
          <div
            className="patient-directory-visit-list"
            role="region"
            aria-label={lang === "ar" ? "الزيارات" : "Visits"}
            tabIndex={0}
          >
            {items.map((visit, index) => (
              <Fragment key={`${visit.kind}:${visit.id}`}>
                {index > 0 && (
                  <hr className="patient-directory-visit-separator" />
                )}
                {visit.kind === "appointment" ? (
                  <PatientAppointmentDetails
                    appointment={visit}
                    clinic={clinic}
                  />
                ) : (
                  <PatientVisitDetails
                    visit={visit}
                    clinic={clinic}
                    singleColumnBelow={560}
                    {...details}
                  />
                )}
              </Fragment>
            ))}
          </div>
        ) : (
          <Empty context="patientVisits" />
        )}
      </State>
    </div>
  );
}
