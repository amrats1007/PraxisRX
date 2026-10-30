import { ChevronDown, Clock3, FileText, FlaskConical } from "lucide-react";
import { parse, type Row } from "./api";
import { Attachments } from "./communication";
import { investigationCategoryLabel } from "./investigation-categories";
import { LocalizedDateTime } from "./localized-date-time";
import {
  PatientExternalResult,
  PatientRecordBody,
} from "./patient-record-card";
import { resultStatusLabel } from "./result-history-card";
import { emptyDataText } from "./i18n";
import { State, useApp, type useResource } from "./ui";
import "./clinical-history-test-card.css";

type HistoryResource = ReturnType<typeof useResource<Row[]>>;

export function ClinicalHistoryTestGroups({
  patientId,
  records,
  orders,
  recordsResource,
  ordersResource,
  resultRecordedAt,
}: {
  patientId: string;
  records: Row[];
  orders: Row[];
  recordsResource: HistoryResource;
  ordersResource: HistoryResource;
  resultRecordedAt: (order: Row) => string;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const requested = records.filter(
    (record) => record.kind !== "external_test_result",
  );
  const external = records.filter(
    (record) => record.kind === "external_test_result",
  );
  const recordsReady = !recordsResource.loading && !recordsResource.error;
  const requestedTitle = ar ? "فحوصات مطلوبة" : "Requested tests";
  const externalTitle = ar ? "فحوصات خارجية" : "External tests";
  return (
    <div className="clinical-history-test-groups">
      <section
        className="clinical-history-test-group"
        aria-label={requestedTitle}
      >
        <h3>
          <FlaskConical size={19} aria-hidden="true" />
          {requestedTitle}
        </h3>
        <State
          resource={ordersResource}
          moreLabel={ar ? "تحميل بقية الفحوصات" : "Load remaining tests"}
        >
          {orders.map((order) => (
            <ClinicalHistoryTestCard
              key={order.id}
              order={order}
              patientId={patientId}
              resultRecordedAt={resultRecordedAt(order)}
            />
          ))}
          {recordsReady && !orders.length && !requested.length && (
            <p className="muted" data-empty-state="true">
              {emptyDataText(
                ar,
                ordersResource.hasMore || recordsResource.hasMore
                  ? "clinicalLoadedHistory"
                  : "clinicalHistoricalTestOrders",
              )}
            </p>
          )}
        </State>
        {recordsReady &&
          requested.map((record) => (
            <ClinicalHistoryTestCard
              key={record.id}
              record={record}
              patientId={patientId}
            />
          ))}
      </section>
      <section
        className="clinical-history-test-group"
        aria-label={externalTitle}
      >
        <h3>
          <FileText size={19} aria-hidden="true" />
          {externalTitle}
        </h3>
        <State
          resource={recordsResource}
          moreLabel={ar ? "تحميل بقية السجلات" : "Load remaining records"}
        >
          {external.map((record) => (
            <ClinicalHistoryTestCard
              key={record.id}
              record={record}
              patientId={patientId}
            />
          ))}
          {!external.length && (
            <p className="muted" data-empty-state="true">
              {emptyDataText(
                ar,
                recordsResource.hasMore
                  ? "clinicalLoadedHistory"
                  : "clinicalHistoricalExternalTests",
              )}
            </p>
          )}
        </State>
      </section>
    </div>
  );
}

/** Read-only presentation of a historical order or saved result. */
export function ClinicalHistoryTestCard({
  patientId,
  resultRecordedAt,
  ...props
}: {
  patientId: string;
  resultRecordedAt?: string;
} & ({ order: Row; record?: never } | { record: Row; order?: never })) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const order = props.order;
  const record = props.record;
  const external = record?.kind === "external_test_result";
  const body = order
    ? {
        category: order.category,
        instructions: order.instructions,
      }
    : parse(record?.body) || {};
  const kindLabel = order
    ? ar
      ? "فحص مطلوب"
      : "Requested test"
    : external
      ? ar
        ? "نتيجة فحص خارجي"
        : "External test result"
      : ar
        ? "نتيجة فحص"
        : "Test result";
  const status = order?.status || "captured";
  const Icon = external ? FileText : FlaskConical;
  const result = parse(order ? order.result : body.result);
  const fields = Object.fromEntries(
    Object.entries(body)
      .filter(
        ([key, value]) =>
          ![
            "name",
            "result",
            "externalResultId",
            "attachmentIds",
            "testOrderId",
          ].includes(key) &&
          value !== undefined &&
          value !== null &&
          value !== "",
      )
      .map(([key, value]) => [
        key,
        key === "category"
          ? investigationCategoryLabel(String(value), ar)
          : value,
      ]),
  );
  const resultBody =
    result && typeof result === "object" && !Array.isArray(result)
      ? result
      : null;
  const textOnly =
    resultBody && Object.keys(resultBody).length === 1 && "text" in resultBody;
  const hasResult = resultBody
    ? Object.keys(resultBody).length > 0 &&
      !(textOnly && (resultBody.text == null || resultBody.text === ""))
    : result !== undefined && result !== null && result !== "";
  const plainResult =
    textOnly &&
    (resultBody.text === null || typeof resultBody.text !== "object")
      ? resultBody.text
      : resultBody
        ? undefined
        : Array.isArray(result)
          ? JSON.stringify(result, null, 2)
          : result;
  return (
    <article
      className="clinical-history-detail-record clinical-history-test-card"
      data-record-kind={record?.kind || "test_order"}
      data-status={status}
    >
      <details className="clinical-history-test-disclosure">
        <summary className="clinical-history-test-heading">
          <span className="clinical-history-test-icon">
            <Icon size={21} aria-hidden="true" />
          </span>
          <div className="clinical-history-test-title">
            <h4>
              <bdi dir="auto">{order?.name || body.name || kindLabel}</bdi>
            </h4>
          </div>
          <span className="clinical-history-test-status">
            <span aria-hidden="true" />
            {resultStatusLabel(status, ar)}
          </span>
          <ChevronDown
            className="clinical-history-test-chevron"
            size={18}
            aria-hidden="true"
          />
        </summary>
        <div className="clinical-history-test-body">
          {Object.keys(fields).length > 0 && (
            <PatientRecordBody
              record={{ kind: record?.kind || "test_order", body: fields }}
            />
          )}
          {(hasResult || order || "result" in body) && (
            <section className="clinical-history-test-result">
              <h5>
                <FileText size={17} aria-hidden="true" />
                {ar ? "النتيجة" : "Result"}
              </h5>
              {hasResult ? (
                plainResult !== undefined ? (
                  <p dir="auto">{String(plainResult ?? "—")}</p>
                ) : (
                  <PatientRecordBody
                    record={{ kind: "test_result", body: resultBody }}
                  />
                )
              ) : (
                <p className="muted" data-empty-state="true">
                  {status === "ordered"
                    ? ar
                      ? "لم تُسجل نتيجة لهذا الفحص بعد."
                      : "No result has been recorded for this test yet."
                    : ar
                      ? "لا توجد نتيجة نصية مسجلة. يمكنك مراجعة المرفقات."
                      : "No text result is recorded. You can check the attachments."}
                </p>
              )}
            </section>
          )}
          <div className="clinical-history-test-dates">
            {(order?.createdAt || record?.createdAt) && (
              <p>
                <Clock3 size={15} aria-hidden="true" />
                <span>
                  {order
                    ? ar
                      ? "تاريخ الطلب: "
                      : "Requested at: "
                    : ar
                      ? "وقت تسجيل النتيجة: "
                      : "Result recorded at: "}
                </span>
                <LocalizedDateTime
                  value={order?.createdAt || record?.createdAt}
                  lang={lang}
                />
              </p>
            )}
            {order && resultRecordedAt && (
              <p>
                <Clock3 size={15} aria-hidden="true" />
                <span>
                  {ar ? "وقت تسجيل النتيجة: " : "Result recorded at: "}
                </span>
                <LocalizedDateTime value={resultRecordedAt} lang={lang} />
              </p>
            )}
          </div>
          <div className="clinical-history-test-attachments">
            {external && body.externalResultId && (
              <PatientExternalResult
                id={body.externalResultId}
                attachmentsOnly
              />
            )}
            <Attachments
              patientId={order?.patientId || record?.patientId || patientId}
              testOrderId={order?.id}
              recordId={record?.id}
              readOnly
            />
          </div>
        </div>
      </details>
    </article>
  );
}
