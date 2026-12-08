import { emptyDataText } from "../shared/i18n";
import { emptyValueProps } from "../shared/empty-value";
import { ClipboardList, FilePenLine } from "lucide-react";
import { parse, type Row } from "../shared/api";
import { State, useApp, useResource } from "../shared/ui";
import { hasPermission } from "../workspaces/workspace-model";
import { ClinicalSummaryValue } from "./clinical-summary-value";
import { useSummaryHistoryScan } from "./clinical-summary-history";
import { currentSummaryRecords } from "./clinical-summary-history-model";
import { diagnosisTypeLabel } from "../diagnoses/diagnosis-display";
import { PlanDocumentView } from "../treatment-plans/plan-document-editor";

export function ClinicalEncounterSummary({
  patientId,
  complaint = false,
  fillPlan = false,
}: {
  patientId: string;
  /** Show the diagnosis visit's chief complaint with the diagnosis. */
  complaint?: boolean;
  /** The plan card is stretched by its layout: wrap its text to fill it. */
  fillPlan?: boolean;
}) {
  const { lang } = useApp();
  return (
    <div
      className="clinical-history-summary-row clinical-encounter-summary-row"
      aria-label={
        lang === "ar" ? "التشخيص وخطة العلاج" : "Diagnosis and Treatment Plan"
      }
    >
      <EncounterSummaryCard
        kind="diagnosis"
        patientId={patientId}
        complaint={complaint}
      />
      <EncounterSummaryCard
        kind="treatment_plan"
        patientId={patientId}
        fill={fillPlan}
      />
    </div>
  );
}

function EncounterSummaryCard({
  kind,
  patientId,
  complaint = false,
  fill = false,
}: {
  kind: "diagnosis" | "treatment_plan";
  patientId: string;
  complaint?: boolean;
  fill?: boolean;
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
      : "Treatment Plan";
  const records = useResource<Row[]>(
    read
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&kind=${kind}&limit=25`
      : null,
  );
  const entries = currentSummaryRecords(records.data || [], kind);
  const current = entries[0];
  useSummaryHistoryScan(records, entries.length);
  const body = parse(current?.body) || {};
  const planDocument = diagnosis ? undefined : body.document;
  const visitId = complaint && diagnosis ? String(current?.visitId || "") : "";
  const visit = useResource<Row[]>(
    visitId
      ? `/staff/visits?id=${encodeURIComponent(visitId)}&patientId=${encodeURIComponent(patientId)}`
      : null,
  );
  const chiefComplaint = String(
    visit.data?.find((row) => row.id === visitId)?.chiefComplaint ?? "",
  ).trim();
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
        ].join(" · ")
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
                (!current && records.hasMore && !records.error) ||
                (!!visitId && visit.loading),
              hasMore: false,
            }}
          >
            <ClinicalSummaryValue
              fill={fill}
              forceDetails={!!(chiefComplaint || planDocument)}
              hasData={
                diagnosis ? !!current : !!String(body.instructions ?? "").trim()
              }
              title={
                diagnosis
                  ? ar
                    ? "آخر تشخيص مسجل للمريض"
                    : "Latest Recorded Diagnosis for This Patient"
                  : ar
                    ? "آخر خطة علاج مسجلة للمريض"
                    : "Latest recorded treatment plan for this patient"
              }
              detailsDialog={{}}
              details={
                diagnosis && current ? (
                  <dl className="clinical-summary-diagnosis-details">
                    {complaint && (
                      <div>
                        <dt>{ar ? "الشكوى الرئيسية" : "Chief Complaint"}</dt>
                        <dd
                          dir="auto"
                          {...emptyValueProps(chiefComplaint, lang)}
                        >
                          {chiefComplaint || "—"}
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt>{ar ? "نوع التشخيص" : "Diagnosis Type"}</dt>
                      <dd dir="auto">
                        {diagnosisTypeLabel(body.diagnosisType, ar)}
                      </dd>
                    </div>
                    <div>
                      <dt>{ar ? "التشخيص" : "Recorded Diagnosis"}</dt>
                      <dd dir="auto" {...emptyValueProps(name, lang)}>
                        {name || "—"}
                      </dd>
                    </div>
                    <div>
                      <dt>{ar ? "الوصف التفصيلي" : "Detailed Description"}</dt>
                      <dd
                        dir="auto"
                        {...emptyValueProps(body.description, lang)}
                      >
                        {body.description || "—"}
                      </dd>
                    </div>
                  </dl>
                ) : planDocument ? (
                  <PlanDocumentView value={planDocument} />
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
            />
          </State>
        )}
      </div>
    </section>
  );
}
