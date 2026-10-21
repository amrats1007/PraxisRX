import { useState } from "react";
import { Plus } from "lucide-react";
import { api, type Row } from "./api";
import { hasPermission } from "./workspace-model";
import {
  ExternalResultCard,
  ExternalResultForm,
  type ExternalResult,
} from "./external-result-form";
import { ClinicalTestOrder } from "./clinical-test-order";
import { Card, CommandForm, Field, State, useApp, useResource } from "./ui";
import { fileDateTime } from "./patient-file-date";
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
  const { actor, lang } = useApp(),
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
  return (
    <div className="clinical-investigations">
      <section
        aria-label={ar ? "نتائج الفحوصات الخارجية" : "External test results"}
      >
        <header className="clinical-investigations-heading">
          <h3>{ar ? "نتائج الفحوصات الخارجية" : "External test results"}</h3>
          {can("results.create") && (
            <button
              type="button"
              aria-expanded={creating}
              onClick={() => setCreating(!creating)}
            >
              <Plus size={16} aria-hidden="true" />
              {ar ? "تسجيل نتيجة خارجية" : "Capture external result"}
            </button>
          )}
        </header>
        {creating && can("results.create") && (
          <Card>
            <ExternalResultForm
              patientId={patientId}
              visitId={visitId}
              onSaved={() => {
                setCreating(false);
                external.reload();
              }}
            />
          </Card>
        )}
        <State resource={external}>
          {!external.data?.length && (
            <p className="muted">
              {ar
                ? "لا توجد فحوصات خارجية مسجلة للمريض."
                : "No external tests recorded for this patient."}
            </p>
          )}
          {(external.data || []).map((result) => (
            <ExternalResultCard key={result.id} id={result.id} clinical />
          ))}
        </State>
      </section>
      <section
        aria-label={ar ? "نتائج الفحوصات المطلوبة" : "Ordered test results"}
      >
        <header className="clinical-investigations-heading">
          <h3>{ar ? "نتائج الفحوصات المطلوبة" : "Ordered test results"}</h3>
        </header>
        <State
          resource={orders}
          moreLabel={ar ? "تحميل فحوصات أقدم" : "Load older tests"}
        >
          {!orders.data?.length && (
            <p className="muted">
              {ar
                ? "لا توجد فحوصات مطلوبة للمريض."
                : "No ordered tests for this patient."}
            </p>
          )}
          {(orders.data || []).map((order) => (
            <div key={order.id} className="clinical-investigation-order">
              <p className="clinical-investigation-context muted">
                <span>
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
                {order.createdAt && (
                  <time dateTime={order.createdAt} dir="ltr">
                    {fileDateTime(order.createdAt, lang)}
                  </time>
                )}
              </p>
              <ClinicalTestOrder
                test={order}
                patientId={patientId}
                onSaved={orders.reload}
              />
            </div>
          ))}
        </State>
      </section>
      <TestRequestForm patientId={patientId} visitId={visitId} newTitle />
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
  if (!hasPermission(actor, "clinical.create")) return null;
  return (
    <Card
      title={
        newTitle
          ? ar
            ? "طلب فحص جديد"
            : "Order a new test"
          : ar
            ? "طلب فحص"
            : "Order test"
      }
    >
      <CommandForm
        onSubmit={(values) =>
          api("/staff/test-orders", "POST", {
            ...values,
            patientId,
            visitId: visitId || undefined,
          })
        }
      >
        <Field
          name="name"
          label={t("name")}
          required
          list="praxisrx-investigations"
        />
        <Field
          name="category"
          label={ar ? "الفئة" : "Category"}
          required
          options={["laboratory", "imaging", "other"].map((value) => ({
            value,
            label: t(value),
          }))}
        />
        <Field name="instructions" label={t("notes")} type="textarea" />
      </CommandForm>
    </Card>
  );
}
