import { Pill } from "lucide-react";
import { parse, type Row } from "../shared/api";
import { emptyDataText } from "../shared/i18n";
import { State, useApp, useResource } from "../shared/ui";
import { ClinicalSummaryValue } from "./clinical-summary-value";
import { useSummaryHistoryScan } from "./clinical-summary-history";
import { currentSummaryRecords } from "./clinical-summary-history-model";
import { PatientRecordBody } from "../patients/patient-record-card";
import { fileDate } from "../patients/patient-file-date";
import { medicineName } from "../prescriptions/prescription-labels";

/** The patient's latest prescription, beside the encounter summary. */
export function ClinicalPrescriptionSummary({
  patientId,
}: {
  patientId: string;
}) {
  const { lang } = useApp();
  return (
    <div
      className="clinical-history-summary-row clinical-prescription-summary-row"
      aria-label={lang === "ar" ? "الروشتة" : "Prescription"}
    >
      <LatestPrescriptionCard patientId={patientId} />
    </div>
  );
}

function LatestPrescriptionCard({ patientId }: { patientId: string }) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const title = ar ? "الروشتة" : "Prescription";
  const records = useResource<Row[]>(
    `/staff/records?patientId=${encodeURIComponent(patientId)}&kind=prescription&limit=25`,
  );
  const entries = currentSummaryRecords(records.data || [], "prescription");
  const current = entries[0];
  useSummaryHistoryScan(records, entries.length);
  const medicines: Row[] = parse(current?.body)?.medicines || [];
  const names = medicines
    .map((medicine) => medicineName(medicine, lang))
    .filter(Boolean);
  const text = current
    ? [
        fileDate(current.createdAt, lang),
        names.join(" · ") || (ar ? "بدون أدوية" : "No medicines"),
      ].join(" · ")
    : emptyDataText(ar, "clinicalPatientPrescription");
  return (
    <section
      className="clinical-intake-summary-card clinical-prescription-summary"
      aria-label={title}
    >
      <strong>
        <Pill size={16} aria-hidden="true" />
        {title}
      </strong>
      <div>
        <State
          resource={{
            ...records,
            loading:
              records.loading ||
              (!current && records.hasMore && !records.error),
            hasMore: false,
          }}
        >
          <ClinicalSummaryValue
            hasData={!!current}
            forceDetails={!!current}
            title={
              ar
                ? "آخر روشتة مسجلة للمريض"
                : "Latest Recorded Prescription for This Patient"
            }
            detailsDialog={{
              subtitle: current ? fileDate(current.createdAt, lang) : undefined,
            }}
            details={current ? <PatientRecordBody record={current} /> : undefined}
            text={text}
          />
        </State>
      </div>
    </section>
  );
}
