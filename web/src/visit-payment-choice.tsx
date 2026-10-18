import { useApp } from "./ui";

export type VisitPaymentMode = "later" | "cash" | "transfer";
export type VisitTransferType = "instapay" | "wallet";

export function VisitPaymentChoice({
  mode,
  transferType,
  onModeChange,
  onTransferTypeChange,
  disabled = false,
}: {
  mode: VisitPaymentMode;
  transferType: VisitTransferType;
  onModeChange: (mode: VisitPaymentMode) => void;
  onTransferTypeChange: (type: VisitTransferType) => void;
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
          <option value="transfer">{ar ? "تحويل" : "Transfer"}</option>
        </select>
      </label>
      {mode === "transfer" && (
        <label className="field">
          <span>{ar ? "نوع التحويل" : "Transfer type"}</span>
          <select
            name="transferType"
            aria-label={ar ? "نوع التحويل" : "Transfer type"}
            value={transferType}
            disabled={disabled}
            onChange={(event) =>
              onTransferTypeChange(event.target.value as VisitTransferType)
            }
          >
            <option value="instapay">{ar ? "انستاباى" : "InstaPay"}</option>
            <option value="wallet">
              {ar ? "محفظة الكترونية" : "Electronic wallet"}
            </option>
          </select>
        </label>
      )}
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

export function configuredTransferType(
  value: unknown,
): VisitTransferType | undefined {
  const type = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  if (type === "instapay") return "instapay";
  if (["wallet", "electronicwallet", "ewallet", "mobilewallet"].includes(type))
    return "wallet";
  return undefined;
}
