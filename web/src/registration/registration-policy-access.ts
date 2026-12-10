import type { RegistrationPolicy } from "./registration-policy-settings";
import { useApp, useResource } from "../shared/ui";

export type PolicyBlockedAction =
  | "cancel"
  | "reschedule"
  | "restore"
  | "noShow"
  | "reorder"
  | "swap"
  | "registrationEdit"
  | "booking"
  | "direct"
  | "urgent"
  | "capacityOverride";

// Reception reads the clinic's registration rules only to disable the actions
// the clinic switched off and say why. The server still enforces every rule,
// so while the rules load, or when they cannot be read, actions stay enabled.
export function useRegistrationPolicy(
  enabled = true,
): RegistrationPolicy | undefined {
  const { receptionAccessPending } = useApp();
  return (
    useResource<RegistrationPolicy>(
      receptionAccessPending || !enabled
        ? null
        : "/staff/reception/registration-policy",
    ).data ?? undefined
  );
}

const blocks: Record<
  PolicyBlockedAction,
  [keyof RegistrationPolicy, string, string]
> = {
  cancel: [
    "disableCancellation",
    "إلغاء الحجوزات والزيارات موقوف من قواعد تسجيل وحجز الزيارات.",
    "Cancellation is turned off in Registration & Booking Rules.",
  ],
  reschedule: [
    "disableRescheduling",
    "تعديل الحجوزات ومواعيدها موقوف من قواعد تسجيل وحجز الزيارات.",
    "Booking edits are turned off in Registration & Booking Rules.",
  ],
  restore: [
    "disableRestoration",
    "استعادة الحجوزات والزيارات الملغاة موقوفة من قواعد تسجيل وحجز الزيارات.",
    "Restoring cancelled bookings and visits is turned off in Registration & Booking Rules.",
  ],
  noShow: [
    "disableNoShow",
    "تسجيل عدم الحضور موقوف من قواعد تسجيل وحجز الزيارات.",
    "Marking no-show is turned off in Registration & Booking Rules.",
  ],
  reorder: [
    "disableReorder",
    "إعادة ترتيب الحجوزات والانتظار موقوفة من قواعد تسجيل وحجز الزيارات.",
    "Reordering bookings and the queue is turned off in Registration & Booking Rules.",
  ],
  swap: [
    "disableSwap",
    "تبديل مواعيد الحجوزات موقوف من قواعد تسجيل وحجز الزيارات.",
    "Swapping booking times is turned off in Registration & Booking Rules.",
  ],
  registrationEdit: [
    "disableRegistrationEdit",
    "تعديل بيانات تسجيل الزيارة موقوف من قواعد تسجيل وحجز الزيارات.",
    "Visit registration edits are turned off in Registration & Booking Rules.",
  ],
  booking: [
    "disableBooking",
    "إنشاء الحجوزات الجديدة موقوف من قواعد تسجيل وحجز الزيارات.",
    "New bookings are turned off in Registration & Booking Rules.",
  ],
  direct: [
    "disableDirectRegistration",
    "التسجيل المباشر دون حجز موقوف من قواعد تسجيل وحجز الزيارات.",
    "Direct registration without a booking is turned off in Registration & Booking Rules.",
  ],
  urgent: [
    "disableUrgent",
    "تسجيل وحجز الزيارات المستعجلة موقوف من قواعد تسجيل وحجز الزيارات.",
    "Urgent registrations and bookings are turned off in Registration & Booking Rules.",
  ],
  capacityOverride: [
    "disableCapacityOverride",
    "تجاوز السعة موقوف من قواعد تسجيل وحجز الزيارات.",
    "Capacity overrides are turned off in Registration & Booking Rules.",
  ],
};

function shiftDay(day: string, days: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * The booking-date rules, as the server applies them to the chosen day:
 * no booking for today when same-day booking is off, and none outside the
 * minimum and maximum advance days. Days are Cairo dates (YYYY-MM-DD).
 */
export function registrationDateBlock(
  policy: RegistrationPolicy | undefined,
  day: string,
  today: string,
  ar: boolean,
): string {
  if (!policy || !day || !today) return "";
  if (policy.disableSameDayBooking && day === today)
    return ar
      ? "الحجز بتاريخ اليوم موقوف من قواعد تسجيل وحجز الزيارات؛ اختر تاريخاً لاحقاً."
      : "Booking for today is turned off in Registration & Booking Rules; choose a later date.";
  const min = Number(policy.minAdvanceDays) || 0;
  const max = Number(policy.maxAdvanceDays) || 0;
  if ((min > 0 && day < shiftDay(today, min)) || (max > 0 && day > shiftDay(today, max)))
    return ar
      ? "تاريخ الحجز خارج المدة المسموحة في قواعد تسجيل وحجز الزيارات؛ اختر تاريخاً آخر."
      : "This booking date is outside the period allowed in Registration & Booking Rules; choose another date.";
  return "";
}

export function registrationPolicyBlock(
  policy: RegistrationPolicy | undefined,
  action: PolicyBlockedAction,
  ar: boolean,
): string {
  const [key, arabic, english] = blocks[action];
  return policy?.[key] ? (ar ? arabic : english) : "";
}
