import { parse, download, type Row } from "./api";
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
export function PatientRecordBody({
  record,
  legacy = false,
}: {
  record: Row;
  legacy?: boolean;
}) {
  const { t, lang } = useApp();
  if (record.kind === "diagnosis" || record.kind === "medical_examination")
    return <EncounterRecordBody record={record} />;
  const parsed = parse(record.body) || {},
    body = { ...parsed };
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
  if (!legacy) delete body.postTask;
  return (
    <div className="record-body">
      {Object.entries(body)
        .filter(([k]) => !["tasks", "amendment", "provenance"].includes(k))
        .map(([key, value]) => (
          <div key={key}>
            <strong>
              {t(key === "profile" ? "longitudinal_history" : key)}
            </strong>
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
              <p>{String(legacy ? value || "—" : (value ?? "—"))}</p>
            )}
          </div>
        ))}
    </div>
  );
}
export function PatientRecordCard({
  record,
  artifacts,
}: {
  record: Row;
  artifacts?: Row[];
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
      title={t(record.kind === "note" ? "clinicalNote" : record.kind)}
      aside={<Badge>{t(record.status)}</Badge>}
    >
      <div className="record-meta">
        {date(record.createdAt, lang)}
        {record.signedAt && (
          <>
            {" "}
            · {ar ? "تاريخ الاعتماد: " : "Signed: "}
            {date(record.signedAt, lang)}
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
        <PatientRecordBody record={record} />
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
    </Card>
  );
}
export function PatientExternalResult({ id }: { id: string }) {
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
