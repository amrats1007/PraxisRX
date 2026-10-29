import { emptyDataText } from "./i18n";
import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, FileText, FlaskConical, Plus } from "lucide-react";
import { api, field, type Row } from "./api";
import { hasPermission } from "./workspace-model";
import {
  ExternalResultCard,
  ExternalResultForm,
  type ExternalResult,
} from "./external-result-form";
import { ClinicalTestOrder } from "./clinical-test-order";
import { InvestigationPicker } from "./investigation-picker";
import { investigationCategoryLabel } from "./investigation-categories";
import {
  Badge,
  Card,
  CommandForm,
  Field,
  State,
  useApp,
  useResource,
} from "./ui";
import { LocalizedDateTime } from "./localized-date-time";
import { resultStatusLabel } from "./result-history-card";
import { previousVisitTestOrders } from "./test-order-history";
import "./clinical-investigations.css";

export function ClinicalInvestigations({
  patientId,
  visitId,
  orders,
}: {
  patientId: string;
  visitId: string;
  orders: ReturnType<typeof useResource<Row[]>>;
}) {
  const { actor, lang, t } = useApp(),
    ar = lang === "ar";
  const can = (permission: string) => hasPermission(actor, permission);
  const external = useResource<ExternalResult[]>(
    ["clinical.read", "results.read", "results.create", "results.capture"].some(
      can,
    )
      ? `/staff/external-results?patientId=${encodeURIComponent(patientId)}`
      : null,
  );
  const [creating, setCreating] = useState(false);
  const captureButton = useRef<HTMLButtonElement>(null);
  const wasCreating = useRef(false);
  useEffect(() => {
    if (!creating && wasCreating.current)
      captureButton.current?.focus({ preventScroll: true });
    wasCreating.current = creating;
  }, [creating]);
  const captureId = useId();
  const currentOrders = (orders.data || []).filter(
    (order) => visitId && field(order, "visitId") === visitId,
  );
  const previousOrders = previousVisitTestOrders(orders.data || [], visitId);
  return (
    <div className="clinical-investigations">
      <TestRequestForm patientId={patientId} visitId={visitId} newTitle />
      {currentOrders.length > 0 && !orders.loading && !orders.error && (
        <section
          className="clinical-investigation-section"
          aria-label={
            ar ? "طلبات فحوصات الزيارة الحالية" : "Current visit test requests"
          }
        >
          <header className="clinical-investigations-heading">
            <div className="clinical-investigations-title">
              <span className="clinical-investigations-icon">
                <FlaskConical size={22} aria-hidden="true" />
              </span>
              <div>
                <h3>
                  {ar
                    ? "طلبات فحوصات الزيارة الحالية"
                    : "Current visit test requests"}
                </h3>
              </div>
            </div>
          </header>
          <div className="clinical-investigation-results">
            {currentOrders.map((order) => (
              <div
                className="clinical-investigation-order"
                key={order.id}
                data-order-id={order.id}
                data-status={order.status}
              >
                <div className="clinical-investigation-context">
                  <span
                    className="clinical-investigation-visit"
                    data-current="true"
                  >
                    <CalendarDays size={14} aria-hidden="true" />
                    {ar ? "الزيارة الحالية" : "Current visit"}
                  </span>
                  {order.category && (
                    <span>
                      {investigationCategoryLabel(order.category, ar)}
                    </span>
                  )}
                  {field(order, "createdAt") && (
                    <LocalizedDateTime
                      value={field(order, "createdAt")}
                      lang={lang}
                    />
                  )}
                </div>
                <Card
                  title={order.name}
                  aside={<Badge>{resultStatusLabel(order.status, ar)}</Badge>}
                >
                  {order.instructions && (
                    <p className="preserve-lines">{order.instructions}</p>
                  )}
                </Card>
              </div>
            ))}
          </div>
        </section>
      )}
      <section
        className="clinical-investigation-section"
        aria-label={ar ? "نتائج الفحوصات المطلوبة" : "Ordered test results"}
      >
        <header className="clinical-investigations-heading">
          <div className="clinical-investigations-title">
            <span className="clinical-investigations-icon">
              <FlaskConical size={22} aria-hidden="true" />
            </span>
            <div>
              <h3>{ar ? "نتائج الفحوصات المطلوبة" : "Ordered test results"}</h3>
              <p>
                {ar
                  ? "الفحوصات المطلوبة من زيارات سابقة ونتائجها."
                  : "Test orders and results from previous visits."}
              </p>
            </div>
          </div>
        </header>
        <State
          resource={orders}
          moreLabel={ar ? "تحميل فحوصات أقدم" : "Load older tests"}
        >
          <div className="clinical-investigation-results">
            {!previousOrders.length && (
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
            {previousOrders.map((order) => (
              <div
                key={order.id}
                className="clinical-investigation-order"
                data-status={order.status}
              >
                <div className="clinical-investigation-context">
                  <span
                    className="clinical-investigation-visit"
                    data-current={order.visitId === visitId}
                  >
                    <CalendarDays size={14} aria-hidden="true" />
                    {order.visitId
                      ? order.visitId === visitId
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
                  {order.category && <span>{t(order.category)}</span>}
                  {order.createdAt && (
                    <LocalizedDateTime value={order.createdAt} lang={lang} />
                  )}
                </div>
                <ClinicalTestOrder
                  test={order}
                  patientId={patientId}
                  onSaved={orders.reload}
                />
              </div>
            ))}
          </div>
        </State>
      </section>
      <section
        className="clinical-investigation-section"
        aria-label={ar ? "نتائج الفحوصات الخارجية" : "External test results"}
      >
        <header className="clinical-investigations-heading">
          <div className="clinical-investigations-title">
            <span className="clinical-investigations-icon">
              <FileText size={22} aria-hidden="true" />
            </span>
            <div>
              <h3>
                {ar ? "نتائج الفحوصات الخارجية" : "External test results"}
              </h3>
              <p>
                {ar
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
              {ar ? "تسجيل نتيجة خارجية" : "Capture external result"}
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
          <div className="clinical-investigation-results">
            {!external.data?.length && (
              <div
                data-empty-state="true"
                className="clinical-investigations-empty muted"
              >
                <p>{emptyDataText(ar, "clinicalPatientExternalResults")}</p>
              </div>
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
  const { actor, lang, t } = useApp(),
    ar = lang === "ar";
  const [category, setCategory] = useState("other");
  if (!hasPermission(actor, "clinical.create")) return null;
  return (
    <Card
      className={newTitle ? "clinical-investigation-request" : ""}
      title={
        newTitle ? (
          <>
            <Plus size={21} aria-hidden="true" />
            {ar ? "طلب فحص جديد" : "Order a new test"}
          </>
        ) : ar ? (
          "طلب فحص"
        ) : (
          "Order test"
        )
      }
    >
      {newTitle && (
        <p className="clinical-investigation-request-hint">
          {ar
            ? "اختر الفحص من القائمة أو أدخل اسمه، ثم أضف الملاحظات."
            : "Choose a test or enter its name, then add notes."}
        </p>
      )}
      <CommandForm
        className="clinical-test-request-form"
        autoComplete="off"
        onSubmit={({ investigationName, ...values }) =>
          api("/staff/test-orders", "POST", {
            ...values,
            name: investigationName.trim(),
            category,
            patientId,
            visitId: visitId || undefined,
          })
        }
      >
        <InvestigationPicker
          onSelect={(item) => setCategory(item.category?.trim() || "other")}
          onQueryChange={() => setCategory("other")}
          onReset={() => setCategory("other")}
        />
        <Field name="instructions" label={t("notes")} type="textarea" />
      </CommandForm>
    </Card>
  );
}
