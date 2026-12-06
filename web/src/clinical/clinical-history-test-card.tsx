import { FileText, FlaskConical } from "lucide-react";
import type { ReactNode } from "react";
import { parse, type Row } from "../shared/api";
import { investigationCategoryLabel } from "../investigations/investigation-categories";
import {
  ExternalResultCard,
  ExternalResultDetailsCard,
  type ExternalResult,
} from "../investigations/external-result-form";
import { emptyDataText } from "../shared/i18n";
import { emptyValueProps } from "../shared/empty-value";
import { State, useApp, useResource } from "../shared/ui";
import { hasPermission } from "../workspaces/workspace-model";
import {
  BookingTestResultsList,
  TeamRecordedResultsHeading,
} from "../investigations/booking-test-results";
import type { BookingTestResult } from "../reception/reception-model";
import { Attachments } from "../messages/communication";
import { LocalizedDateTime } from "../shared/localized-date-time";
import { fileDate } from "../patients/patient-file-date";
import { resultText as savedResultText } from "../investigations/result-content";
import { ResultHistoryCard, resultStatusLabel } from "../investigations/result-history-card";
import { useClinicalTestAttachments } from "./clinical-test-attachments";
import "./clinical-investigations.css";
import "../investigations/visit-results.css";
import "./clinical-history-test-card.css";

type HistoryResource = ReturnType<typeof useResource<Row[]>>;
export type ExternalResultsResource = ReturnType<
  typeof useResource<ExternalResult[]>
>;

/**
 * Results the guardian reported with the booking request a visit was
 * registered from; empty for other visits or staff who cannot read them.
 */
export function useGuardianBookingResultsResource(visitId?: string) {
  const { actor } = useApp();
  const guardian = actor?.portal === "guardian";
  return useResource<{ testResults: BookingTestResult[] }>(
    visitId &&
      (guardian ||
        ["clinical.read", "results.capture"].some((p) =>
          hasPermission(actor, p),
        ))
      ? `/${guardian ? "guardian" : "staff"}/visits/${encodeURIComponent(visitId)}/booking-test-results`
      : null,
  );
}

export function useGuardianBookingResults(visitId?: string) {
  return useGuardianBookingResultsResource(visitId).data?.testResults || [];
}

/** Read-only guardian-reported results, beside the clinic's own records. */
export function GuardianBookingResults({
  results,
}: {
  results: BookingTestResult[];
}) {
  const { lang, actor } = useApp();
  const ar = lang === "ar";
  const guardian = actor?.portal === "guardian";
  if (!results.length) return null;
  return (
    <section
      className="visit-results-guardian"
      data-guardian-reported-results="true"
      aria-label={
        ar
          ? "نتائج أرسلها ولي الأمر مع طلب الحجز"
          : "Results Sent by the Guardian with the Booking Request"
      }
    >
      <BookingTestResultsList
        results={results}
        lang={lang}
        portal={guardian ? "guardian" : "staff"}
        expanded
      />
    </section>
  );
}

/**
 * Visits of the patient whose guardian booking request carried test results,
 * so history views can list a visit that has no other test data.
 */
export function useGuardianResultVisitIds(patientId: string, enabled = true) {
  const { actor } = useApp();
  const guardian = actor?.portal === "guardian";
  const visits = useResource<{ visitId: string }[]>(
    enabled &&
      (guardian ||
        ["clinical.read", "results.capture"].some((p) =>
          hasPermission(actor, p),
        ))
      ? `/${guardian ? "guardian" : "staff"}/patients/${encodeURIComponent(patientId)}/booking-test-result-visits`
      : null,
  );
  return (visits.data || []).map((row) => row.visitId);
}

export function ClinicalHistoryTestGroups({
  patientId,
  visitId,
  records,
  orders,
  recordsResource,
  ordersResource,
  externalResults,
  previousVisitResults,
  showOrderResults = false,
  expandOrderResults = false,
  showRequestNameLabel = true,
  paginate = true,
}: {
  patientId: string;
  /** The visit shown; loads the results its guardian booking request carried. */
  visitId?: string;
  records: Row[];
  orders: Row[];
  recordsResource: HistoryResource;
  ordersResource: HistoryResource;
  externalResults?: ExternalResultsResource;
  previousVisitResults?: HistoryResource;
  showOrderResults?: boolean;
  expandOrderResults?: boolean;
  showRequestNameLabel?: boolean;
  paginate?: boolean;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const guardianResults = useGuardianBookingResults(visitId);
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
  // The results view lists captured results of requested tests; the history
  // view lists the requests themselves.
  const requestedTitle = expandOrderResults
    ? ar
      ? "نتائج الفحوصات المطلوبة"
      : "Requested Test Results"
    : ar
      ? "الفحوصات المطلوبة"
      : "Requested Tests";
  const externalTitle = ar
    ? "نتائج الفحوصات الخارجية"
    : "External Test Results";
  const previousResultsTitle = ar
    ? "نتائج الفحوصات المطلوبة"
    : "Requested Test Results";
  return (
    <div className="clinical-history-test-groups">
      {previousVisitResults && (
        <section
          className="clinical-history-test-group visit-test-groups"
          aria-label={previousResultsTitle}
        >
          <h3>
            <FlaskConical size={19} aria-hidden="true" />
            {previousResultsTitle}
          </h3>
          <State resource={previousVisitResults}>
            {(previousVisitResults.data || []).map((order) => (
              <ClinicalHistoryTestResult
                key={order.id}
                order={order}
                patientId={patientId}
                showVisitDate
              />
            ))}
            {!previousVisitResults.data?.length && (
              <p className="muted" data-empty-state="true">
                {emptyDataText(ar, "clinicalHistoricalCapturedTestResults")}
              </p>
            )}
          </State>
        </section>
      )}
      <section
        className={`clinical-history-test-group${expandOrderResults ? " visit-test-groups" : ""}`}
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
          moreLabel={ar ? "تحميل بقية الفحوصات" : "Load Remaining Tests"}
        >
          {orders.map((order) =>
            expandOrderResults ? (
              <ClinicalHistoryTestResult
                key={order.id}
                order={order}
                patientId={patientId}
              />
            ) : (
              <ClinicalHistoryTestRequest
                key={order.id}
                order={order}
                patientId={patientId}
                showResult={showOrderResults}
                showNameLabel={showRequestNameLabel}
              />
            ),
          )}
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
            <ClinicalHistoryTestRequest
              key={record.id}
              record={record}
              showNameLabel={showRequestNameLabel}
            />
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
          moreLabel={ar ? "تحميل بقية السجلات" : "Load Remaining Records"}
        >
          <GuardianBookingResults results={guardianResults} />
          {!!externalCount && (
            <TeamRecordedResultsHeading lang={lang} count={externalCount} />
          )}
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
          {!externalCount && !guardianResults.length && (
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

export function ClinicalHistoryTestResult({
  order,
  patientId,
  showVisitDate = false,
}: {
  order: Row;
  patientId: string;
  showVisitDate?: boolean;
}) {
  const { lang, actor } = useApp();
  const guardian = actor?.portal === "guardian";
  const ar = lang === "ar";
  const text = savedResultText(order.result);
  const attachments = useClinicalTestAttachments({
    patientId: order.patientId || patientId,
    testOrderId: order.id,
    enabled: true,
    readOnly: true,
    guardian,
  });
  return (
    <div
      className="clinical-history-test-request clinical-history-test-result clinical-ordered-test-result"
      data-record-kind="test_order"
      data-order-id={order.id}
    >
      <ResultHistoryCard
        title={
          <>
            {showVisitDate && (
              <>
                {ar ? "زيارة " : "Visit "}
                <time dateTime={order.visitDate || undefined} dir="ltr">
                  {fileDate(order.visitDate || "", lang)}
                </time>
                {" · "}
              </>
            )}
            {ar ? "الفحص: " : "Test: "}
            <bdi dir="auto">{order.name || "—"}</bdi>
          </>
        }
        visitSymbol={ar ? "<" : ">"}
        meta={
          <>
            <span>
              <strong>{ar ? "الفئة: " : "Category: "}</strong>
              <bdi dir="auto">
                {investigationCategoryLabel(order.category || "other", ar)}
              </bdi>
            </span>
            <span>
              <strong>{ar ? "ملاحظات: " : "Notes: "}</strong>
              <bdi dir="auto">{order.instructions || "—"}</bdi>
            </span>
          </>
        }
      >
        <div className="clinical-saved-test-layout">
          {!!text.trim() && (
            <div className="clinical-ordered-test-preview">
              <strong>{ar ? "النتيجة" : "Result"}</strong>
              <p
                className="preserve-lines clinical-result-text"
                dir="auto"
                {...emptyValueProps(text, lang)}
              >
                {text}
              </p>
            </div>
          )}
          {attachments.retainedFileCount > 0 && (
            <section
              className="clinical-saved-test-attachments"
              aria-label={ar ? "مرفقات الفحص" : "Test Attachments"}
            >
              <strong>{ar ? "المرفقات" : "Attachments"}</strong>
              <div className="clinical-saved-test-attachment-content">
                {attachments.list}
              </div>
            </section>
          )}
        </div>
      </ResultHistoryCard>
    </div>
  );
}

export function ClinicalHistoryTestRequest({
  order,
  record,
  patientId,
  showResult = false,
  showNameLabel,
  statusBadge,
  actions,
}: ({ order: Row; record?: never } | { record: Row; order?: never }) & {
  patientId?: string;
  showResult?: boolean;
  showNameLabel: boolean;
  statusBadge?: ReactNode;
  actions?: ReactNode;
}) {
  const { lang, actor } = useApp();
  const guardian = actor?.portal === "guardian";
  const ar = lang === "ar";
  const request = order || parse(record?.body) || {};
  const text = savedResultText(request.result);
  const name = (
    <h4>
      <bdi dir="auto">{request.name || "—"}</bdi>
    </h4>
  );
  const metadata = (
    <dl className="clinical-history-test-metadata">
      {showNameLabel && (
        <div>
          <dt>{ar ? "الفحص:" : "Test:"}</dt>
          <dd>{name}</dd>
        </div>
      )}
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
      {statusBadge && (
        <div>
          <dt>{ar ? "الحالة:" : "Status:"}</dt>
          <dd>{statusBadge}</dd>
        </div>
      )}
    </dl>
  );
  return (
    <article
      className="clinical-history-detail-record clinical-history-test-request"
      data-record-kind={record?.kind || "test_order"}
    >
      {showNameLabel ? (
        metadata
      ) : (
        <div className="clinical-history-test-summary">
          {name}
          {metadata}
        </div>
      )}
      {actions}
      {showResult && order && (
        <div className="clinical-history-test-saved-result clinical-ordered-test-result">
          <p className="muted">{resultStatusLabel(order.status, ar)}</p>
          {!!text.trim() && (
            <div className="clinical-ordered-test-preview">
              <strong>{ar ? "النتيجة" : "Result"}</strong>
              <p
                className="preserve-lines clinical-result-text"
                dir="auto"
                {...emptyValueProps(text, lang)}
              >
                {text}
              </p>
            </div>
          )}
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
            hideWhenEmpty
            guardian={guardian}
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
  const { actor } = useApp();
  const guardian = actor?.portal === "guardian";
  const body = parse(record.body) || {};
  if (body.externalResultId)
    return (
      <ExternalResultCard
        id={body.externalResultId}
        recordId={record.id}
        clinical
        readOnly
        guardian={guardian}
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
      guardian={guardian}
      onSaved={() => {}}
    />
  );
}
