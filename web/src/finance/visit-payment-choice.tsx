import { useEffect } from "react";
import { useApp } from "../shared/ui";
import { usePaymentMethods } from "./payment-methods";
import {
  paymentMethodName,
  paymentMethodOptions,
  paymentSubmethodOptions,
  type VisitPaymentValue,
} from "./payment-methods-model";
export { visitPaymentLabel, isPaidVisitChoice } from "./payment-methods-model";
export type { VisitPaymentValue } from "./payment-methods-model";

export type VisitPaymentMode = string;

export function VisitPaymentChoice({
  mode,
  transferType,
  onModeChange,
  disabled = false,
  recorded,
}: {
  mode: string;
  transferType?: string;
  onModeChange: (mode: string, transferType?: string) => void;
  disabled?: boolean;
  recorded?: VisitPaymentValue;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const methods = usePaymentMethods();
  const retained =
    recorded?.paymentMode === mode &&
    (recorded.transferType || "") === (transferType || "")
      ? recorded
      : undefined;
  const roots = paymentMethodOptions(methods.catalog, retained);
  const children = paymentSubmethodOptions(methods.catalog, mode, retained);
  const active = methods.catalog.methods.find(
    (method) => method.id === mode && method.enabled,
  );
  useEffect(() => {
    if (!methods.ready || disabled || retained || mode === "later") return;
    if (!active) onModeChange("later", "");
    else if (
      transferType &&
      !active.children.some(
        (child) => child.id === transferType && child.enabled,
      )
    )
      onModeChange(mode, "");
  }, [
    methods.ready,
    active,
    disabled,
    retained,
    mode,
    transferType,
    onModeChange,
  ]);
  return (
    <div className="visit-payment-choice">
      <label className="field">
        <span>{ar ? "طريقة الدفع" : "Payment Method"}</span>
        <select
          name="paymentMode"
          aria-label={ar ? "طريقة الدفع" : "Payment Method"}
          value={mode}
          disabled={disabled || !methods.ready}
          onChange={(event) => onModeChange(event.target.value, "")}
        >
          <option value="later">{ar ? "غير مدفوع" : "Unpaid"}</option>
          {roots.map((method) => (
            <option
              key={method.id}
              value={method.id}
              disabled={!method.enabled}
            >
              {paymentMethodName(method, lang)}
            </option>
          ))}
        </select>
      </label>
      {children.length > 0 && (
        <label className="field">
          <span>{ar ? "وسيلة الدفع" : "Payment Option"}</span>
          <select
            name="transferType"
            aria-label={ar ? "وسيلة الدفع" : "Payment Option"}
            value={transferType || ""}
            disabled={disabled || !methods.ready || !active}
            onChange={(event) => onModeChange(mode, event.target.value)}
          >
            <option value="" hidden disabled>
              {ar ? "اختر وسيلة الدفع" : "Choose a Payment Option"}
            </option>
            {children.map((child) => (
              <option key={child.id} value={child.id} disabled={!child.enabled}>
                {paymentMethodName(child, lang)}
              </option>
            ))}
          </select>
        </label>
      )}
      {methods.error && (
        <small role="alert">
          {methods.error}{" "}
          <button type="button" onClick={methods.reload}>
            {ar ? "إعادة المحاولة" : "Retry"}
          </button>
        </small>
      )}
    </div>
  );
}
