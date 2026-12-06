import { emptyDataText } from "../shared/i18n";
import { useEffect, useId, useRef, useState } from "react";
import { FileText, FlaskConical, Plus, ShieldCheck } from "lucide-react";
import { type Row } from "../shared/api";
import { Card, State, useApp, useResource } from "../shared/ui";
import {
  ExternalResultForm,
  ExternalResultCard,
  type ExternalResult,
} from "./external-result-form";
import { ResultHistoryCard } from "./result-history-card";
import { VisitTestResultCounts } from "./visit-test-result-counts";
import { ClinicalTestOrder } from "../clinical/clinical-test-order";
import { fileDate } from "../patients/patient-file-date";
import { pendingVisitTestGroups } from "./test-order-history";
import {
  BookingTestResultsList,
  TeamRecordedResultsHeading,
} from "./booking-test-results";
import type { BookingTestResult } from "../reception/reception-model";
import "../clinical/clinical-investigations.css";
import "./visit-results.css";
export function VisitResults({
  patientId,
  visitId,
  draftKey,
  compact = false,
}: {
  patientId: string;
  visitId?: string;
  draftKey: string;
  compact?: boolean;
}) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar",
    can = (p: string) =>
      !receptionAccessPending &&
      actor?.permissions.some((x) => x === "*" || x === p),
    allowed =
      can("results.read") ||
      can("results.create") ||
      can("results.capture") ||
      can("clinical.read");
  // Show this visit's orders plus earlier orders still awaiting results.
  // Existing orders and files keep their original patient/visit anchors.
  const query = "?patientId=" + encodeURIComponent(patientId);
  const tests = useResource<Row[]>(
      can("results.read") ||
        can("clinical.read") ||
        can("clinical.create") ||
        can("clinical.write") ||
        can("results.create") ||
        can("results.capture")
        ? "/staff/test-orders" + query
        : null,
    ),
    external = useResource<ExternalResult[]>(
      allowed
        ? "/staff/external-results" +
            query +
            (visitId ? "&visitId=" + encodeURIComponent(visitId) : "")
        : null,
    ),
    // Results the guardian reported with the booking request this visit was
    // registered from; present once reception records the arrival.
    guardianReported = useResource<{
      guardianName: string;
      testResults: BookingTestResult[];
    }>(
      allowed && visitId
        ? "/staff/visits/" +
            encodeURIComponent(visitId) +
            "/booking-test-results"
        : null,
    ),
    guardianResults = guardianReported.data?.testResults || [],
    [create, setCreate] = useState(false),
    [tab, setTab] = useState<"doctor" | "external">("doctor"),
    tabsId = useId();
  const captureId = useId();
  const captureButtonRef = useRef<HTMLButtonElement>(null);
  const wasCreating = useRef(false);
  useEffect(() => {
    if (!create && wasCreating.current)
      captureButtonRef.current?.focus({ preventScroll: true });
    wasCreating.current = create;
  }, [create]);
  const [pendingSaves, setPendingSaves] = useState<Set<string>>(new Set());
  const visitGroups = pendingVisitTestGroups(
    tests.data || [],
    visitId,
    pendingSaves,
  );
  const doctorOrderCount = visitGroups.reduce(
    (count, group) => count + group.orders.length,
    0,
  );
  if (!allowed) return null;
  const captureButton = can("results.create") && !create && (
    <button
      ref={captureButtonRef}
      type="button"
      className={compact ? "primary" : undefined}
      aria-expanded={create}
      aria-controls={captureId}
      onClick={() => setCreate(true)}
    >
      {compact && <Plus size={18} aria-hidden="true" />}
      {ar ? "تسجيل نتيجة" : "Capture External Result"}
    </button>
  );
  return (
    <section className="visit-results">
      {compact && (
        <div className="visit-results-toolbar">
          <div
            className="visit-results-tabs"
            role="tablist"
            aria-label={ar ? "نوع نتائج الفحوصات" : "Test Result Categories"}
          >
            {(["doctor", "external"] as const).map((key, index) => {
              const Icon = key === "doctor" ? FlaskConical : FileText;
              const count =
                key === "doctor"
                  ? tests.data
                    ? doctorOrderCount
                    : undefined
                  : external.data
                    ? external.data.length + guardianResults.length
                    : undefined;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  id={tabsId + "-" + key + "-tab"}
                  aria-controls={tabsId + "-" + key + "-panel"}
                  aria-selected={tab === key}
                  tabIndex={tab === key ? 0 : -1}
                  onClick={() => setTab(key)}
                  onKeyDown={(event) => {
                    if (
                      !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                        event.key,
                      )
                    )
                      return;
                    event.preventDefault();
                    const next =
                      event.key === "Home"
                        ? "doctor"
                        : event.key === "End"
                          ? "external"
                          : index === 0
                            ? "external"
                            : "doctor";
                    setTab(next);
                    document
                      .getElementById(tabsId + "-" + next + "-tab")
                      ?.focus();
                  }}
                >
                  <Icon size={18} aria-hidden="true" />
                  {key === "doctor"
                    ? ar
                      ? "فحوصات الطبيب"
                      : "Doctor-Ordered Tests"
                    : ar
                      ? "فحوصات خارجية"
                      : "External Test Results"}
                  {count !== undefined && (
                    <span className="visit-results-count">{count}</span>
                  )}
                </button>
              );
            })}
          </div>
          {tab === "external" && captureButton}
        </div>
      )}
      <section
        className="visit-results-group"
        role={compact ? "tabpanel" : undefined}
        id={tabsId + "-doctor-panel"}
        aria-labelledby={compact ? tabsId + "-doctor-tab" : undefined}
        aria-label={
          compact ? undefined : ar ? "فحوصات الطبيب" : "Doctor-Ordered Tests"
        }
        hidden={compact && tab !== "doctor"}
      >
        {!visitGroups.length && !tests.loading && !tests.error && (
          <p data-empty-state="true" className="visit-results-empty">
            {tests.hasMore
              ? emptyDataText(ar, "clinicalLoadedHistory")
              : ar
                ? "لا توجد فحوصات مطلوبة في هذه الزيارة أو بانتظار النتيجة من زيارات سابقة."
                : "No tests were ordered in this visit or are awaiting results from earlier visits."}
          </p>
        )}
        {visitGroups.map((group) => (
          <div key={group.visitId} data-result-visit-id={group.visitId}>
            <ResultHistoryCard
              title={
                (ar ? "زيارة " : "Visit ") + fileDate(group.visitDate, lang)
              }
              headingActions={<VisitTestResultCounts orders={group.orders} />}
              compact
              visitSymbol={ar ? "<" : ">"}
              meta={
                <span>
                  {group.orders.length}{" "}
                  {ar ? "فحوصات" : group.orders.length === 1 ? "test" : "tests"}
                </span>
              }
            >
              <div className="clinical-investigations visit-result-orders">
                {group.orders.map((test) => (
                  <div
                    className="clinical-investigation-order"
                    data-order-id={test.id}
                    key={test.id}
                  >
                    <ClinicalTestOrder
                      test={test}
                      patientId={patientId}
                      resultVisitId={visitId}
                      compact
                      showVisitDate={false}
                      stale={tests.fetching || !!tests.error}
                      onSavePendingChange={(pending) =>
                        setPendingSaves((prior) => {
                          const next = new Set(prior);
                          if (pending) next.add(test.id);
                          else next.delete(test.id);
                          return next;
                        })
                      }
                      onSaved={tests.reload}
                    />
                  </div>
                ))}
              </div>
            </ResultHistoryCard>
          </div>
        ))}
        <State resource={tests}>{null}</State>
      </section>
      <section
        className="visit-results-group"
        role={compact ? "tabpanel" : undefined}
        id={tabsId + "-external-panel"}
        aria-labelledby={compact ? tabsId + "-external-tab" : undefined}
        aria-label={
          compact
            ? undefined
            : ar
              ? "نتائج فحوصات خارجية"
              : "External Test Results"
        }
        hidden={compact && tab !== "external"}
      >
        {!compact && (
          <div className="visit-results-group-heading">
            <div>
              <h4>{ar ? "نتائج فحوصات خارجية" : "External Test Results"}</h4>
            </div>
            {captureButton}
          </div>
        )}
        {create && can("results.create") && (
          <div className="clinical-investigations">
            <Card className="clinical-external-capture">
              <div id={captureId}>
                <ExternalResultForm
                  key={actor?.id + "|" + patientId + "|" + visitId}
                  patientId={patientId}
                  visitId={visitId}
                  captureAttachment
                  saveLabel={ar ? "حفظ" : "Save"}
                  onCancel={() => setCreate(false)}
                  onSaved={() => {
                    setCreate(false);
                    external.reload();
                  }}
                />
              </div>
            </Card>
          </div>
        )}
        {!!guardianResults.length && (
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
              results={guardianResults}
              lang={lang}
              portal="staff"
            />
          </section>
        )}
        <State resource={external}>
          {!external.data?.length && !guardianResults.length && (
            <p data-empty-state="true" className="visit-results-empty">
              {emptyDataText(
                ar,
                visitId
                  ? "clinicalVisitExternalResults"
                  : "clinicalPatientExternalResults",
              )}
            </p>
          )}
          {!!external.data?.length && (
            <TeamRecordedResultsHeading
              lang={lang}
              count={external.data.length}
            />
          )}
          {(external.data || []).map((x) => (
            <ExternalResultCard key={x.id} id={x.id} compact={compact} />
          ))}
        </State>
      </section>
      {compact && (
        <p className="visit-results-footer">
          <ShieldCheck size={17} aria-hidden="true" />
          {ar
            ? "تُحفظ النتائج مباشرة بعد التسجيل."
            : "Results are saved immediately after entry."}
        </p>
      )}
    </section>
  );
}
