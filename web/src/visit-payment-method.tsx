import { useState } from "react";
import type { ReceptionRow } from "./reception-model";
import { useApp } from "./ui";
import { PreparationForm, usePreparationDraft } from "./visit-preparation-form";
import { VisitPaymentChoice } from "./visit-payment-choice";

export function VisitPaymentMethod({
  visit,
  draftKey,
  onSaved,
  submitTarget,
}: {
  visit: ReceptionRow;
  draftKey: string;
  onSaved: () => void;
  submitTarget?: HTMLElement | null;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const draft = usePreparationDraft(draftKey);
  const [, render] = useState(0);
  const initial = {
    paymentMode: visit.paymentMode || "later",
    transferType: visit.transferType || "",
  };
  const fields = draft.sections.paymentChoice || initial;
  const edit = (change: Record<string, string>) => {
    draft.sections.paymentChoice = { ...fields, ...change };
    draft.versions["dirty:paymentChoice"] = 1;
    render((x) => x + 1);
  };
  return (
    <PreparationForm
      submitAction="save"
      editFirst
      formId={"reception-payment-" + visit.visitId}
      submitTarget={submitTarget}
      submitClassName="primary"
      draftKey={draftKey}
      stage="visit.payment-choice"
      section="paymentChoice"
      initial={initial}
      version={visit.version}
      path={"/staff/visits/" + visit.visitId + "/payment-choice"}
      label={ar ? "حفظ" : "Save"}
      onSaved={onSaved}
      onCancel={() => render((value) => value + 1)}
      body={(v) => {
        if (v.paymentMode !== "cash" && v.paymentMode !== "later")
          throw new Error(
            ar
              ? "اختر كاش أو غير مدفوع لتغيير طريقة الدفع."
              : "Choose Cash or Unpaid to update the payment method.",
          );
        return { version: v.__version, paymentMode: v.paymentMode };
      }}
    >
      <div className="wide">
        <VisitPaymentChoice
          mode={fields.paymentMode}
          transferType={fields.transferType}
          onModeChange={(paymentMode) => edit({ paymentMode })}
        />
      </div>
    </PreparationForm>
  );
}
