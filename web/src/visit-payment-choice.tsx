import { useApp } from "./ui";

export type VisitPaymentMode = "later" | "cash";

export function VisitPaymentChoice({
  mode,
  transferType,
  onModeChange,
  disabled = false,
}: {
  mode: string;
  transferType?: string;
  onModeChange: (mode: VisitPaymentMode) => void;
  disabled?: boolean;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  return (
    <div className="visit-payment-choice">
      <label className="field">
        <span>{ar ? "طريقة الدفع" : "Payment treatment"}</span>
        <select
          name="paymentMode"
          aria-label={ar ? "طريقة الدفع" : "Payment treatment"}
          value={mode}
          disabled={disabled}
          onChange={(event) =>
            onModeChange(event.target.value as VisitPaymentMode)
          }
        >
          <option value="later">{ar ? "غير مدفوع" : "Unpaid"}</option>
          <option value="cash">{ar ? "كاش" : "Cash"}</option>
          {mode === "transfer" && (
            <option value="transfer" disabled>
              {visitPaymentLabel({ paymentMode: mode, transferType }, lang)}
            </option>
          )}
        </select>
      </label>
    </div>
  );
}

export function visitPaymentLabel(
  value: { paymentMode?: string; transferType?: string },
  lang: string,
) {
  const ar = lang === "ar";
  if (value.paymentMode === "cash") return ar ? "كاش" : "Cash";
  if (value.paymentMode === "transfer")
    return value.transferType === "wallet"
      ? ar
        ? "محفظة الكترونية"
        : "Electronic wallet"
      : ar
        ? "انستاباى"
        : "InstaPay";
  return ar ? "غير مدفوع" : "Unpaid";
}
