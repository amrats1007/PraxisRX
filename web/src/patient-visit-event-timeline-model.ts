import type { Row } from "./api";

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
};

const actions: Record<string, [string, string]> = {
  "appointment.book": ["إنشاء الحجز", "Booking created"],
  "appointment.update": ["تعديل الحجز", "Booking updated"],
  "appointment.reorder": ["تغيير دور الحجز", "Booking position changed"],
  "appointment.swap": ["تبديل موعد الحجز", "Booking schedule swapped"],
  "appointment.restore": ["استعادة الحجز", "Booking restored"],
  "appointment.cancel": ["إلغاء الحجز", "Booking cancelled"],
  "appointment.no_show": ["تسجيل عدم الحضور", "No-show recorded"],
  "appointment.position_shift": ["تحريك دور الحجز", "Booking position shifted"],
  "appointment.position_assigned": [
    "تعيين دور الحجز",
    "Booking position assigned",
  ],
  "booking_request.approve": [
    "الموافقة على طلب الحجز",
    "Booking request approved",
  ],
  "visit.arrive": ["حضور المريض", "Patient arrived"],
  "visit.registration": ["تعديل بيانات الزيارة", "Visit details updated"],
  "visit.payment_choice": ["تعديل طريقة الدفع", "Payment method updated"],
  "visit.observations": ["حفظ بيانات الاستقبال", "Intake details saved"],
  "visit.room_entry": ["دخول غرفة الكشف", "Consultation room entered"],
  "visit.room_exit": ["الخروج من غرفة الكشف", "Consultation room exited"],
  "visit.finish": ["انتهاء الكشف", "Consultation finished"],
  "visit.cancel": ["إلغاء الزيارة", "Visit cancelled"],
  "visit.restore": ["استعادة الزيارة", "Visit restored"],
  "visit.carry_forward": ["ترحيل الزيارة", "Visit carried forward"],
  "visit.close": ["إغلاق الزيارة", "Visit closed"],
  "visit.closed": ["إغلاق الزيارة", "Visit closed"],
  "visit.queue": ["تغيير حالة الانتظار", "Queue status changed"],
  "visit.queue_reorder": ["تغيير ترتيب الانتظار", "Queue position changed"],
  workday_rollover: [
    "إغلاق الزيارة مع نهاية يوم العمل",
    "Visit closed at workday rollover",
  ],
  "record.create": ["حفظ سجل سريري", "Clinical record saved"],
  "record.amend": ["تعديل سجل سريري", "Clinical record amended"],
};

const fields: Record<string, [string, string]> = {
  createdAt: ["وقت التسجيل", "Registration time"],
  bookingDay: ["يوم الحجز", "Booking day"],
  bookingOrder: ["دور الحجز", "Booking position"],
  startAt: ["موعد الحجز", "Booking time"],
  endAt: ["نهاية الموعد", "Booking end time"],
  slotAt: ["موعد الزيارة", "Visit time"],
  visitType: ["نوع الزيارة", "Visit type"],
  priority: ["الأولوية", "Priority"],
  source: ["مصدر التسجيل", "Registration source"],
  chiefComplaint: ["الشكوى الرئيسية", "Chief complaint"],
  notes: ["الملاحظات", "Notes"],
  doctorNote: ["ملاحظة للطبيب", "Note for the doctor"],
  cancellationReason: ["سبب الإلغاء", "Cancellation reason"],
  closeReason: ["سبب الإغلاق", "Closure reason"],
  reason: ["السبب", "Reason"],
  status: ["الحالة", "Status"],
  lifecycle: ["حالة إغلاق الزيارة", "Visit lifecycle"],
  registrationOrigin: ["طريقة التسجيل", "Registration method"],
  arrivedAt: ["وقت الحضور", "Arrival time"],
  enteredAt: ["وقت دخول الغرفة", "Room entry time"],
  exitedAt: ["وقت الخروج من الغرفة", "Room exit time"],
  closedAt: ["وقت الإغلاق", "Closed at"],
  finishedAt: ["وقت انتهاء الكشف", "Consultation finished at"],
  operatingDay: ["يوم العمل", "Operating day"],
  fromDay: ["يوم العمل السابق", "Previous operating day"],
  toDay: ["يوم العمل الجديد", "New operating day"],
  queueOrder: ["ترتيب الانتظار", "Queue position"],
  queuePosition: ["ترتيب الانتظار", "Queue position"],
  observations: ["القياسات والعلامات الحيوية", "Measurements and vital signs"],
  requirements: ["متطلبات الاستقبال", "Intake requirements"],
  intake: ["بيانات الاستقبال", "Intake details"],
  paymentMode: ["طريقة الدفع", "Payment method"],
  transferType: ["نوع التحويل", "Transfer method"],
  kind: ["نوع السجل", "Record type"],
  recordKind: ["نوع السجل", "Record type"],
  ready: ["مكتمل", "Ready"],
  complete: ["مكتمل", "Complete"],
  completed: ["مكتمل", "Completed"],
  complaint: ["الشكوى", "Complaint"],
  measurements: ["القياسات", "Measurements"],
  value: ["القيمة", "Value"],
  unit: ["الوحدة", "Unit"],
  posture: ["وضع القياس", "Measurement position"],
  measuredAt: ["وقت القياس", "Measured at"],
};

const measurementNames: Record<string, [string, string]> = {
  weight: ["الوزن", "Weight"],
  height: ["الطول", "Height"],
  temperature: ["درجة الحرارة", "Temperature"],
  headCircumference: ["محيط الرأس", "Head circumference"],
  bmi: ["مؤشر كتلة الجسم", "Body mass index"],
  pulse: ["النبض", "Pulse"],
  respiratoryRate: ["معدل التنفس", "Respiratory rate"],
  oxygenSaturation: ["تشبع الأكسجين", "Oxygen saturation"],
};

export function visitTimelineTitle(action: string, lang: string) {
  return (
    actions[action]?.[lang === "ar" ? 0 : 1] ||
    (lang === "ar" ? "حدث في الزيارة" : "Visit event")
  );
}

export function visitTimelineActor(event: VisitTimelineEvent, lang: string) {
  if (event.actorId === "system") return lang === "ar" ? "النظام" : "System";
  return (
    (lang === "ar"
      ? event.actorName || event.actorNameEn
      : event.actorNameEn || event.actorName) ||
    (lang === "ar" ? "المستخدم غير معروف" : "Unknown actor")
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
