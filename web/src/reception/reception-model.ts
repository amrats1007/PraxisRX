import type { Actor, Row } from "../shared/api";
import { displayLocale, formatQuantity } from "../shared/i18n";
import { hasOperation } from "../access/permissions";
import { isPaidVisitChoice } from "../finance/payment-methods-model";
export type ReceptionCapabilities = {
  queueRead: boolean;
  queueManage: boolean;
  booking: boolean;
  review: boolean;
  registryRead: boolean;
  registryWrite: boolean;
  registryCreate: boolean;
  bookingCreate: boolean;
  bookingDelete: boolean;
  visitCreate: boolean;
  visitDelete: boolean;
  resultsCreate: boolean;
  paymentCreate: boolean;
  intake: boolean;
  intakeRead: boolean;
  resultsRead: boolean;
  captureResults: boolean;
  uploadAttachments: boolean;
  recordPayment: boolean;
  merge: boolean;
  clinicalRead: boolean;
};
export function receptionCapabilities(
  actor: Actor | null,
): ReceptionCapabilities {
  const can = (p: string) =>
    actor?.portal === "staff" && hasOperation(actor, p);
  return {
    queueRead:
      can("visits.read") ||
      can("queue.read") ||
      can("queue.manage") ||
      can("visits.manage") ||
      can("visits.create") ||
      can("visits.delete"),
    queueManage: can("queue.manage") || can("visits.manage"),
    booking:
      can("appointments.read") ||
      can("appointments.manage") ||
      can("appointments.create") ||
      can("appointments.delete"),
    bookingCreate: can("appointments.create"),
    bookingDelete: can("appointments.delete"),
    visitCreate: can("visits.create"),
    visitDelete: can("visits.delete"),
    registryCreate: can("patients.create"),
    resultsCreate: can("results.create"),
    paymentCreate: can("payments.create"),
    review: can("appointments.review"),
    registryRead: can("patients.read"),
    registryWrite: can("patients.register"),
    intake:
      can("visits.intake") ||
      can("visits.intake.create") ||
      can("visits.intake.delete"),
    intakeRead:
      can("visits.intake.read") ||
      can("visits.intake") ||
      can("visits.intake.create") ||
      can("visits.intake.delete"),
    resultsRead:
      can("results.read") ||
      can("results.capture") ||
      can("results.create") ||
      can("clinical.read"),
    captureResults: can("results.capture"),
    uploadAttachments: can("attachments.upload"),
    recordPayment: can("payments.record"),
    merge: can("patients.merge"),
    clinicalRead: can("clinical.read"),
  };
}
export function receptionFinanceAccess(actor: Actor | null) {
  return (
    actor?.portal === "staff" &&
    [
      "payments.record",
      "payments.create",
      "payments.read",
      "refunds.read",
      "refunds.request",
    ].some(
      (p) => actor.permissions.includes("*") || actor.permissions.includes(p),
    )
  );
}
export type ReceptionVisitAction =
  | "measurements"
  | "results"
  | "payment"
  | "refund"
  | "cancel"
  | "unarrive"
  | "edit"
  | "entry"
  | "exit";

export function receptionVisitActionPermissions(actor: Actor | null) {
  const c = receptionCapabilities(actor);
  const can = (permission: string) =>
    actor?.portal === "staff" &&
    actor.permissions.some((value) => value === "*" || value === permission);
  return {
    measurements: c.intakeRead || c.clinicalRead,
    results:
      c.resultsCreate || c.resultsRead || c.captureResults || c.clinicalRead,
    payment: c.queueManage,
    refund: can("refunds.execute"),
    cancel: c.visitDelete,
    unarrive: c.visitDelete,
    edit: c.queueManage,
    entry: c.queueManage,
    exit: c.queueManage,
  };
}
export function receptionRefundPaid(row: {
  paymentMode?: string;
  readiness?: ReceptionReadiness;
  appointmentFunding?: AppointmentFunding;
}) {
  return (
    isPaidVisitChoice(row) ||
    (row.readiness?.payment?.allocatedMinor || 0) > 0 ||
    (row.appointmentFunding?.heldMinor || 0) > 0
  );
}
export function receptionPreferencesAccess(actor: Actor | null) {
  const c = receptionCapabilities(actor);
  return (
    c.queueRead || c.booking || c.intakeRead || c.resultsRead || c.recordPayment
  );
}
export type VisitPaymentReadiness = {
  chargeId: string;
  adjustedMinor: number;
  allocatedMinor: number;
  outstandingMinor: number;
  settled: boolean;
};
export type ReceptionReadiness =
  | {
      paymentStatus: "paid" | "unpaid" | "settled" | "outstanding";
      preparationStatus: "not_started" | "incomplete" | "complete";
      canEnterRoom?: boolean;
      settled?: boolean;
      payment?: VisitPaymentReadiness;
      reason?: never;
    }
  | {
      paymentStatus: "unavailable";
      preparationStatus: "not_started" | "incomplete" | "complete";
      canEnterRoom?: boolean;
      reason: "consultation_charge_missing";
      settled?: never;
      payment?: never;
    };
export type AppointmentFunding = {
  status: "no_fee" | "unfunded" | "partial" | "covered";
  quotedMinor?: number;
  heldMinor?: number;
  outstandingMinor?: number;
};
export type ReceptionRow = {
  id: string;
  kind: "expected" | "visit";
  patientId: string;
  patientNumber?: string;
  canonicalPatientId: string;
  canonicalPatientNumber?: string;
  patientName: string;
  nationalId?: string;
  dob: string;
  dobEstimated?: boolean;
  gender?: string;
  phone?: string;
  address?: string;
  appointmentId?: string;
  registrationOrigin?: "direct" | "booking";
  paymentMode?: string;
  transferType?: string;
  paymentLabelAr?: string;
  paymentLabelEn?: string;
  visitId?: string;
  version: number;
  status: string;
  lifecycle?: "open" | "closed";
  closedAt?: string;
  slotAt: string;
  bookingDay?: string;
  bookingOrder?: number;
  arrivedAt?: string;
  roomEnteredAt?: string;
  roomExitedAt?: string;
  cancelledAt?: string;
  operatingDay: string;
  queueOrder?: number;
  visitType: string;
  visitTypeNameAr?: string;
  visitTypeNameEn?: string;
  priority: string;
  source: string;
  notes: string;
  doctorNote?: string;
  cancellationReason?: string;
  readiness?: ReceptionReadiness;
  appointmentFunding?: AppointmentFunding;
};
export type ReceptionDay = {
  day: string;
  serverNow: string;
  nextDayAt: string;
  rows: ReceptionRow[];
  counts: {
    expected: number;
    waiting: number;
    inRoom: number;
    postConsultation: number;
    cancelled?: number;
    previous: number;
  };
  room: ReceptionRow | null;
  rooms?: ReceptionRow[];
  hasMore: boolean;
};
export type ReceptionFilters = Record<string, string>;
export type FollowupBookingRequest = {
  id: string;
  rootRecordId: string;
  recordVersion: number;
  source: "doctor_followup";
  patientId: string;
  sourcePatientId: string;
  patientName: string;
  patientNumber: string;
  sourceVisitId: string;
  savedAt: string;
  doctorName: string;
  requestedDate: string;
  visitType: string;
  visitTypeNameAr: string;
  visitTypeNameEn: string;
  // Guardian requests only: "expired" is still unbooked after its day's
  // visits closed; "cancelled" was withdrawn by the guardian. Both are closed
  // history, listed only under "all" and no longer bookable.
  bookingStatus: "pending" | "booked" | "expired" | "cancelled";
  appointmentId: string;
  appointmentStatus: string;
  appointmentCancellationReason?: string;
  bookingDay: string;
  bookingOrder: number | null;
  appointmentStartAt: string;
  // The booking's own type; reception may book or edit it to another type.
  appointmentVisitType?: string;
  appointmentVisitTypeNameAr?: string;
  appointmentVisitTypeNameEn?: string;
  appointmentActionable?: boolean;
  followupChanged: boolean;
  // The doctor's follow-up notes (or the guardian's request notes); older
  // servers omit it.
  notes?: string;
};
export type ReceptionBookingRequest =
  | FollowupBookingRequest
  | (Omit<FollowupBookingRequest, "source"> & {
      source: "guardian_portal";
      guardianRequest: BookingRequest;
    });
export type SavedReceptionView = {
  id: string;
  name: string;
  panel: "queue" | "appointments";
  filters: ReceptionFilters;
  sort: string;
};
export type ReceptionPreferences = {
  version: number;
  layout:
    | "split"
    | "stacked"
    | "queue"
    | "appointments"
    | "bookings-overlay"
    | "queue-overlay";
  queueShare: number;
  density: "comfortable" | "compact";
  columns: string[];
  views: SavedReceptionView[];
};
export const defaultReceptionPreferences: ReceptionPreferences = {
  version: 0,
  layout: "split",
  queueShare: 55,
  density: "comfortable",
  columns: ["name", "status", "slot", "arrival", "visitType", "source"],
  views: [],
};
export const receptionAliases: Record<
  string,
  { page: string; section?: string }
> = {
  queue: { page: "reception" },
  appointments: { page: "reception" },
  results: { page: "reception", section: "results" },
  finance: { page: "reception" },
};
export const receptionTitles: Record<string, [string, string]> = {
  reception: ["مكتب حجز وتسجيل", "Booking and Registration Desk"],
  "booking-requests": ["طلبات حجز المتابعة", "Follow-Up Booking Requests"],
  "guardian-portal": ["بوابة ولي الأمر", "Guardian Portal"],
  "patient-file": ["ملفات المرضى", "Patient Files"],
  "patient-merge": ["دمج المرضى", "Merge Patient Files"],
};
export function receptionLabel(value: string, lang: string) {
  const labels: Record<string, [string, string]> = {
    all: ["الكل", "All"],
    expected: ["متوقع", "Expected"],
    arrived: ["حضروا", "Arrived"],
    scheduled: ["محجوز", "Scheduled"],
    waiting: ["منتظر", "Waiting"],
    in_room: ["بالغرفة", "In Room"],
    post_consultation: ["بعد الكشف", "After Consultation"],
    previous: ["سابق", "Previous"],
    normal: ["عادية", "Normal"],
    urgent: ["عاجلة", "Urgent"],
    staff: ["الاستقبال", "Reception"],
    phone: ["الهاتف", "Phone"],
    "doctor-followup": ["إعادة الطبيب", "Doctor Follow-Up"],
    guardian: ["ولي الأمر", "Guardian"],
    "walk-in": ["حضور بدون موعد", "Walk-in"],
    portal: ["البوابة", "Portal"],
    confirmed: ["مؤكد", "Confirmed"],
    completed: ["مكتمل", "Completed"],
    pending: ["بانتظار المراجعة", "Awaiting Review"],
    approved: ["موافقة مسجلة", "Approval Recorded"],
    rejected: ["مرفوض", "Rejected"],
    expired: ["منتهي", "Expired"],
    cancelled: ["ملغي", "Cancelled"],
    no_show: ["لم يحضر", "No-Show"],
  };
  return labels[value]?.[lang === "ar" ? 0 : 1] || value || "—";
}

export type BookingRequest = {
  id: string;
  patientId: string;
  guardianId: string;
  patientName: string;
  patientNumber?: string;
  guardianName: string;
  startAt: string;
  visitType: string;
  priority: string;
  chiefComplaint: string;
  notes: string;
  status: string;
  effectiveStatus: string;
  version: number;
  reason?: string;
  appointmentId?: string;
  appointmentStatus?: string;
  appointmentStartAt?: string;
  appointmentBookingDay?: string;
  appointmentBookingOrder?: number;
  createdAt?: string;
  updatedAt?: string;
  /** The guardian asked for this clinic day; staff choose the time. */
  dayOnly?: boolean;
  /** External test results the guardian reported with the request. */
  testResults?: BookingTestResult[];
};
/** An external test result as a guardian reported it with a request. */
export type BookingTestResult = {
  name: string;
  category: string;
  testDate: string;
  source: string;
  provider: string;
  result: string;
  attachments?: { id: string; name: string; mediaType: string; size: number }[];
};
const bookingDayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export function requestBookingDay(value: string) {
  const parts = bookingDayFormatter.formatToParts(new Date(value));
  const find = (key: string) =>
    parts.find((part) => part.type === key)?.value || "";
  return `${find("year")}-${find("month")}-${find("day")}`;
}

export function receptionAppointmentDay(appointment: {
  bookingDay?: string;
  startAt?: string;
  slotAt?: string;
}) {
  const timestamp = appointment.startAt || appointment.slotAt;
  return (
    appointment.bookingDay || (timestamp ? requestBookingDay(timestamp) : "")
  );
}

export type PatientFileContext = {
  patientId: string;
  patientNumber?: string;
  canonicalPatientId: string;
  canonicalPatientNumber?: string;
  visitId?: string;
  appointmentId?: string;
};

export function patientFileAccess(actor: Actor | null) {
  const c = receptionCapabilities(actor);
  return (
    c.registryRead ||
    c.clinicalRead ||
    c.booking ||
    c.resultsRead ||
    c.uploadAttachments ||
    receptionFinanceAccess(actor) ||
    !!(
      actor?.portal === "staff" &&
      actor.permissions.some((p) =>
        [
          "*",
          "guardians.manage",
          "guardians.create",
          "guardians.delete",
          "guardians.read",
        ].includes(p),
      )
    )
  );
}

export function receptionPatientReference(patient: Row | null | undefined) {
  const number = patient?.patientNumber ?? patient?.patient_number;
  return typeof number === "string" && /^[0-9]+$/.test(number) ? number : "—";
}

export function receptionAge(
  dob: string | undefined,
  day: string,
  lang: string,
  compact = false,
) {
  const ar = lang === "ar";
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob))
    return compact
      ? ar
        ? "السن غير مسجل"
        : "Age not recorded"
      : ar
        ? "تاريخ الميلاد غير مسجل"
        : "Date of Birth Not Recorded";
  const [year, month, date] = dob.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, date));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== date ||
    dob > day
  )
    return ar ? "راجع تاريخ الميلاد" : "Review Date of Birth";
  const [todayYear, todayMonth, todayDate] = day.split("-").map(Number);
  const total =
    (todayYear - year) * 12 + todayMonth - month - (todayDate < date ? 1 : 0);
  const quantity = (count: number, unit: "day" | "month" | "year") =>
    compact
      ? new Intl.NumberFormat(displayLocale(ar ? "ar" : "en"), {
          style: "unit",
          unit,
          unitDisplay: "narrow",
        }).format(count)
      : formatQuantity(count, unit, lang);
  if (total === 0) {
    const days = Math.floor(
      (Date.UTC(todayYear, todayMonth - 1, todayDate) - parsed.getTime()) /
        86400000,
    );
    return quantity(days, "day");
  }
  const years = Math.floor(total / 12),
    months = total % 12;
  return [
    years ? quantity(years, "year") : "",
    months ? quantity(months, "month") : "",
  ]
    .filter(Boolean)
    .join(ar && !compact ? " و" : " ");
}

export function projectReceptionFilters(
  filters: ReceptionFilters,
  payment: boolean,
  preparation: boolean,
): ReceptionFilters {
  const safe = { ...filters };
  if (safe.payment === "settled") safe.payment = "paid";
  if (safe.payment === "outstanding") safe.payment = "unpaid";
  if (safe.payment === "transfer_pending") delete safe.payment;
  if (!payment) delete safe.payment;
  if (!preparation) delete safe.preparation;
  return safe;
}
export function projectReceptionPreferences(
  prefs: ReceptionPreferences,
  payment: boolean,
  preparation: boolean,
): ReceptionPreferences {
  return {
    ...prefs,
    columns: prefs.columns.filter(
      (key) =>
        (key !== "payment" || payment) &&
        (key !== "preparation" || preparation),
    ),
    views: prefs.views.map((view) => ({
      ...view,
      filters: projectReceptionFilters(view.filters, payment, preparation),
    })),
  };
}
