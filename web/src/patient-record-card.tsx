import { parse, download, type Row } from "./api";
import type { ReactNode } from "react";
import { Clock3, FileText, UserRound } from "lucide-react";
import { fileDateTime } from "./patient-file-date";
import {
  More,
  Badge,
  Card,
  Rows,
  State,
  date,
  useApp,
  useResource,
} from "./ui";
import { ProfileSummary } from "./clinical-history";
import { hasPermission } from "./workspace-model";
import { EncounterRecordBody } from "./encounter-record-body";
import { examinationLabel, examinationAnswer } from "./examination-values";
export function PatientRecordBody({
  record,
  legacy = false,
  compact = false,
}: {
  record: Row;
  legacy?: boolean;
  compact?: boolean;
}) {
  const { t, lang } = useApp();
  if (record.kind === "diagnosis" || record.kind === "medical_examination")
    return <EncounterRecordBody record={record} />;
  const parsed = parse(record.body) || {},
    body = { ...parsed },
    followup = record.kind === "followup";
  if (
    [
      "vaccination_administration",
      "vaccination_history",
      "vaccination_recommendation",
    ].includes(record.kind) &&
    Array.isArray(body.fields)
  )
    return (
      <div className="record-body">
        {body.fields.map((field: Row) => (
          <div key={field.id}>
            <strong>{examinationLabel(field, lang === "ar")}</strong>
            <p className="preserve-lines">
              {examinationAnswer(
                field,
                body.answers?.[field.id],
                lang === "ar",
              )}
            </p>
          </div>
        ))}
      </div>
    );
  if (record.kind === "prescription")
    return (
      <div className="record-body">
        <Rows
          rows={body.medicines || []}
          columns={[
            {
              key: "name",
              title: lang === "ar" ? "الدواء" : "Medicine",
              render: (r) => r[lang === "ar" ? "nameAr" : "nameEn"] || r.name,
            },
            { key: "amount", title: lang === "ar" ? "الكمية" : "Amount" },
            { key: "unit", title: t("unit") },
            { key: "schedule", title: t("schedule") },
            { key: "duration", title: t("duration") },
            { key: "instructions", title: t("instructions") },
          ]}
        />
        {body.instructions && (
          <p className="preserve-lines">{body.instructions}</p>
        )}
        {body.diagnosis && <p>{body.diagnosis}</p>}
      </div>
    );
  delete body.postTask;
  return (
    <div className="record-body">
      {Object.entries(body)
        .filter(
          ([k]) =>
            !["tasks", "amendment", "provenance"].includes(k) &&
            !(followup && ["typeNameAr", "typeNameEn"].includes(k)),
        )
        .map(([key, value]) => (
          <div key={key}>
            {!(compact && key === "text") && (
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
            {key === "profile" ? (
              <ProfileSummary profile={value as Row} />
            ) : Array.isArray(value) ? (
              <Rows
                rows={value}
                columns={Object.keys(value[0] || {}).map((k) => ({
                  key: k,
                  title:
                    key === "medicines" && k === "amount"
                      ? lang === "ar"
                        ? "مقدار الجرعة"
                        : "Dose amount"
                      : t(k),
                }))}
              />
            ) : typeof value === "object" ? (
              <dl>
                {Object.entries((value as Row) || {}).map(([k, v]) => (
                  <div key={k}>
                    <dt>{t(k)}</dt>
                    <dd>
                      {legacy
                        ? String(v)
                        : typeof v === "object"
                          ? JSON.stringify(v)
                          : String(v ?? "—")}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p>
                {followup && key === "type"
                  ? body[lang === "ar" ? "typeNameAr" : "typeNameEn"] ||
                    body.typeNameAr ||
                    body.typeNameEn ||
                    value ||
                    "—"
                  : String(legacy ? value || "—" : (value ?? "—"))}
              </p>
            )}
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
      aside={
        presentation === "file" ? undefined : <Badge>{t(record.status)}</Badge>
      }
    >
      <div className="record-meta">
        {presentation === "file" ? (
          <>
            <span>
              <Clock3 size={16} aria-hidden="true" />
              <bdi dir="ltr">{fileDateTime(record.createdAt, lang)}</bdi>
            </span>
            <span>
              <UserRound size={16} aria-hidden="true" />
              {t(record.status)}
              {record.signedAt &&
                new Date(record.signedAt).getTime() !==
                  new Date(record.createdAt).getTime() && (
                  <>
                    {" "}
                    · <bdi dir="ltr">{fileDateTime(record.signedAt, lang)}</bdi>
                  </>
                )}
            </span>
          </>
        ) : (
          <>
            {date(record.createdAt, lang)}
            {record.signedAt && (
              <>
                {" "}
                · {ar ? "تاريخ الاعتماد: " : "Signed: "}
                {date(record.signedAt, lang)}
              </>
            )}
          </>
        )}
        {record.restricted && (
          <Badge>
            {ar ? "رؤية ولي الأمر مقيدة" : "Guardian visibility restricted"}
          </Badge>
        )}
      </div>
      {record.kind === "external_test_result" && body.externalResultId ? (
        <PatientExternalResult id={body.externalResultId} />
      ) : (
        <PatientRecordBody record={record} compact={presentation === "file"} />
      )}
      {(hasPermission(actor, "clinical.read") ||
        hasPermission(actor, "records.read")) &&
        documents.map((item) => (
          <button
            key={item.id}
            onClick={() =>
              download(
                `/staff/print-artifacts/${item.id}`,
                `PraxisRX-record-${item.id}.pdf`,
              ).catch((e) => notify(e.message, true))
            }
          >
            {ar ? "تنزيل نسخة PDF صادرة" : "Download issued PDF"} ·{" "}
            {date(item.createdAt, lang)}
          </button>
        ))}
      {!artifacts && <More resource={issued} />}
      {footer && <div className="file-record-actions">{footer}</div>}
    </Card>
  );
}
export function PatientExternalResult({
  id,
  attachmentsOnly = false,
}: {
  id: string;
  attachmentsOnly?: boolean;
}) {
  const { actor, lang, notify } = useApp(),
    ar = lang === "ar",
    allowed = ["clinical.read", "clinical.sign", "results.capture"].some((p) =>
      hasPermission(actor, p),
    );
  const result = useResource<Row>(
      allowed ? `/staff/external-results/${id}` : null,
    ),
    x = result.data;
  return (
    <State resource={result}>
      {x && (
        <div className="patient-result-read">
          {!attachmentsOnly && (
            <>
              <h4>{x.name}</h4>
              <p>
                {(
                  {
                    captured: ar
                      ? "بانتظار مراجعة الطبيب"
                      : "Awaiting doctor review",
                    reviewed_signed: ar
                      ? "معتمدة من الطبيب"
                      : "Reviewed and signed",
                    superseded: ar
                      ? "نتيجة سابقة لها تصحيح"
                      : "Earlier corrected result",
                  } as Record<string, string>
                )[x.status] || x.status}{" "}
                · {x.testDate || "—"} · {x.provider || x.source}
              </p>
              <pre className="preserve-lines">
                {typeof x.result?.text === "string"
                  ? x.result.text
                  : JSON.stringify(x.result, null, 2)}
              </pre>
            </>
          )}
          {(x.attachmentIds || []).map((file: string) => (
            <button
              key={file}
              onClick={() =>
                download(
                  `/staff/attachments/${file}`,
                  `PraxisRX-upload-${file}`,
                ).catch((e) => notify(e.message, true))
              }
            >
              {ar ? "تنزيل الفحص المرفوع" : "Download uploaded result"}
            </button>
          ))}
        </div>
      )}
    </State>
  );
}
