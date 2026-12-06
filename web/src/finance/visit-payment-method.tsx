import { useState } from "react";
import type { ReceptionRow } from "../reception/reception-model";
import { useApp } from "../shared/ui";
import { PreparationForm, usePreparationDraft } from "../visits/visit-preparation-form";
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
        if (!v.paymentMode)
          throw new Error(
            ar ? "اختر طريقة الدفع." : "Choose a payment method.",
          );
        return {
          version: v.__version,
          paymentMode: v.paymentMode,
          ...(v.transferType ? { transferType: v.transferType } : {}),
        };
      }}
    >
      <div className="wide">
        <VisitPaymentChoice
          mode={fields.paymentMode}
          transferType={fields.transferType}
          recorded={visit}
          onModeChange={(paymentMode, transferType) =>
            edit({ paymentMode, transferType: transferType || "" })
          }
        />
      </div>
    </PreparationForm>
  );
}
