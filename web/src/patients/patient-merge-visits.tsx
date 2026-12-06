import { useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { Row } from "../shared/api";
import { More, State, useApp, useResource } from "../shared/ui";
import { emptyDataText } from "../shared/i18n";
import {
  PatientVisitDetails,
  usePatientVisitDetails,
} from "./patient-visit-details";
import { PatientAppointmentDetails } from "./patient-appointment-details";

export function MergeLinkedVisits({
  sourceId,
  targetId,
  active,
}: {
  sourceId: string;
  targetId: string;
  active: boolean;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const [expanded, setExpanded] = useState(false);
  const visits = useResource<Row[]>(
    active
      ? `/staff/patients/${encodeURIComponent(sourceId)}/merge-visits?targetId=${encodeURIComponent(targetId)}&limit=25`
      : null,
  );
  const lastRows = useRef<Row[]>([]);
  if (visits.data) lastRows.current = visits.data;
  const rows = visits.data || lastRows.current;
  return (
    <details
      className="merge-linked-visits merge-card"
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary className="merge-section-heading">
        <div>
          <h2 id="merge-linked-visits-title">
            {ar ? "الزيارات المرتبطة بالملفين" : "Visits Linked to Both Files"}
          </h2>
          <p>
            {ar
              ? "الحجوزات والزيارات المسجلة، مع حفظ مرجع كل ملف أصلي"
              : "Bookings and registered visits, retaining each original file reference"}
          </p>
        </div>
        <ChevronDown
          className="merge-visits-chevron"
          size={20}
          aria-hidden="true"
        />
      </summary>
      {expanded && (
        <>
          {active && (
            <State resource={{ ...visits, hasMore: false }}>{null}</State>
          )}
          {active && !visits.loading && !visits.error && !rows.length && (
            <div data-empty-state="true" className="merge-visits-empty">
              {emptyDataText(ar, "patientMergeVisits")}
            </div>
          )}
          <MergeVisitList rows={rows} />
          {active && (
            <More
              resource={visits}
              label={ar ? "تحميل زيارات أخرى" : "Load More Visits"}
            />
          )}
        </>
      )}
    </details>
  );
}

function MergeVisitList({ rows }: { rows: Row[] }) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const details = usePatientVisitDetails(rows);
  if (!rows.length) return null;
  return (
    <div className="merge-visit-list patient-directory-visits">
      {(["source", "target"] as const).map((side) => (
        <section
          className="merge-visit-column"
          data-side={side}
          key={side}
          aria-label={
            side === "source"
              ? ar
                ? "زيارات الملف المصدر"
                : "Source File Visits"
              : ar
                ? "زيارات الملف المرجعي"
                : "Reference File Visits"
          }
        >
          <div className="merge-visit-column-items">
            {rows
              .filter((row) => row.side === side)
              .map((row) => {
                const booking = row.kind === "booking";
                return (
                  <article
                    key={`${row.kind}:${row.id}`}
                    className="merge-visit-card"
                    data-linked-id={row.id}
                    data-kind={row.kind}
                    data-side={row.side}
                  >
                    {booking ? (
                      <PatientAppointmentDetails
                        appointment={row}
                        clinic={{
                          visitTypes: [
                            {
                              id: row.visitType,
                              nameAr: row.visitTypeNameAr,
                              nameEn: row.visitTypeNameEn,
                            },
                          ],
                        }}
                        singleColumnBelow={560}
                      />
                    ) : (
                      <PatientVisitDetails
                        visit={row}
                        singleColumnBelow={560}
                        clinic={{
                          visitTypes: [
                            {
                              id: row.visitType,
                              nameAr: row.visitTypeNameAr,
                              nameEn: row.visitTypeNameEn,
                            },
                          ],
                        }}
                        {...details}
                      />
                    )}
                  </article>
                );
              })}
            {!rows.some((row) => row.side === side) && (
              <p className="merge-visits-empty" data-empty-state="true">
                {ar
                  ? "لا توجد زيارات معروضة لهذا الملف."
                  : "No visits currently shown for this file."}
              </p>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
