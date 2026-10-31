import { emptyDataText } from "./i18n";
import { emptyValueProps } from "./empty-value";
import { ClipboardList, FilePenLine } from "lucide-react";
import { parse, type Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import { ClinicalSummaryValue } from "./clinical-summary-value";
import {
  ClinicalSummaryHistory,
  useSummaryHistoryScan,
} from "./clinical-summary-history";
import { currentSummaryRecords } from "./clinical-summary-history-model";
import { EncounterRecordBody } from "./encounter-record-body";
import { diagnosisTypeLabel } from "./diagnosis-display";

export function ClinicalEncounterSummary({ patientId }: { patientId: string }) {
  const { lang } = useApp();
  return (
    <div
      className="clinical-history-summary-row clinical-encounter-summary-row"
      aria-label={
        lang === "ar" ? "التشخيص وخطة العلاج" : "Diagnosis and treatment plan"
      }
    >
      <EncounterSummaryCard kind="diagnosis" patientId={patientId} />
      <EncounterSummaryCard kind="treatment_plan" patientId={patientId} />
    </div>
  );
}

function EncounterSummaryCard({
  kind,
  patientId,
}: {
  kind: "diagnosis" | "treatment_plan";
  patientId: string;
}) {
  const { lang, actor } = useApp();
  const ar = lang === "ar";
  const read = hasPermission(actor, "clinical.read");
  const diagnosis = kind === "diagnosis";
  const title = diagnosis
    ? ar
      ? "التشخيص"
      : "Diagnosis"
    : ar
      ? "خطة العلاج"
      : "Treatment plan";
  const records = useResource<Row[]>(
    read
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&kind=${kind}&limit=25`
      : null,
  );
  const entries = currentSummaryRecords(records.data || [], kind);
  const current = entries[0];
  useSummaryHistoryScan(records, entries.length);
  const body = parse(current?.body) || {};
  const name =
    (ar ? body.diagnosisNameAr : body.diagnosisNameEn) ||
    body.diagnosisNameAr ||
    body.diagnosisNameEn;
  const text = diagnosis
    ? current
      ? [
          diagnosisTypeLabel(body.diagnosisType, ar),
          name || "—",
          body.description || "—",
        ].join(" | ")
      : ""
    : body.instructions;
  const Icon = diagnosis ? ClipboardList : FilePenLine;
  return (
    <section
      className={`clinical-intake-summary-card clinical-encounter-summary-card ${diagnosis ? "clinical-diagnosis-summary" : "clinical-plan-summary"}`}
      aria-label={title}
    >
      <strong>
        <Icon size={16} aria-hidden="true" />
        {title}
      </strong>
      <div>
        {!read ? (
          <p className="muted">
            {ar
              ? "البيانات غير متاحة لهذا الحساب"
              : "Details are not available to this account"}
          </p>
        ) : (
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
              title={
                diagnosis
                  ? ar
                    ? "آخر تشخيص مسجل للمريض"
                    : "Latest recorded diagnosis for this patient"
                  : ar
                    ? "آخر خطة علاج مسجلة للمريض"
                    : "Latest recorded treatment plan for this patient"
              }
              detailsDialog={{
                titleIcon: <Icon size={22} aria-hidden="true" />,
              }}
              details={
                diagnosis && current ? (
                  <dl className="clinical-summary-diagnosis-details">
                    <div>
                      <dt>{ar ? "نوع التشخيص" : "Diagnosis type"}</dt>
                      <dd dir="auto">
                        {diagnosisTypeLabel(body.diagnosisType, ar)}
                      </dd>
                    </div>
                    <div>
                      <dt>{ar ? "التشخيص" : "Recorded diagnosis"}</dt>
                      <dd dir="auto" {...emptyValueProps(name, lang)}>
                        {name || "—"}
                      </dd>
                    </div>
                    <div>
                      <dt>{ar ? "الوصف التفصيلي" : "Detailed description"}</dt>
                      <dd
                        dir="auto"
                        {...emptyValueProps(body.description, lang)}
                      >
                        {body.description || "—"}
                      </dd>
                    </div>
                  </dl>
                ) : undefined
              }
              text={
                text ||
                emptyDataText(
                  ar,
                  diagnosis
                    ? "clinicalPatientDiagnosis"
                    : "clinicalPatientTreatmentPlan",
                )
              }
              actions={
                <ClinicalSummaryHistory
                  titleIcon={<Icon size={22} aria-hidden="true" />}
                  label={
                    diagnosis
                      ? ar
                        ? "كل التشخيصات"
                        : "All diagnoses"
                      : ar
                        ? "كل خطط العلاج"
                        : "All treatment plans"
                  }
                  entries={entries}
                  resource={records}
                  dateOf={(record) => record.createdAt || ""}
                  renderEntry={(record) =>
                    diagnosis ? (
                      <EncounterRecordBody record={record} />
                    ) : (
                      <p className="preserve-lines">
                        {parse(record.body)?.instructions || "—"}
                      </p>
                    )
                  }
                />
              }
            />
          </State>
        )}
      </div>
    </section>
  );
}
