import { emptyDataText } from "./i18n";
import { useId, useState } from "react";
import {
  CalendarDays,
  FileText,
  FlaskConical,
  Plus,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { api, field, parse, type Row } from "./api";
import { Field, State, useApp, useResource } from "./ui";
import { PreparationForm } from "./visit-preparation-form";
import {
  ExternalResultForm,
  ExternalResultCard,
  ResultUpload,
  type ExternalResult,
} from "./external-result-form";
import { Attachments } from "./communication";
import { ResultHistoryCard, resultStatusLabel } from "./result-history-card";
import { previousVisitTestOrders } from "./test-order-history";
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
  // Read patient history, then exclude current/unlinked orders from visit result entry.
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
      allowed ? "/staff/external-results" + query : null,
    ),
    [create, setCreate] = useState(false),
    [tab, setTab] = useState<"doctor" | "external">("doctor"),
    tabsId = useId();
  const doctorOrders = previousVisitTestOrders(tests.data || [], visitId);
  if (!allowed) return null;
  return (
    <section className="visit-results">
      {compact && (
        <div
          className="visit-results-tabs"
          role="tablist"
          aria-label={ar ? "نوع نتائج الفحوصات" : "Test result categories"}
        >
          {(["doctor", "external"] as const).map((key, index) => {
            const Icon = key === "doctor" ? FlaskConical : FileText;
            const count =
              key === "doctor"
                ? tests.data
                  ? doctorOrders.length
                  : undefined
                : external.data?.length;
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
                    : "Doctor-ordered tests"
                  : ar
                    ? "نتائج خارجية"
                    : "External test results"}
                {count !== undefined && (
                  <span className="visit-results-count">{count}</span>
                )}
              </button>
            );
          })}
        </div>
      )}
      <section
        className="visit-results-group"
        role={compact ? "tabpanel" : undefined}
        id={tabsId + "-doctor-panel"}
        aria-labelledby={compact ? tabsId + "-doctor-tab" : undefined}
        aria-label={
          compact
            ? undefined
            : ar
              ? "فحوصات طلبها الطبيب"
              : "Doctor-ordered tests"
        }
        hidden={compact && tab !== "doctor"}
      >
        <div className="visit-results-group-heading">
          <h4>{ar ? "فحوصات طلبها الطبيب" : "Doctor-ordered tests"}</h4>
          {compact && (
            <p>
              {ar
                ? "اختر فحصًا مطلوبًا من زيارة سابقة لإدخال نتيجته أو رفع تقريره."
                : "Choose a test from a previous visit to enter its result or upload its report."}
            </p>
          )}
        </div>
        <State resource={tests}>
          {!doctorOrders.length && (
            <p data-empty-state="true" className="visit-results-empty">
              {emptyDataText(
                ar,
                visitId
                  ? tests.hasMore
                    ? "clinicalLoadedHistory"
                    : "clinicalPriorVisitTestOrders"
                  : "clinicalPatientTestOrders",
              )}
            </p>
          )}
          {doctorOrders.map((test, index) => (
            <ResultHistoryCard
              key={test.id}
              title={test.name}
              compact={compact}
              status={
                compact || ar ? resultStatusLabel(test.status, ar) : test.status
              }
              defaultOpen={index === 0}
              meta={
                <>
                  {test.createdAt &&
                    Number.isFinite(Date.parse(test.createdAt)) && (
                      <span className="visit-result-date">
                        <CalendarDays size={14} aria-hidden="true" />
                        <time dateTime={test.createdAt} dir="ltr">
                          {new Intl.DateTimeFormat("en-GB", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                            timeZone: "Africa/Cairo",
                          }).format(new Date(test.createdAt))}
                        </time>
                      </span>
                    )}
                  <span>
                    {test.visitId
                      ? test.visitId === visitId
                        ? ar
                          ? "الزيارة الحالية"
                          : "Current visit"
                        : ar
                          ? "زيارة سابقة"
                          : "Previous visit"
                      : ar
                        ? "دون زيارة مرتبطة"
                        : "No linked visit"}
                  </span>
                </>
              }
            >
              {test.instructions && (
                <p className="visit-result-instructions">{test.instructions}</p>
              )}
              {parse(test.result)?.text && (
                <p className="preserve-lines">{parse(test.result).text}</p>
              )}
              <div className="visit-result-entry-grid">
                {(test.status === "ordered"
                  ? can("results.create") || can("clinical.create")
                  : can("results.capture") || can("clinical.write")) &&
                  test.status !== "cancelled" && (
                    <section className="visit-result-entry">
                      <h5>
                        <FileText size={17} aria-hidden="true" />
                        {ar ? "إدخال النتيجة" : "Enter result"}
                      </h5>
                      <PreparationForm
                        editFirst={test.status !== "ordered"}
                        draftKey={draftKey + ":test:" + test.id}
                        stage={
                          test.status === "ordered"
                            ? "result.capture"
                            : "result.correct"
                        }
                        recoveryReview={{
                          scope: [
                            patientId,
                            test.id,
                            test.patientId,
                            test.visitId,
                          ].join("|"),
                          read: async (id) => {
                            if (id !== test.id)
                              throw new Error(
                                "Result must retain its exact original order",
                              );
                            const current = await api<Row>(
                              "/staff/test-orders/" + encodeURIComponent(id),
                            );
                            if (
                              current.id !== test.id ||
                              field(current, "patientId") !==
                                (test.patientId || patientId) ||
                              (field(current, "visitId") || "") !==
                                (field(test, "visitId") || "") ||
                              !(Number(current.version) > 0)
                            )
                              throw new Error(
                                "Original order context/version mismatch",
                              );
                            return current;
                          },
                          onAdopt: () => tests.reload(),
                        }}
                        section="results"
                        version={test.version}
                        initial={{ text: parse(test.result)?.text || "" }}
                        path={"/staff/test-orders/" + test.id + "/result"}
                        label={
                          ar ? "حفظ النتيجة المستلمة" : "Save received result"
                        }
                        submitClassName="primary"
                        body={(v) => ({
                          version: v.__version,
                          result: { text: v.text },
                          reason: v.reason || undefined,
                        })}
                        onSaved={() => tests.reload()}
                      >
                        <Field
                          name="text"
                          label={ar ? "النتيجة المستلمة" : "Received result"}
                          type="textarea"
                          placeholder={
                            ar
                              ? "اكتب نتيجة الفحص هنا..."
                              : "Enter the test result..."
                          }
                          required
                        />
                        {test.status !== "ordered" && (
                          <Field
                            name="reason"
                            label={
                              ar
                                ? "سبب تصحيح النتيجة"
                                : "Result correction reason"
                            }
                          />
                        )}
                      </PreparationForm>
                    </section>
                  )}
                {can("attachments.upload") &&
                  test.status !== "cancelled" &&
                  (test.status === "ordered"
                    ? can("results.create") || can("clinical.create")
                    : can("results.capture") || can("clinical.write")) && (
                    <section className="visit-result-entry">
                      <h5>
                        <Upload size={17} aria-hidden="true" />
                        {ar ? "رفع تقرير الفحص" : "Upload test report"}
                      </h5>
                      <ResultUpload
                        compact={compact}
                        patientId={test.patientId || patientId}
                        visitId={field(test, "visitId") || undefined}
                        testOrderId={test.id}
                        onSaved={() => tests.reload()}
                      />
                    </section>
                  )}
              </div>
              {(can("attachments.upload") ||
                can("results.read") ||
                can("results.create") ||
                can("results.capture") ||
                can("clinical.read")) && (
                <Attachments
                  patientId={test.patientId || patientId}
                  testOrderId={test.id}
                  readOnly
                />
              )}
            </ResultHistoryCard>
          ))}
        </State>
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
              : "External test results"
        }
        hidden={compact && tab !== "external"}
      >
        <div className="visit-results-group-heading">
          <div>
            <h4>{ar ? "نتائج فحوصات خارجية" : "External test results"}</h4>
            {compact && (
              <p>
                {ar
                  ? "نتائج وتقارير أُجريت خارج العيادة."
                  : "Results and reports from outside the clinic."}
              </p>
            )}
          </div>
          {can("results.create") && (
            <button
              type="button"
              className={compact ? "primary" : undefined}
              aria-expanded={create}
              onClick={() => setCreate((v) => !v)}
            >
              {compact && <Plus size={18} aria-hidden="true" />}
              {ar ? "تسجيل نتيجة خارجية" : "Capture external result"}
            </button>
          )}
        </div>
        {create && can("results.create") && (
          <div className="visit-results-external-form">
            {compact && (
              <div className="visit-results-external-heading">
                <h4>
                  <FileText size={20} aria-hidden="true" />
                  {ar ? "تسجيل نتيجة خارجية" : "Capture external result"}
                </h4>
                <button type="button" onClick={() => setCreate(false)}>
                  {ar ? "إلغاء" : "Cancel"}
                </button>
              </div>
            )}
            {can("attachments.upload") && (
              <p>
                {ar
                  ? "احفظ بيانات النتيجة، ثم ارفع ملفها من بطاقة النتيجة."
                  : "Save the result details, then upload its document from the result card."}
              </p>
            )}
            <ExternalResultForm
              patientId={patientId}
              visitId={visitId}
              onSaved={() => {
                setCreate(false);
                external.reload();
              }}
            />
          </div>
        )}
        <State resource={external}>
          {!external.data?.length && (
            <p data-empty-state="true" className="visit-results-empty">
              {emptyDataText(ar, "clinicalPatientExternalResults")}
            </p>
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
