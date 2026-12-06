import type { Row } from "../shared/api";

export type VisitTimelineChange = {
  field: string;
  before: unknown;
  after: unknown;
  beforePayment?: Row;
  afterPayment?: Row;
};
export type VisitTimelineEvent = {
  id: string;
  action: string;
  occurredAt: string;
  actorId?: string;
  actorName?: string;
  actorNameEn?: string;
  resourceId?: string;
  details?: Row;
  changes?: VisitTimelineChange[];
  snapshotAvailable: boolean;
  recordId?: string;
  reason?: string;
  registrationOrigin?: "direct" | "booking" | string;
};

// Bookkeeping fields every visit carries; they describe system state rather
// than what the user entered, so event snapshots leave them out.
const snapshotHidden = new Set(["lifecycle", "operatingDay"]);

export function visitTimelineSnapshotField(
  event: VisitTimelineEvent,
  field: string,
) {
  if (event.action === "visit.closed" || event.action === "workday_rollover")
    return true;
  if (snapshotHidden.has(field)) return false;
  // A direct registration has no separate arrival: its registration time is
  // it, on every step of the visit.
  return !(field === "arrivedAt" && event.registrationOrigin === "direct");
}

/** The field a queue step is about; its change needs no extra heading. */
export function visitTimelineSubjectField(event: VisitTimelineEvent) {
  return ["visit.queue", "visit.queue_reorder"].includes(event.action)
    ? "queueOrder"
    : undefined;
}

export function visitTimelineEventTitle(
  event: VisitTimelineEvent,
  lang: string,
) {
  if (event.action === "visit.arrive" && event.registrationOrigin === "direct")
    return lang === "ar" ? "تسجيل زيارة" : "Visit Registered";
  return visitTimelineTitle(event.action, lang);
}

const actions: Record<string, [string, string]> = {
  "appointment.book": ["إنشاء الحجز", "Booking Created"],
  "appointment.update": ["تعديل الحجز", "Booking Updated"],
  "appointment.reorder": ["تغيير دور الحجز", "Booking Position Changed"],
  "appointment.swap": ["تبديل موعد الحجز", "Booking Schedule Swapped"],
  "appointment.restore": ["استعادة الحجز", "Booking Restored"],
  "appointment.cancel": ["إلغاء الحجز", "Booking Cancelled"],
  "appointment.no_show": ["تسجيل عدم الحضور", "No-Show Recorded"],
  "appointment.position_shift": ["تحريك دور الحجز", "Booking Position Shifted"],
  "appointment.position_assigned": [
    "تعيين دور الحجز",
    "Booking Position Assigned",
  ],
  "booking_request.approve": [
    "الموافقة على طلب الحجز",
    "Booking Request Approved",
  ],
  "visit.arrive": ["حضور المريض", "Patient Arrived"],
  "visit.registration": ["تعديل بيانات الزيارة", "Visit Details Updated"],
  "visit.payment_choice": ["تعديل طريقة الدفع", "Payment Method Updated"],
  "visit.observations": ["حفظ بيانات الاستقبال", "Intake Details Saved"],
  "visit.room_entry": ["دخول غرفة الكشف", "Consultation Room Entered"],
  "visit.room_exit": ["الخروج من غرفة الكشف", "Consultation Room Exited"],
  "visit.finish": ["انتهاء الكشف", "Consultation Finished"],
  "visit.cancel": ["إلغاء الزيارة", "Visit Cancelled"],
  "visit.restore": ["استعادة الزيارة", "Visit Restored"],
  "visit.carry_forward": ["ترحيل الزيارة", "Visit Carried Forward"],
  "visit.close": ["إغلاق الزيارة", "Visit Closed"],
  "visit.closed": ["إغلاق الزيارة", "Visit Closed"],
  "visit.queue": ["تغيير الدور", "Queue Position Changed"],
  "visit.queue_reorder": ["تغيير الدور", "Queue Position Changed"],
  workday_rollover: [
    "إغلاق الزيارة مع نهاية يوم العمل",
    "Visit Closed at Workday Rollover",
  ],
  "record.create": ["حفظ سجل سريري", "Clinical Record Saved"],
  "record.amend": ["تعديل سجل سريري", "Clinical Record Amended"],
  "record.print": ["طباعة سجل سريري", "Clinical Record Printed"],
  "test.create": ["طلب فحص", "Test Ordered"],
  "test.update": ["تعديل طلب الفحص", "Test Order Updated"],
  "test.cancel": ["إلغاء طلب الفحص", "Test Order Cancelled"],
};

const fields: Record<string, [string, string]> = {
  createdAt: ["وقت التسجيل", "Registration Time"],
  bookingDay: ["يوم الحجز", "Booking Day"],
  bookingOrder: ["دور الحجز", "Booking Position"],
  startAt: ["موعد الحجز", "Booking Time"],
  endAt: ["نهاية الموعد", "Booking End Time"],
  slotAt: ["موعد الزيارة", "Visit Time"],
  visitType: ["نوع الزيارة", "Visit Type"],
  priority: ["الأولوية", "Priority"],
  source: ["مصدر التسجيل", "Registration Source"],
  chiefComplaint: ["الشكوى الرئيسية", "Chief Complaint"],
  notes: ["الملاحظات", "Notes"],
  doctorNote: ["ملاحظة للطبيب", "Note to Doctor"],
  cancellationReason: ["سبب الإلغاء", "Cancellation Reason"],
  closeReason: ["سبب الإغلاق", "Closure Reason"],
  reason: ["السبب", "Reason"],
  status: ["الحالة", "Status"],
  lifecycle: ["حالة إغلاق الزيارة", "Visit Lifecycle"],
  registrationOrigin: ["طريقة التسجيل", "Registration Method"],
  arrivedAt: ["وقت الحضور", "Arrival Time"],
  enteredAt: ["وقت دخول الغرفة", "Room Entry Time"],
  exitedAt: ["وقت الخروج من الغرفة", "Room Exit Time"],
  closedAt: ["وقت الإغلاق", "Closed at"],
  finishedAt: ["وقت انتهاء الكشف", "Consultation Finished at"],
  operatingDay: ["يوم العمل", "Operating Day"],
  fromDay: ["يوم العمل السابق", "Previous Operating Day"],
  toDay: ["يوم العمل الجديد", "New Operating Day"],
  queueOrder: ["ترتيب الانتظار", "Queue Position"],
  queuePosition: ["ترتيب الانتظار", "Queue Position"],
  observations: ["القياسات والعلامات الحيوية", "Measurements and Vital Signs"],
  requirements: ["متطلبات الاستقبال", "Intake Requirements"],
  intake: ["بيانات الاستقبال", "Intake Details"],
  paymentMode: ["طريقة الدفع", "Payment Method"],
  transferType: ["نوع التحويل", "Transfer Method"],
  kind: ["نوع السجل", "Record Type"],
  recordKind: ["نوع السجل", "Record Type"],
  ready: ["مكتمل", "Ready"],
  complete: ["مكتمل", "Complete"],
  completed: ["مكتمل", "Completed"],
  complaint: ["الشكوى", "Complaint"],
  measurements: ["القياسات", "Measurements"],
  value: ["القيمة", "Value"],
  unit: ["الوحدة", "Unit"],
  posture: ["وضع القياس", "Height Posture"],
  measuredAt: ["وقت القياس", "Measured at"],
  testName: ["اسم الفحص", "Test Name"],
  testCategory: ["نوع الفحص", "Test Type"],
  instructions: ["التعليمات", "Instructions"],
  testStatus: ["حالة الطلب", "Order Status"],
};

const measurementNames: Record<string, [string, string]> = {
  weight: ["الوزن", "Weight"],
  height: ["الطول", "Height"],
  temperature: ["درجة الحرارة", "Temperature"],
  headCircumference: ["محيط الرأس", "Head Circumference"],
  bmi: ["مؤشر كتلة الجسم", "Body Mass Index"],
  pulse: ["النبض", "Pulse"],
  respiratoryRate: ["معدل التنفس", "Respiratory Rate"],
  oxygenSaturation: ["تشبع الأكسجين", "Oxygen Saturation"],
};

export function visitTimelineTitle(action: string, lang: string) {
  return (
    actions[action]?.[lang === "ar" ? 0 : 1] ||
    (lang === "ar" ? "حدث في الزيارة" : "Visit Event")
  );
}

export function visitTimelineActor(event: VisitTimelineEvent, lang: string) {
  if (event.actorId === "system") return lang === "ar" ? "النظام" : "System";
  return (
    (lang === "ar"
      ? event.actorName || event.actorNameEn
      : event.actorNameEn || event.actorName) ||
    (lang === "ar" ? "المستخدم غير معروف" : "Unknown Actor")
  );
}

export function visitTimelineFieldLabel(
  field: string,
  lang: string,
  intakeFields: Row[] = [],
): string | undefined {
  const measurement = field.startsWith("observations.")
    ? field.slice("observations.".length).split(".")[0]
    : field;
  const definition = intakeFields.find(
    (candidate) => candidate.key === measurement,
  );
  if (definition)
    return (
      definition[lang === "ar" ? "nameAr" : "nameEn"] ||
      definition.nameEn ||
      definition.nameAr
    );
  return (fields[field] || measurementNames[measurement])?.[
    lang === "ar" ? 0 : 1
  ];
}

export function visitTimelineDetails(details: Row | undefined) {
  if (!details) return [];
  // Some event snapshots wrap their intake or booking state; render only known
  // clinical/registration fields, never internal IDs or arbitrary audit JSON.
  const snapshot = {
    ...details,
    ...(details.appointment || {}),
    ...(details.visit || {}),
  };
  return Object.entries(snapshot).filter(
    ([key]) =>
      Object.hasOwn(fields, key) ||
      key === "paymentLabelAr" ||
      key === "paymentLabelEn",
  );
}
