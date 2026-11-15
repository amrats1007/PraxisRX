import { useState } from "react";
import { api } from "./api";

export type CommandReceipt = {
  status: "committed" | "unresolved";
  action?: string;
  resource?: string;
  recordedAt?: string;
};
type Attempt = { idempotencyKey: string; status: string };

// A receipt is evidence for outcome review, never the original result payload.
// It must not supply a created patient ID or advance a recovered workflow.
export function CommandReceiptReview({
  attempts,
  ar,
}: {
  attempts: Attempt[];
  ar: boolean;
}) {
  const [states, setStates] = useState<
    Record<string, "checking" | "committed" | "unresolved" | "unavailable">
  >({});
  const unique = [
    ...new Map(
      attempts
        .filter((attempt) => attempt.status !== "confirmed")
        .map((attempt) => [attempt.idempotencyKey, attempt]),
    ).values(),
  ];
  if (!unique.length) return null;
  return (
    <div>
      {unique.map((attempt, index) => (
        <div key={attempt.idempotencyKey}>
          <button
            type="button"
            disabled={states[attempt.idempotencyKey] === "checking"}
            onClick={async () => {
              const key = attempt.idempotencyKey;
              setStates((previous) => ({ ...previous, [key]: "checking" }));
              try {
                const result = await api<CommandReceipt>(
                  `/staff/command-receipts/${encodeURIComponent(key)}`,
                  "GET",
                  undefined,
                  undefined,
                  undefined,
                  { applicationScope: null },
                );
                if (
                  result.status !== "committed" &&
                  result.status !== "unresolved"
                )
                  throw new Error("invalid_receipt");
                setStates((previous) => ({
                  ...previous,
                  [key]: result.status,
                }));
              } catch {
                setStates((previous) => ({
                  ...previous,
                  [key]: "unavailable",
                }));
              }
            }}
          >
            {ar
              ? `تحقق من نتيجة الطلب السابق ${index + 1}`
              : `Check earlier command ${index + 1}`}
          </button>
          <p role="status">
            {states[attempt.idempotencyKey] === "committed"
              ? ar
                ? "تأكد وجود التزام سابق لهذا الطلب. راجع السجل الحالي؛ لم تُعد هذه المراجعة تنفيذ العملية."
                : "A previous commit was confirmed for this command. Review the current record; this check did not execute the action again."
              : states[attempt.idempotencyKey] === "unresolved"
                ? ar
                  ? "النتيجة غير محسومة؛ غياب الإيصال لا يثبت أن الحفظ لم يحدث. راجع السجل قبل أي طلب جديد."
                  : "The outcome is unresolved. An absent receipt does not prove the save did not happen. Review the record before any new command."
                : states[attempt.idempotencyKey] === "unavailable"
                  ? ar
                    ? "تعذر التحقق بالصلاحيات والحالة الحالية. احتفظ بالمسودة وراجع المسؤول؛ النتيجة غير محسومة."
                    : "The outcome could not be checked with current access and resource state. Keep the draft and contact the administrator; the outcome remains unresolved."
                  : states[attempt.idempotencyKey] === "checking"
                    ? ar
                      ? "جارٍ التحقق من الإيصال فقط…"
                      : "Checking the receipt only…"
                    : null}
          </p>
        </div>
      ))}
    </div>
  );
}
