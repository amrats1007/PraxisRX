import { PlanDocumentView } from "../treatment-plans/plan-document-editor";
import { isCustomClinicalTabKind } from "../clinical/clinical-tabs-model";
import { parse, download, type Row } from "../shared/api";
import { emptyValueProps } from "../shared/empty-value";
import { resultText } from "../investigations/result-content";
import type { ReactNode } from "react";
import { Clock3, FileText } from "lucide-react";
import { fileDate, fileDateTime } from "./patient-file-date";
import { More, Card, Rows, State, date, useApp, useResource } from "../shared/ui";
import { ProfileSummary } from "../clinical/clinical-history";
import { hasPermission } from "../workspaces/workspace-model";
import { EncounterRecordBody } from "../clinical/encounter-record-body";
import { examinationLabel, examinationAnswer } from "../clinical/examination-values";
import { vaccinationDoseUnitLabel } from "../vaccination/vaccination-model";
import { medicineName, medicineDoseText } from "../prescriptions/prescription-labels";
import { prescriptionTextStyle } from "../prescriptions/prescription-text-format";
import { PrescriptionRequestedTests } from "../prescriptions/prescription-requested-tests";
import { investigationCategoryLabel } from "../investigations/investigation-categories";
import "../prescriptions/prescription-record-body.css";
export function PatientRecordBody({
  record,
  legacy = false,
  compact = false,
  hideLabels = [],
  separateHistoryLabels = false,
  fullTextValues = false,
  ensureFields = [],
  hideRequestedTests = false,
}: {
  record: Row;
  legacy?: boolean;
  compact?: boolean;
  hideLabels?: readonly string[];
  separateHistoryLabels?: boolean;
  fullTextValues?: boolean;
  ensureFields?: readonly string[];
  /** For views that list the visit's requested tests in their own section. */
  hideRequestedTests?: boolean;
}) {
  const { t, lang, actor } = useApp();
  if (
    record.kind === "diagnosis" ||
    record.kind === "medical_examination" ||
    isCustomClinicalTabKind(record.kind)
  )
    return <EncounterRecordBody record={record} />;
  const parsed = parse(record.body) || {},
    body = { ...parsed },
    followup = record.kind === "followup";
  const vaccination = [
    "vaccination_administration",
    "vaccination_history",
    "vaccination",
  ].includes(record.kind);
  if (vaccination && Array.isArray(body.fields))
    return (
      <div className="record-body record-body-fields">
        {body.fields.map((field: Row) => {
          const answer = examinationAnswer(
            field,
            body.answers?.[field.id],
            lang === "ar",
          );
          const text =
            field.id === "doseUnit"
              ? vaccinationDoseUnitLabel(answer, lang === "ar")
              : answer;
          return (
            <div
              key={field.id}
              data-field-type={field.type}
              data-field-id={field.id}
            >
              <strong>{examinationLabel(field, lang === "ar")}</strong>
              <p className="preserve-lines" {...emptyValueProps(text, lang)}>
                {text}
              </p>
            </div>
          );
        })}
      </div>
    );
  if (record.kind === "prescription")
    return (
      <div className="record-body record-body-prescription">
        <Rows
          emptyContext="patientPrescriptionMedicines"
          scrollLabel={
            lang === "ar" ? "أدوية الروشتة" : "Prescription Medicines"
          }
          rows={body.medicines || []}
          columns={[
            {
              key: "name",
              title: lang === "ar" ? "الدواء" : "Medicine",
              render: (r) => (
                <bdi style={prescriptionTextStyle(r.nameFormat)}>
                  {medicineName(r, lang) || "—"}
                </bdi>
              ),
            },
            {
              key: "dose",
              title: lang === "ar" ? "الجرعة" : "Dose",
              render: (r) => (
                <bdi style={prescriptionTextStyle(r.doseFormat)}>
                  {medicineDoseText(r, lang) || "—"}
                </bdi>
              ),
            },
          ]}
        />
        {!hideRequestedTests && <PrescriptionRequestedTests record={record} />}
        <dl className="prescription-instructions">
          <dt>{t("instructions")}</dt>
          <dd dir="auto" {...emptyValueProps(body.instructions, lang)}>
            {body.instructions || "—"}
          </dd>
        </dl>
        {body.diagnosis && <p>{body.diagnosis}</p>}
      </div>
    );
  delete body.postTask;
  // Older records can predate an optional field. Keep the field visible so its
  // absence is shown as an empty value instead of disappearing from the record.
  const entries = Object.entries(body).filter(
    ([key, value]) =>
      !(
        key === "result" &&
        (record.kind === "test_order" || record.kind === "test_result") &&
        !resultText(value).trim()
      ),
  );
  for (const key of ensureFields)
    if (!(key in body)) entries.push([key, undefined]);
  return (
    <div className="record-body">
      {entries
        .filter(
          ([k]) =>
            !["tasks", "amendment", "provenance"].includes(k) &&
            !(record.kind === "treatment_plan" && k === "document") &&
            !(followup && ["typeNameAr", "typeNameEn"].includes(k)) &&
            !(followup && k === "notes" && actor?.portal === "guardian"),
        )
        .map(([key, value]) => {
          const text =
            vaccination && key === "doseUnit"
              ? vaccinationDoseUnitLabel(value as string, lang === "ar") || "—"
              : followup && key === "type"
                ? body[lang === "ar" ? "typeNameAr" : "typeNameEn"] ||
                  body.typeNameAr ||
                  body.typeNameEn ||
                  value ||
                  "—"
                : String(legacy ? value || "—" : (value ?? "—"));
          return (
            <div key={key} data-record-field={key}>
              {!(compact && key === "text") && !hideLabels.includes(key) && (
                <strong>
                  {t(
                    followup && key === "type"
                      ? "visitType"
                      : followup && key === "targetDate"
                        ? "date"
                        : key === "profile"
                          ? "longitudinal_history"
                          : key,
                  )}
                </strong>
              )}
              {record.kind === "treatment_plan" &&
              key === "instructions" &&
              body.document ? (
                <PlanDocumentView value={body.document} />
              ) : key === "profile" ? (
                <ProfileSummary
                  profile={value as Row}
                  separateHistoryLabels={separateHistoryLabels}
                />
              ) : Array.isArray(value) ? (
                <Rows
                  emptyContext="patientRecordEntries"
                  rows={value}
                  columns={Object.keys(value[0] || {}).map((k) => ({
                    key: k,
                    title:
                      key === "medicines" && k === "amount"
                        ? lang === "ar"
                          ? "مقدار الجرعة"
                          : "Dose Amount"
                        : t(k),
                  }))}
                />
              ) : value !== null && typeof value === "object" ? (
                <dl>
                  {Object.entries((value as Row) || {}).map(([k, v]) => (
                    <div key={k}>
                      <dt>{t(k)}</dt>
                      <dd {...emptyValueProps(v, lang)}>
                        {legacy
                          ? String(v)
                          : typeof v === "object"
                            ? JSON.stringify(v)
                            : String(v ?? "—")}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : followup &&
                key === "targetDate" &&
                typeof value === "string" &&
                fileDate(value, lang) !== "—" ? (
                <p>
                  <time dateTime={value} dir="ltr">
                    {fileDate(value, lang)}
                  </time>
                </p>
              ) : (
                <p
                  className={
                    fullTextValues ? "clinical-summary-full-text" : undefined
                  }
                  dir={fullTextValues ? "auto" : undefined}
                  {...emptyValueProps(text, lang)}
                >
                  {text}
                </p>
              )}
            </div>
          );
        })}
    </div>
  );
}
/** An external test result record's details as labeled fields. */
export function ExternalResultRecordBody({ record }: { record: Row }) {
  const { lang } = useApp(),
    ar = lang === "ar",
    body = parse(record.body) || {},
    text = resultText(body.result).trim();
  const fields = [
    { key: "name", label: ar ? "اسم الفحص" : "Test Name", value: body.name },
    {
      key: "category",
      label: ar ? "الفئة" : "Category",
      value: body.category && investigationCategoryLabel(body.category, ar),
    },
    {
      key: "testDate",
      label: ar ? "تاريخ الفحص" : "Test Date",
      value: body.testDate && (
        <bdi dir="ltr">{fileDate(body.testDate, lang)}</bdi>
      ),
    },
    {
      key: "source",
      label: ar ? "مصدر النتيجة" : "Result Source",
      value: body.source,
    },
    {
      key: "provider",
      label: ar ? "جهة الفحص" : "Provider",
      value: body.provider,
    },
    { key: "result", label: ar ? "النتيجة" : "Result", value: text },
  ].filter((field) => !!field.value);
  return (
    <div className="record-body record-body-external-result">
      {fields.map((field) => (
        <div key={field.key} data-record-field={field.key}>
          <strong>{field.label}</strong>
          <p className="preserve-lines" dir="auto">
            {field.value}
          </p>
        </div>
      ))}
    </div>
  );
}
export function PatientRecordCard({
  record,
  artifacts,
  presentation,
  footer,
}: {
  record: Row;
  artifacts?: Row[];
  presentation?: "file";
  footer?: ReactNode;
}) {
  const { lang, t, actor, notify } = useApp(),
    ar = lang === "ar",
    body = parse(record.body) || {};
  const issued = useResource<Row[]>(
    !artifacts &&
      (hasPermission(actor, "clinical.read") ||
        hasPermission(actor, "records.read"))
      ? `/staff/print-artifacts?recordId=${encodeURIComponent(record.id)}&limit=25`
      : null,
  );
  const documents = artifacts || issued.data || [];
  return (
    <Card
      className={presentation === "file" ? "file-record-card" : ""}
      title={
        <>
          {presentation === "file" && <FileText size={21} aria-hidden="true" />}
          {t(record.kind === "note" ? "clinicalNote" : record.kind)}
        </>
      }
    >
      <div className="record-meta">
        {presentation === "file" ? (
          <>
            <span>
              <Clock3 size={16} aria-hidden="true" />
              <bdi dir="ltr">{fileDateTime(record.createdAt, lang)}</bdi>
            </span>
          </>
        ) : (
          date(record.createdAt, lang)
        )}
      </div>
      {record.kind === "external_test_result" && body.externalResultId ? (
        <PatientExternalResult id={body.externalResultId} />
      ) : (
        <PatientRecordBody record={record} compact={presentation === "file"} />
      )}
      {(hasPermission(actor, "clinical.read") ||
        hasPermission(actor, "records.read")) &&
        documents.length > 0 && (
          <div className="form-actions">
            {documents.map((item) => (
              <button
                key={item.id}
                onClick={() =>
                  download(
                    `/staff/print-artifacts/${item.id}`,
                    `PraxisRX-record-${item.id}.pdf`,
                  ).catch((e) => notify(e.message, true))
                }
              >
                {ar ? "تنزيل نسخة PDF صادرة" : "Download Issued PDF"} ·{" "}
                {date(item.createdAt, lang)}
              </button>
            ))}
          </div>
        )}
      {!artifacts && <More resource={issued} />}
      {footer && (
        <div className="file-record-actions form-actions">{footer}</div>
      )}
    </Card>
  );
}
export function PatientExternalResult({
  id,
  guardian = false,
}: {
  id: string;
  guardian?: boolean;
}) {
  const { actor, lang, notify } = useApp(),
    ar = lang === "ar",
    prefix = guardian ? "/guardian" : "/staff",
    allowed =
      guardian ||
      [
        "clinical.read",
        "results.read",
        "results.create",
        "results.capture",
      ].some((p) => hasPermission(actor, p));
  const result = useResource<Row>(
      allowed ? `${prefix}/external-results/${id}` : null,
    ),
    x = result.data,
    text = x ? resultText(x.result) : "";
  return (
    <State resource={result}>
      {x && (
        <div className="patient-result-read">
          <h4>{x.name}</h4>
          <p>
            {(
              {
                captured: ar ? "نتيجة محفوظة" : "Saved Result",
                superseded: ar
                  ? "نتيجة سابقة لها تصحيح"
                  : "Earlier Corrected Result",
              } as Record<string, string>
            )[x.status] || x.status}{" "}
            · {x.testDate || "—"} · {x.provider || x.source}
          </p>
          {!!text.trim() && <pre className="preserve-lines">{text}</pre>}
          {x.attachmentIds?.length > 0 && (
            <div className="form-actions">
              {x.attachmentIds.map((file: string) => (
                <button
                  key={file}
                  onClick={() =>
                    download(
                      `${prefix}/attachments/${file}`,
                      `PraxisRX-upload-${file}`,
                    ).catch((e) => notify(e.message, true))
                  }
                >
                  {ar ? "تنزيل الفحص المرفوع" : "Download Uploaded Result"}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </State>
  );
}
