import { parse, type Row } from "./api";
import { Rows, useApp, useResource } from "./ui";
import { examinationAnswer, examinationLabel } from "./examination-fields";
import {
  diagnosisDisplayValues,
  diagnosisTypeLabel,
} from "./diagnosis-display";
import { hasPermission } from "./workspace-model";
import "./encounter-documentation.css";

export function EncounterRecordBody({
  record,
  summaryDiagnosis = false,
}: {
  record: Row;
  summaryDiagnosis?: boolean;
}) {
  const { lang, actor } = useApp(),
    ar = lang === "ar",
    body = parse(record.body) || {};
  const catalog = useResource<Row>(
    actor?.portal === "staff" &&
      hasPermission(actor, "clinical.read") &&
      record.kind === "diagnosis" &&
      body.diagnosisId &&
      body.diagnosisCategory == null
      ? "/staff/clinical-master-data?includeInactiveDiagnoses=true"
      : null,
  );
  const diagnosisParts = Object.entries(
    diagnosisDisplayValues(
      body,
      ar,
      Array.isArray(catalog.data?.value?.diagnoses)
        ? catalog.data.value.diagnoses
        : [],
    ),
  ).filter(([, value]) => value);
  const diagnosisIdentity = (
    <span className="diagnosis-identity" dir={ar ? "rtl" : "ltr"}>
      {diagnosisParts.length
        ? diagnosisParts.map(([key, value], index) => (
            <span key={key} className="diagnosis-identity-part">
              {index > 0 && <span aria-hidden="true">·</span>}
              <bdi dir={key === "code" ? "ltr" : "auto"}>{value}</bdi>
            </span>
          ))
        : "—"}
    </span>
  );
  if (record.kind === "diagnosis" && summaryDiagnosis)
    return (
      <dl className="clinical-summary-diagnosis-details">
        <div>
          <dt>{ar ? "نوع التشخيص:" : "Diagnosis type:"}</dt>
          <dd dir="auto">{diagnosisTypeLabel(body.diagnosisType, ar)}</dd>
        </div>
        <div>
          <dt>{ar ? "التشخيص المسجل:" : "Recorded diagnosis:"}</dt>
          <dd dir="auto">{diagnosisIdentity}</dd>
        </div>
        <div>
          <dt>{ar ? "الوصف التفصيلي:" : "Detailed description:"}</dt>
          <dd dir="auto">{body.description || "—"}</dd>
        </div>
      </dl>
    );
  return record.kind === "medical_examination" && Array.isArray(body.fields) ? (
    <div className="examination-saved-fields">
      {body.fields.map((field: Row) => (
        <div key={field.id} data-field-type={field.type}>
          <strong>{examinationLabel(field, ar)}</strong>
          <p dir="auto">
            {examinationAnswer(field, body.answers?.[field.id], ar)}
          </p>
        </div>
      ))}
    </div>
  ) : record.kind === "medical_examination" ? (
    <Rows
      emptyContext="clinicalExaminationFindings"
      rows={Array.isArray(body.findings) ? body.findings : []}
      columns={[
        { key: "item", title: ar ? "البند" : "Item" },
        { key: "finding", title: ar ? "نتيجة الفحص" : "Examination finding" },
      ]}
    />
  ) : (
    <div className="encounter-diagnosis-read">
      <dl>
        <div>
          <dt>{ar ? "نوع التشخيص" : "Diagnosis type"}</dt>
          <dd>{diagnosisTypeLabel(body.diagnosisType, ar)}</dd>
        </div>
        <div>
          <dt>{ar ? "التشخيص" : "Diagnosis"}</dt>
          <dd>{diagnosisIdentity}</dd>
        </div>
      </dl>
      <div className="encounter-diagnosis-description">
        <strong>{ar ? "الوصف التفصيلي" : "Detailed description"}</strong>
        <p className="preserve-lines">{body.description}</p>
      </div>
    </div>
  );
}
