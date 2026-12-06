import { emptyDataText } from "../shared/i18n";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { FileText, FlaskConical, Plus } from "lucide-react";
import { api, field, type Row } from "../shared/api";
import { hasPermission } from "../workspaces/workspace-model";
import {
  ExternalResultCard,
  ExternalResultForm,
  type ExternalResult,
} from "../investigations/external-result-form";
import { ClinicalTestOrder } from "./clinical-test-order";
import { ClinicalVisitTestRequest } from "./clinical-visit-test-request";
import {
  InvestigationPicker,
  investigationName,
  investigationMatchesName,
} from "../investigations/investigation-picker";
import { Card, CommandForm, Field, State, useApp, useResource } from "../shared/ui";
import {
  groupTestOrdersByVisit,
  previousVisitTestOrders,
} from "../investigations/test-order-history";
import { ResultHistoryCard } from "../investigations/result-history-card";
import { VisitTestResultCounts } from "../investigations/visit-test-result-counts";
import { fileDate } from "../patients/patient-file-date";
import {
  BookingTestResultsList,
  TeamRecordedResultsHeading,
} from "../investigations/booking-test-results";
import type { BookingTestResult } from "../reception/reception-model";
import "./clinical-investigations.css";
import "../investigations/visit-results.css";

export function ClinicalInvestigations({
  patientId,
  visitId,
  orders,
  visits,
}: {
  patientId: string;
  visitId: string;
  orders: ReturnType<typeof useResource<Row[]>>;
  visits: Row[];
}) {
  const { actor, lang } = useApp(),
    ar = lang === "ar";
  const can = (permission: string) => hasPermission(actor, permission);
  // During a visit, only the external results recorded for that visit.
  const external = useResource<ExternalResult[]>(
    ["clinical.read", "results.read", "results.create", "results.capture"].some(
      can,
    )
      ? `/staff/external-results?patientId=${encodeURIComponent(patientId)}` +
          (visitId ? `&visitId=${encodeURIComponent(visitId)}` : "")
      : null,
  );
  // Results the guardian reported with the booking request this visit was
  // registered from, shown read-only beside the clinic's own records.
  const guardianReported = useResource<{ testResults: BookingTestResult[] }>(
    visitId && ["clinical.read", "results.capture"].some(can)
      ? `/staff/visits/${encodeURIComponent(visitId)}/booking-test-results`
      : null,
  );
  const guardianResults = guardianReported.data?.testResults || [];
  const [creating, setCreating] = useState(false);
  const captureButton = useRef<HTMLButtonElement>(null);
  const wasCreating = useRef(false);
  useEffect(() => {
    if (!creating && wasCreating.current)
      captureButton.current?.focus({ preventScroll: true });
    wasCreating.current = creating;
  }, [creating]);
  const captureId = useId();
  const [activeRequests, setActiveRequests] = useState<Set<string>>(new Set());
  const onRequestActionChange = useCallback((id: string, active: boolean) => {
    setActiveRequests((previous) => {
      if (previous.has(id) === active) return previous;
      const next = new Set(previous);
      if (active) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const currentOrders = (orders.data || []).filter(
    (order) =>
      visitId &&
      field(order, "visitId") === visitId &&
      (order.status !== "cancelled" || activeRequests.has(order.id)),
  );
  const previousOrders = previousVisitTestOrders(orders.data || [], visitId);
  // Results already recorded for this visit's orders (e.g. by reception) are
  // listed with the ordered-test results, above earlier visits.
  const currentResults = (orders.data || []).filter(
    (order) =>
      visitId &&
      field(order, "visitId") === visitId &&
      order.status === "resulted",
  );
  const visitGroups = groupTestOrdersByVisit(
    [...currentResults, ...previousOrders],
    visits,
  );
  return (
    <div className="clinical-investigations">
      <TestRequestForm patientId={patientId} visitId={visitId} newTitle />
      {currentOrders.length > 0 && (
        <section
          className="clinical-investigation-section"
          aria-label={ar ? "طلبات فحوصات الزيارة" : "Visit Test Requests"}
        >
          <header className="clinical-investigations-heading">
            <div className="clinical-investigations-title">
              <span className="clinical-investigations-icon">
                <FlaskConical size={22} aria-hidden="true" />
              </span>
              <div>
                <h3>{ar ? "طلبات فحوصات الزيارة" : "Visit Test Requests"}</h3>
                <p>
                  {ar
                    ? "الفحوصات المطلوبة خلال هذه الزيارة وملاحظاتها."
                    : "Tests requested during this visit and their notes."}
                </p>
              </div>
            </div>
          </header>
          <div className="clinical-investigation-results clinical-current-test-requests">
            {currentOrders.map((order) => (
              <div
                className="clinical-investigation-order"
                key={order.id}
                data-order-id={order.id}
                data-status={order.status}
              >
                <ClinicalVisitTestRequest
                  order={order}
                  stale={orders.fetching || !!orders.error}
                  onSaved={orders.reload}
                  onActionChange={onRequestActionChange}
                />
              </div>
            ))}
          </div>
        </section>
      )}
      <section
        className="clinical-investigation-section"
        aria-label={ar ? "نتائج الفحوصات المطلوبة" : "Ordered Test Results"}
      >
        <header className="clinical-investigations-heading">
          <div className="clinical-investigations-title">
            <span className="clinical-investigations-icon">
              <FlaskConical size={22} aria-hidden="true" />
            </span>
            <div>
              <h3>{ar ? "نتائج الفحوصات المطلوبة" : "Ordered Test Results"}</h3>
              <p>
                {ar
                  ? "نتائج فحوصات هذه الزيارة المسجلة، والفحوصات المطلوبة من زيارات سابقة ونتائجها."
                  : "Recorded results for this visit's tests, and test orders and results from previous visits."}
              </p>
            </div>
          </div>
        </header>
        <div className="clinical-investigation-results clinical-ordered-test-results visit-test-groups">
          {!visitGroups.length && !orders.loading && !orders.error && (
            <div
              data-empty-state="true"
              className="clinical-investigations-empty muted"
            >
              <p>
                {emptyDataText(
                  ar,
                  visitId
                    ? orders.hasMore
                      ? "clinicalLoadedHistory"
                      : "clinicalPriorVisitTestOrders"
                    : "clinicalPatientTestOrders",
                )}
              </p>
            </div>
          )}
          {visitGroups.map((group) => (
            <div key={group.visitId} data-result-visit-id={group.visitId}>
              <ResultHistoryCard
                title={
                  (ar ? "زيارة " : "Visit ") + fileDate(group.visitDate, lang)
                }
                compact
                visitSymbol={ar ? "<" : ">"}
                headingActions={<VisitTestResultCounts orders={group.orders} />}
                meta={
                  <span>
                    {group.orders.length}{" "}
                    {ar
                      ? "فحوصات"
                      : group.orders.length === 1
                        ? "test"
                        : "tests"}
                  </span>
                }
              >
                <div className="clinical-investigation-results clinical-ordered-test-results">
                  {group.orders.map((order) => (
                    <div
                      key={order.id}
                      className="clinical-investigation-order"
                      data-order-id={order.id}
                      data-status={order.status}
                    >
                      <ClinicalTestOrder
                        test={order}
                        patientId={patientId}
                        resultVisitId={visitId}
                        compact
                        showVisitDate={false}
                        stale={orders.fetching || !!orders.error}
                        onSaved={orders.reload}
                      />
                    </div>
                  ))}
                </div>
              </ResultHistoryCard>
            </div>
          ))}
        </div>
        <State
          resource={orders}
          moreLabel={ar ? "تحميل فحوصات أقدم" : "Load Older Tests"}
        >
          {null}
        </State>
      </section>
      <section
        className="clinical-investigation-section"
        aria-label={ar ? "نتائج الفحوصات الخارجية" : "External Test Results"}
      >
        <header className="clinical-investigations-heading">
          <div className="clinical-investigations-title">
            <span className="clinical-investigations-icon">
              <FileText size={22} aria-hidden="true" />
            </span>
            <div>
              <h3>
                {ar ? "نتائج الفحوصات الخارجية" : "External Test Results"}
              </h3>
              <p>
                {visitId
                  ? ar
                    ? "تقارير ونتائج الفحوصات التي أُجريت خارج العيادة والمسجلة في هذه الزيارة."
                    : "Reports and test results from outside the clinic recorded in this visit."
                  : ar
                    ? "تقارير ونتائج الفحوصات التي أُجريت خارج العيادة."
                    : "Reports and test results from outside the clinic."}
              </p>
            </div>
          </div>
          {can("results.create") && !creating && (
            <button
              ref={captureButton}
              type="button"
              aria-expanded={creating}
              aria-controls={captureId}
              onClick={() => setCreating(true)}
            >
              <Plus size={16} aria-hidden="true" />
              {ar ? "تسجيل نتيجة" : "Capture External Result"}
            </button>
          )}
        </header>
        {creating && can("results.create") && (
          <Card className="clinical-external-capture">
            <div id={captureId}>
              <ExternalResultForm
                key={actor?.id + "|" + patientId + "|" + visitId}
                patientId={patientId}
                visitId={visitId}
                captureAttachment
                saveLabel={ar ? "حفظ" : "Save"}
                onCancel={() => setCreating(false)}
                onSaved={() => {
                  setCreating(false);
                  external.reload();
                }}
              />
            </div>
          </Card>
        )}
        <State resource={external}>
          <div className="clinical-investigation-results clinical-external-results visit-test-groups">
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
            {!external.data?.length && !guardianResults.length && (
              <div
                data-empty-state="true"
                className="clinical-investigations-empty muted"
              >
                <p>
                  {emptyDataText(
                    ar,
                    visitId
                      ? "clinicalVisitExternalResults"
                      : "clinicalPatientExternalResults",
                  )}
                </p>
              </div>
            )}
            {!!external.data?.length && (
              <TeamRecordedResultsHeading
                lang={lang}
                count={external.data.length}
              />
            )}
            {(external.data || []).map((result) => (
              <ExternalResultCard key={result.id} id={result.id} clinical />
            ))}
          </div>
        </State>
      </section>
    </div>
  );
}

export function TestRequestForm({
  patientId,
  visitId,
  newTitle = false,
}: {
  patientId: string;
  visitId?: string;
  newTitle?: boolean;
}) {
  const { actor, lang, t, changed } = useApp(),
    ar = lang === "ar";
  const [selectedTests, setSelectedTests] = useState<Row[]>([]);
  const [query, setQuery] = useState("");
  if (!hasPermission(actor, "clinical.create")) return null;
  return (
    <Card
      className={newTitle ? "clinical-investigation-request" : ""}
      title={
        newTitle ? (
          <>
            <Plus size={21} aria-hidden="true" />
            {ar ? "طلب فحص جديد" : "Order a New Test"}
          </>
        ) : ar ? (
          "طلب فحص"
        ) : (
          "Order Test"
        )
      }
    >
      {newTitle && (
        <p className="clinical-investigation-request-hint">
          {ar
            ? "اختر الفحوصات من القائمة أو أدخل اسم الفحص، ثم أضف الملاحظات."
            : "Choose tests or enter a test name, then add notes."}
        </p>
      )}
      <CommandForm
        className="clinical-test-request-form"
        autoComplete="off"
        onSubmit={async ({ investigationName: manualName, ...values }) => {
          const pending = selectedTests.map((item) => ({
            id: item.id,
            name: investigationName(item, ar),
            category: item.category?.trim() || "other",
          }));
          const name = manualName.trim();
          if (name) {
            if (
              selectedTests.some((item) => investigationMatchesName(item, name))
            )
              setQuery("");
            else pending.push({ id: "", name, category: "other" });
          }
          let saved = 0;
          try {
            for (const item of pending) {
              await api("/staff/test-orders", "POST", {
                ...values,
                name: item.name,
                category: item.category,
                patientId,
                visitId: visitId || undefined,
              });
              saved++;
              setSelectedTests((current) =>
                current.filter((selected) => selected.id !== item.id),
              );
            }
          } catch (failure) {
            if (saved) changed();
            throw failure;
          }
        }}
      >
        <InvestigationPicker
          multiple
          selectedItems={selectedTests}
          onSelectionChange={setSelectedTests}
          queryValue={query}
          onQueryChange={setQuery}
          onReset={() => {
            setSelectedTests([]);
            setQuery("");
          }}
        />
        <Field
          name="instructions"
          label={t("notes")}
          type="textarea"
          rows={1}
        />
      </CommandForm>
    </Card>
  );
}
