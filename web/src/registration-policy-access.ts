import type { RegistrationPolicy } from "./registration-policy-settings";
import { useApp, useResource } from "./ui";

export type PolicyBlockedAction = "cancel" | "reschedule";

// Reception reads the clinic's registration rules only to disable the actions
// the clinic switched off and say why. The server still enforces every rule,
// so while the rules load, or when they cannot be read, actions stay enabled.
export function useRegistrationPolicy(): RegistrationPolicy | undefined {
  const { receptionAccessPending } = useApp();
  return (
    useResource<RegistrationPolicy>(
      receptionAccessPending ? null : "/staff/reception/registration-policy",
    ).data ?? undefined
  );
}

export function registrationPolicyBlock(
  policy: RegistrationPolicy | undefined,
  action: PolicyBlockedAction,
  ar: boolean,
): string {
  if (action === "cancel" && policy?.disableCancellation)
    return ar
      ? "إلغاء الحجوزات والزيارات موقوف من قواعد تسجيل وحجز الزيارات."
      : "Cancellation is turned off in Registration & Booking Rules.";
  if (action === "reschedule" && policy?.disableRescheduling)
    return ar
      ? "تعديل الحجوزات ومواعيدها موقوف من قواعد تسجيل وحجز الزيارات."
      : "Booking edits are turned off in Registration & Booking Rules.";
  return "";
}
