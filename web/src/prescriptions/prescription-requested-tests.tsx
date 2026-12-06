import { FlaskConical } from "lucide-react";
import { parse, type Row } from "../shared/api";
import { State, useApp, useResource } from "../shared/ui";
import { hasPermission } from "../workspaces/workspace-model";
import { investigationCategoryLabel } from "../investigations/investigation-categories";

/** Read the saved prescription selection, rather than the currently open visit. */
export function PrescriptionRequestedTests({ record }: { record: Row }) {
  const { actor, lang } = useApp(),
    ar = lang === "ar";
  const body = parse(record.body) || {};
  // Older prescriptions predate explicit selection and include all eligible tests.
  const selected = Array.isArray(body.selectedTestOrderIds)
    ? new Set<string>(body.selectedTestOrderIds)
    : undefined;
  const guardian = actor?.portal === "guardian";
  const mayRead =
    guardian ||
    (actor?.portal === "staff" &&
      [
        "clinical.read",
        "clinical.create",
        "clinical.write",
        "results.read",
        "results.create",
        "results.capture",
      ].some((permission) => hasPermission(actor, permission)));
  const linked = !!record.patientId && !!record.visitId;
  const emptySelection = selected?.size === 0;
  const orders = useResource<Row[]>(
    mayRead && linked && !emptySelection
      ? `/${guardian ? "guardian" : "staff"}/test-orders?patientId=${encodeURIComponent(record.patientId)}&visitId=${encodeURIComponent(record.visitId)}${guardian ? "&requested=1" : ""}`
      : null,
    "all",
  );
  const tests = (orders.data || [])
    .filter(
      (test) =>
        test.visitId === record.visitId &&
        (test.status === "ordered" || test.status === "resulted") &&
        !test.restricted &&
        (!selected || selected.has(test.id)),
    )
    .sort(
      (a, b) =>
        String(a.createdAt || "").localeCompare(String(b.createdAt || "")) ||
        String(a.id).localeCompare(String(b.id)),
    );
  const title = ar ? "الفحوصات المطلوبة" : "Requested Tests";
  return (
    <section className="prescription-requested-tests" aria-label={title}>
      <h3>
        <FlaskConical size={18} aria-hidden="true" />
        {title}
      </h3>
      {!mayRead && linked && !emptySelection ? (
        <p className="muted">
          {ar
            ? "الفحوصات المطلوبة غير متاحة لهذا الحساب."
            : "Requested tests are not available to this account."}
        </p>
      ) : (
        <State resource={orders}>
          {tests.length ? (
            <ul>
              {tests.map((test) => (
                <li key={test.id}>
                  <dl>
                    <div>
                      <dt>{ar ? "الفحص:" : "Test:"}</dt>
                      <dd>
                        <strong>
                          <bdi dir="auto">{test.name || "—"}</bdi>
                        </strong>
                      </dd>
                    </div>
                    <div>
                      <dt>{ar ? "الفئة:" : "Category:"}</dt>
                      <dd>
                        <bdi dir="auto">
                          {investigationCategoryLabel(
                            test.category?.trim() || "other",
                            ar,
                          )}
                        </bdi>
                      </dd>
                    </div>
                    <div>
                      <dt>{ar ? "ملاحظات:" : "Notes:"}</dt>
                      <dd>
                        <bdi dir="auto">
                          {test.instructions || test.notes || "—"}
                        </bdi>
                      </dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted" data-empty-state="true">
              {emptySelection
                ? ar
                  ? "لا توجد فحوصات مختارة لهذه الروشتة."
                  : "No tests selected for this prescription."
                : ar
                  ? "لا توجد فحوصات مطلوبة متاحة للعرض لهذه الروشتة."
                  : "No requested tests are available for this prescription."}
            </p>
          )}
        </State>
      )}
    </section>
  );
}
