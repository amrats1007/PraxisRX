import { FileText, FlaskConical } from "lucide-react";
import { parse, type Row } from "./api";
import { investigationCategoryLabel } from "./investigation-categories";
import {
  ExternalResultCard,
  ExternalResultDetailsCard,
  type ExternalResult,
} from "./external-result-form";
import { emptyDataText } from "./i18n";
import { emptyValueProps } from "./empty-value";
import { State, useApp, type useResource } from "./ui";
import { Attachments } from "./communication";
import { LocalizedDateTime } from "./localized-date-time";
import { resultStatusLabel } from "./result-history-card";
import "./clinical-investigations.css";
import "./visit-results.css";
import "./clinical-history-test-card.css";

type HistoryResource = ReturnType<typeof useResource<Row[]>>;
export type ExternalResultsResource = ReturnType<
  typeof useResource<ExternalResult[]>
>;

export function ClinicalHistoryTestGroups({
  patientId,
  records,
  orders,
  recordsResource,
  ordersResource,
  externalResults,
  showOrderResults = false,
  paginate = true,
}: {
  patientId: string;
  records: Row[];
  orders: Row[];
  recordsResource: HistoryResource;
  ordersResource: HistoryResource;
  externalResults?: ExternalResultsResource;
  showOrderResults?: boolean;
  paginate?: boolean;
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
  const externalResource = externalResults || recordsResource;
  const externalCount = externalResults
    ? (externalResults.data || []).length
    : external.length;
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
          resource={{
            ...ordersResource,
            hasMore: paginate && ordersResource.hasMore,
          }}
          moreLabel={ar ? "تحميل بقية الفحوصات" : "Load remaining tests"}
        >
          {orders.map((order) => (
            <ClinicalHistoryTestRequest
              key={order.id}
              order={order}
              patientId={patientId}
              showResult={showOrderResults}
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
            <ClinicalHistoryTestRequest key={record.id} record={record} />
          ))}
      </section>
      <section
        className="clinical-history-test-group visit-test-groups"
        aria-label={externalTitle}
      >
        <h3>
          <FileText size={19} aria-hidden="true" />
          {externalTitle}
        </h3>
        <State
          resource={{
            ...externalResource,
            hasMore: paginate && externalResource.hasMore,
          }}
          moreLabel={ar ? "تحميل بقية السجلات" : "Load remaining records"}
        >
          {externalResults
            ? (externalResults.data || []).map((result) => (
                <ExternalResultDetailsCard
                  key={result.id}
                  result={result}
                  recordId={result.recordId}
                  clinical
                  readOnly
                  onSaved={() => {}}
                />
              ))
            : external.map((record) => (
                <HistoricalExternalResult
                  key={record.id}
                  record={record}
                  patientId={patientId}
                />
              ))}
          {!externalCount && (
            <p className="muted" data-empty-state="true">
              {emptyDataText(
                ar,
                externalResource.hasMore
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

function ClinicalHistoryTestRequest({
  order,
  record,
  patientId,
  showResult = false,
}: ({ order: Row; record?: never } | { record: Row; order?: never }) & {
  patientId?: string;
  showResult?: boolean;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const request = order || parse(record?.body) || {};
  const result = parse(request.result);
  const text =
    typeof result?.text === "string"
      ? result.text
      : result == null
        ? ""
        : JSON.stringify(result, null, 2);
  return (
    <article
      className="clinical-history-detail-record clinical-history-test-request"
      data-record-kind={record?.kind || "test_order"}
    >
      <dl>
        <div>
          <dt>{ar ? "الفحص:" : "Test:"}</dt>
          <dd>
            <h4>
              <bdi dir="auto">{request.name || "—"}</bdi>
            </h4>
          </dd>
        </div>
        <div>
          <dt>{ar ? "الفئة:" : "Category:"}</dt>
          <dd>
            <bdi dir="auto">
              {investigationCategoryLabel(request.category || "other", ar)}
            </bdi>
          </dd>
        </div>
        <div>
          <dt>{ar ? "ملاحظات:" : "Notes:"}</dt>
          <dd>
            <bdi dir="auto">{request.instructions || request.notes || "—"}</bdi>
          </dd>
        </div>
      </dl>
      {showResult && order && (
        <div className="clinical-history-test-saved-result clinical-ordered-test-result">
          <p className="muted">{resultStatusLabel(order.status, ar)}</p>
          <div className="clinical-ordered-test-preview">
            <strong>{ar ? "النتيجة" : "Result"}</strong>
            <p
              className="preserve-lines clinical-result-text"
              dir="auto"
              {...emptyValueProps(text, lang)}
            >
              {text || "—"}
            </p>
          </div>
          {order.createdAt && (
            <p className="muted">
              {ar ? "تاريخ الطلب: " : "Requested at: "}
              <LocalizedDateTime value={order.createdAt} lang={lang} />
            </p>
          )}
          <Attachments
            patientId={order.patientId || patientId || ""}
            testOrderId={order.id}
            readOnly
          />
        </div>
      )}
    </article>
  );
}

function HistoricalExternalResult({
  record,
  patientId,
}: {
  record: Row;
  patientId: string;
}) {
  const body = parse(record.body) || {};
  if (body.externalResultId)
    return (
      <ExternalResultCard
        id={body.externalResultId}
        recordId={record.id}
        clinical
        readOnly
      />
    );
  const value = parse(body.result);
  const result: ExternalResult = {
    id: record.id,
    patientId: record.patientId || patientId,
    visitId: record.visitId,
    recordId: record.id,
    name: body.name || "—",
    category: body.category || "other",
    testDate: body.testDate,
    provider: body.provider,
    source: body.source,
    result:
      value != null && typeof value !== "object"
        ? { text: String(value) }
        : value || {},
    status: "captured",
    version: record.version || 1,
    recordVersion: record.version || 1,
    restricted: !!record.restricted,
    attachmentIds: Array.isArray(body.attachmentIds) ? body.attachmentIds : [],
  };
  return (
    <ExternalResultDetailsCard
      result={result}
      recordId={record.id}
      clinical
      readOnly
      onSaved={() => {}}
    />
  );
}
