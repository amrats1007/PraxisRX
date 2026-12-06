import { useOperationFeedback } from "../shared/operation-feedback";
import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Trash2 } from "lucide-react";
import { api, ApiError, type Row } from "../shared/api";
import { ActionButton } from "../shared/action-button";
import {
  ApplicationScope,
  useApplicationOperation,
} from "../access/application-access";
import { GuardianReportedTestResult } from "./clinical-test-order";
import { investigationCategoryLabel } from "../investigations/investigation-categories";
import { InvestigationPicker } from "../investigations/investigation-picker";
import { Card, CommandForm, Field, useApp } from "../shared/ui";

export function ClinicalVisitTestRequest({
  order,
  stale,
  onSaved,
  onActionChange,
}: {
  order: Row;
  stale: boolean;
  onSaved: () => void;
  onActionChange: (id: string, active: boolean) => void;
}) {
  const { actor, lang, online, t, notify, changed } = useApp();
  const ar = lang === "ar";
  const editAllowed = useApplicationOperation("clinical.write", "clinical");
  const deleteAllowed = useApplicationOperation("clinical.delete", "clinical");
  const mutable = order.status === "ordered";
  const [action, setAction] = useState<{
    kind: "edit";
    source: Row;
  } | null>(null);
  const [category, setCategory] = useState("other");
  const [busy, setBusy] = useState(false);
  const deleting = useRef(false);
  const [error, setError, reportError, inlineError] = useOperationFeedback();
  useEffect(() => {
    setAction(null);
    setError("");
    onActionChange(order.id, false);
    return () => onActionChange(order.id, false);
  }, [actor?.id, order.id, onActionChange]);
  const cancel = () => {
    if (busy) return;
    setAction(null);
    setError("");
    onActionChange(order.id, false);
  };
  const begin = () => {
    setCategory(order.category?.trim() || "other");
    setError("");
    setAction({ kind: "edit", source: { ...order } });
    onActionChange(order.id, true);
  };
  const remove = async () => {
    if (
      deleting.current ||
      busy ||
      stale ||
      !online ||
      !mutable ||
      !deleteAllowed
    )
      return;
    deleting.current = true;
    setBusy(true);
    setError("");
    onActionChange(order.id, true);
    try {
      await api(
        `/staff/test-orders/${encodeURIComponent(order.id)}/cancel`,
        "POST",
        { version: order.version },
      );
      notify(t("success"));
      changed();
      onSaved();
    } catch (failure) {
      reportError(failure);

      if (failure instanceof ApiError && failure.httpStatus === 409) onSaved();
    } finally {
      deleting.current = false;
      setBusy(false);
      onActionChange(order.id, false);
    }
  };
  const active = action;
  const conflictMessage = !mutable
    ? ar
      ? "تغيرت حالة الطلب. يمكنك مراجعة بياناتك المدخلة ثم إلغاء التعديل."
      : "The request status changed. You can review your entered details and then cancel the edit."
    : "";
  return (
    <Card>
      <div className="clinical-current-test-request-heading">
        <dl className="clinical-ordered-test-meta clinical-current-test-meta">
          <div>
            <dt>{ar ? "الفحص:" : "Test:"}</dt>
            <dd>
              <h4 dir="auto">{order.name}</h4>
            </dd>
          </div>
          <div>
            <dt>{ar ? "الفئة:" : "Category:"}</dt>
            <dd>
              <bdi dir="auto">
                {investigationCategoryLabel(
                  order.category?.trim() || "other",
                  ar,
                )}
              </bdi>
            </dd>
          </div>
          <div>
            <dt>{ar ? "ملاحظات:" : "Notes:"}</dt>
            <dd>
              <bdi dir="auto">{order.instructions || "—"}</bdi>
            </dd>
          </div>
        </dl>
        {!active && mutable && (editAllowed || deleteAllowed) && (
          <div className="clinical-test-request-actions">
            {editAllowed && (
              <ActionButton
                action="edit"
                iconOnly
                type="button"
                aria-label={ar ? "تعديل" : "Edit"}
                data-tooltip={ar ? "تعديل" : "Edit"}
                disabled={stale || busy || !online}
                onClick={begin}
              />
            )}
            {deleteAllowed && (
              <button
                data-action="delete"
                type="button"
                className="danger"
                aria-label={ar ? "حذف" : "Delete"}
                data-tooltip={ar ? "حذف" : "Delete"}
                disabled={stale || busy || !online}
                aria-busy={busy || undefined}
                onClick={() => void remove()}
              >
                {busy ? (
                  <LoaderCircle size={17} className="spin" aria-hidden="true" />
                ) : (
                  <Trash2 size={17} aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        )}
      </div>
      <GuardianReportedTestResult order={order} />
      {!active && inlineError && <p role="alert">{inlineError}</p>}
      {active && (
        <ApplicationScope id="clinical">
          <CommandForm
            submitAction="save"
            key={action.kind}
            className="clinical-test-request-form clinical-test-request-edit"
            ariaLabel={ar ? "تعديل طلب الفحص" : "Edit Test Request"}
            minimumLevel={3}
            disabled={stale || busy || !mutable || !editAllowed}
            submitLabel={t("save")}
            actionControls={
              <ActionButton
                action="cancel"
                type="button"
                disabled={busy}
                onClick={cancel}
              >
                {t("cancel")}
              </ActionButton>
            }
            onSubmit={async (values) => {
              setBusy(true);
              setError("");
              try {
                await api(
                  `/staff/test-orders/${encodeURIComponent(action.source.id)}/update`,
                  "POST",
                  {
                    version: action.source.version,
                    name: values.investigationName.trim(),
                    category,
                    instructions: values.instructions,
                  },
                );
                setAction(null);
                onActionChange(order.id, false);
                onSaved();
              } catch (failure) {
                reportError(failure);
                if (failure instanceof ApiError && failure.httpStatus === 409)
                  onSaved();
                throw failure;
              } finally {
                setBusy(false);
              }
            }}
          >
            <>
              <InvestigationPicker
                defaultValue={action.source.name}
                onSelect={(item) =>
                  setCategory(item.category?.trim() || "other")
                }
                onQueryChange={() => setCategory("other")}
              />
              <Field
                name="instructions"
                label={t("notes")}
                type="textarea"
                defaultValue={action.source.instructions || ""}
                rows={1}
              />
            </>
            {(inlineError || conflictMessage) && (
              <p className="wide" role="alert">
                {conflictMessage || inlineError}
              </p>
            )}
          </CommandForm>
        </ApplicationScope>
      )}
    </Card>
  );
}
