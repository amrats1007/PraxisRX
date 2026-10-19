import { ClipboardList, FilePenLine } from "lucide-react";
import { parse, type Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";

export function ClinicalEncounterSummary({
  patientId,
  visitId,
}: {
  patientId: string;
  visitId?: string;
}) {
  const { lang } = useApp();
  return (
    <div
      className="clinical-history-summary-row clinical-encounter-summary-row"
      aria-label={
        lang === "ar" ? "التشخيص وخطة العلاج" : "Diagnosis and treatment plan"
      }
    >
      <EncounterSummaryCard
        kind="diagnosis"
        patientId={patientId}
        visitId={visitId}
      />
      <EncounterSummaryCard
        kind="treatment_plan"
        patientId={patientId}
        visitId={visitId}
      />
    </div>
  );
}

function EncounterSummaryCard({
  kind,
  patientId,
  visitId,
}: {
  kind: "diagnosis" | "treatment_plan";
  patientId: string;
  visitId?: string;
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
    read && visitId
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(visitId)}&kind=${kind}&limit=25`
      : null,
  );
  const current = records.data?.find(
    (record) =>
      record.visitId === visitId &&
      record.kind === kind &&
      record.status !== "superseded",
  );
  const body = parse(current?.body) || {};
  const name =
    (ar ? body.diagnosisNameAr : body.diagnosisNameEn) ||
    body.diagnosisNameAr ||
    body.diagnosisNameEn;
  const text = diagnosis
    ? [name, body.description].filter(Boolean).join(" · ")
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
        ) : !visitId ? (
          <p className="muted">
            {ar ? "اختر زيارة لعرض البيانات" : "Select a visit to view details"}
          </p>
        ) : (
          <State resource={{ ...records, hasMore: false }}>
            <p className={text ? undefined : "muted"}>
              {text ||
                (diagnosis
                  ? ar
                    ? "لا يوجد تشخيص مسجل لهذه الزيارة"
                    : "No diagnosis recorded for this visit"
                  : ar
                    ? "لا توجد خطة علاج مسجلة لهذه الزيارة"
                    : "No treatment plan recorded for this visit")}
            </p>
          </State>
        )}
      </div>
    </section>
  );
}
