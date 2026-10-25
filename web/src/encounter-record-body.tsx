import { parse, type Row } from "./api";
import { Rows, useApp } from "./ui";
import { examinationAnswer, examinationLabel } from "./examination-fields";

export function EncounterRecordBody({ record }: { record: Row }) {
  const { lang } = useApp(),
    ar = lang === "ar",
    body = parse(record.body) || {};
  return record.kind === "medical_examination" && Array.isArray(body.fields) ? (
    <div className="examination-saved-fields">
      {body.fields.map((field: Row) => (
        <div key={field.id}>
          <strong>{examinationLabel(field, ar)}</strong>
          <p>{examinationAnswer(field, body.answers?.[field.id], ar)}</p>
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
          <dd>
            {body.diagnosisType === "final"
              ? ar
                ? "نهائى"
                : "Final"
              : body.diagnosisType === "provisional"
                ? ar
                  ? "مبدئى"
                  : "Provisional"
                : ar
                  ? "غير محدد"
                  : "Not specified"}
          </dd>
        </div>
        <div>
          <dt>{ar ? "التشخيص" : "Diagnosis"}</dt>
          <dd>
            {(ar ? body.diagnosisNameAr : body.diagnosisNameEn) ||
              body.diagnosisNameAr ||
              body.diagnosisNameEn}
            {body.diagnosisCode && (
              <small className="mono"> · {body.diagnosisCode}</small>
            )}
          </dd>
        </div>
      </dl>
      <strong>{ar ? "الوصف التفصيلي" : "Detailed description"}</strong>
      <p className="preserve-lines">{body.description}</p>
    </div>
  );
}
