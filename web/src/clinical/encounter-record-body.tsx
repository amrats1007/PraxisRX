import { isCustomClinicalTabKind } from "./clinical-tabs-model";
import { parse, type Row } from "../shared/api";
import { Rows, useApp, useResource } from "../shared/ui";
import { examinationAnswer, examinationLabel } from "./examination-fields";
import { visibleExaminationFields } from "./examination-values";
import { emptyValueProps } from "../shared/empty-value";
import {
  diagnosisDisplayValues,
  diagnosisTypeLabel,
} from "../diagnoses/diagnosis-display";
import { hasPermission } from "../workspaces/workspace-model";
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
          <dt>{ar ? "نوع التشخيص" : "Diagnosis Type"}</dt>
          <dd dir="auto">{diagnosisTypeLabel(body.diagnosisType, ar)}</dd>
        </div>
        <div>
          <dt>{ar ? "التشخيص" : "Recorded Diagnosis"}</dt>
          <dd
            dir={ar ? "rtl" : "ltr"}
            {...emptyValueProps(diagnosisParts.length ? "recorded" : "—", lang)}
          >
            {diagnosisIdentity}
          </dd>
        </div>
        <div>
          <dt>{ar ? "الوصف التفصيلي" : "Detailed Description"}</dt>
          <dd dir="auto" {...emptyValueProps(body.description, lang)}>
            {body.description || "—"}
          </dd>
        </div>
      </dl>
    );
  return (record.kind === "medical_examination" ||
    isCustomClinicalTabKind(record.kind)) &&
    Array.isArray(body.fields) ? (
    <div className="examination-saved-fields">
      {visibleExaminationFields(body.fields, body.answers).map((field: Row) => {
        const answer = examinationAnswer(field, body.answers?.[field.id], ar);
        return (
          <div key={field.id} data-field-type={field.type}>
            <strong>{examinationLabel(field, ar)}</strong>
            <p dir="auto" {...emptyValueProps(answer, lang)}>
              {answer}
            </p>
          </div>
        );
      })}
    </div>
  ) : record.kind === "medical_examination" ? (
    <Rows
      emptyContext="clinicalExaminationFindings"
      rows={Array.isArray(body.findings) ? body.findings : []}
      columns={[
        { key: "item", title: ar ? "البند" : "Item" },
        { key: "finding", title: ar ? "نتيجة الفحص" : "Examination Finding" },
      ]}
    />
  ) : (
    <div className="encounter-diagnosis-read">
      <dl>
        <div>
          <dt>{ar ? "نوع التشخيص" : "Diagnosis Type"}</dt>
          <dd>{diagnosisTypeLabel(body.diagnosisType, ar)}</dd>
        </div>
        <div>
          <dt>{ar ? "التشخيص" : "Diagnosis"}</dt>
          <dd
            {...emptyValueProps(diagnosisParts.length ? "recorded" : "—", lang)}
          >
            {diagnosisIdentity}
          </dd>
        </div>
      </dl>
      <div className="encounter-diagnosis-description">
        <strong>{ar ? "الوصف التفصيلي" : "Detailed Description"}</strong>
        <p
          className="preserve-lines"
          {...emptyValueProps(body.description, lang)}
        >
          {body.description}
        </p>
      </div>
    </div>
  );
}
