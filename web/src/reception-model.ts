import type { Actor, Row } from "./api";
import { formatQuantity } from "./i18n";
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
  verifyPayment: boolean;
  merge: boolean;
  messaging: boolean;
  clinicalRead: boolean;
};
export function receptionCapabilities(
  actor: Actor | null,
): ReceptionCapabilities {
  const can = (p: string) =>
    actor?.portal === "staff" &&
    actor.permissions.some((value) => value === "*" || value === p);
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
    verifyPayment: can("payments.verify"),
    merge: can("patients.merge"),
    messaging: can("chat.use") || can("chat.create"),
    clinicalRead: can("clinical.read"),
  };
}
export function receptionFinanceAccess(actor: Actor | null) {
  return (
    actor?.portal === "staff" &&
    [
      "payments.record",
      "payments.create",
      "payments.verify",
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
    row.paymentMode === "cash" ||
    row.paymentMode === "transfer" ||
    (row.readiness?.payment?.allocatedMinor || 0) > 0 ||
    (row.appointmentFunding?.heldMinor || 0) > 0
  );
}
export function receptionPreferencesAccess(actor: Actor | null) {
  const c = receptionCapabilities(actor);
  return (
    c.queueRead ||
    c.booking ||
    c.intakeRead ||
    c.resultsRead ||
    c.recordPayment ||
    c.verifyPayment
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
      hasPendingTransfer?: boolean;
      payment?: VisitPaymentReadiness;
      reason?: never;
    }
  | {
      paymentStatus: "unavailable";
      preparationStatus: "not_started" | "incomplete" | "complete";
      canEnterRoom?: boolean;
      hasPendingTransfer: boolean;
      reason: "consultation_charge_missing";
      settled?: never;
      payment?: never;
    };
export type AppointmentFunding = {
  status: "no_fee" | "unfunded" | "partial" | "covered";
  hasPendingTransfer: boolean;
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
  paymentMode?: "later" | "cash" | "transfer";
  transferType?: "instapay" | "wallet";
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
  bookingStatus: "pending" | "booked";
  appointmentId: string;
  appointmentStatus: string;
  bookingDay: string;
  bookingOrder: number | null;
  appointmentStartAt: string;
  followupChanged: boolean;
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
  chat: { page: "reception" },
};
export const receptionTitles: Record<string, [string, string]> = {
  reception: ["مكتب حجز وتسجيل", "Booking and registration desk"],
  "booking-requests": ["طلبات الحجز", "Booking requests"],
  "patient-file": ["ملفات المرضى", "Patient files"],
  "patient-merge": ["دمج المرضى", "Merge patient files"],
};
export function receptionLabel(value: string, lang: string) {
  const labels: Record<string, [string, string]> = {
    all: ["الكل", "All"],
    expected: ["متوقع", "Expected"],
    arrived: ["حضروا", "Arrived"],
    scheduled: ["محجوز", "Scheduled"],
    waiting: ["منتظر", "Waiting"],
    in_room: ["بالغرفة", "In room"],
    post_consultation: ["بعد الكشف", "After consultation"],
    previous: ["سابق", "Previous"],
    normal: ["عادية", "Normal"],
    urgent: ["عاجلة", "Urgent"],
    staff: ["الاستقبال", "Reception"],
    phone: ["الهاتف", "Phone"],
    "doctor-followup": ["إعادة الطبيب", "Doctor follow-up"],
    guardian: ["ولي الأمر", "Guardian"],
    "walk-in": ["حضور بدون موعد", "Walk-in"],
    portal: ["البوابة", "Portal"],
    confirmed: ["مؤكد", "Confirmed"],
    completed: ["مكتمل", "Completed"],
    pending: ["بانتظار المراجعة", "Awaiting review"],
    approved: ["موافقة مسجلة", "Approval recorded"],
    rejected: ["مرفوض", "Rejected"],
    expired: ["منتهي", "Expired"],
    cancelled: ["ملغي", "Cancelled"],
    no_show: ["لم يحضر", "No show"],
  };
  return labels[value]?.[lang === "ar" ? 0 : 1] || value || "—";
}

export type BookingRequest = {
  id: string;
  patientId: string;
  guardianId: string;
  patientName: string;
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
};

export function patientFileAccess(actor: Actor | null) {
  const c = receptionCapabilities(actor);
  return (
    c.registryRead ||
    c.clinicalRead ||
    c.booking ||
    c.resultsRead ||
    c.uploadAttachments ||
    c.messaging ||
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
) {
  const ar = lang === "ar";
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob))
    return ar ? "تاريخ الميلاد غير مسجل" : "Birth date not recorded";
  const [year, month, date] = dob.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, date));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== date ||
    dob > day
  )
    return ar ? "راجع تاريخ الميلاد" : "Review birth date";
  const [todayYear, todayMonth, todayDate] = day.split("-").map(Number);
  const total =
    (todayYear - year) * 12 + todayMonth - month - (todayDate < date ? 1 : 0);
  if (total === 0) {
    const days = Math.floor(
      (Date.UTC(todayYear, todayMonth - 1, todayDate) - parsed.getTime()) /
        86400000,
    );
    return formatQuantity(days, "day", lang);
  }
  const years = Math.floor(total / 12),
    months = total % 12;
  return [
    years ? formatQuantity(years, "year", lang) : "",
    months ? formatQuantity(months, "month", lang) : "",
  ]
    .filter(Boolean)
    .join(ar ? " و" : " ");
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
