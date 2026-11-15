import { AdministrationSection } from "./administration-design";
import { useApp } from "./ui";

const flags = [
  [
    "disableRegistrationEdit",
    "منع تعديل بيانات تسجيل الزيارة",
    "Block visit registration edits",
  ],
  [
    "disableGuardianRequests",
    "إيقاف استقبال طلبات حجز ولي الأمر",
    "Stop accepting guardian booking requests",
  ],
  [
    "allowMultipleSameDayBookings",
    "السماح بأكثر من حجز للمريض في اليوم نفسه",
    "Allow multiple bookings for a patient on the same day",
  ],
  [
    "allowBookingWithUpcoming",
    "السماح بالحجز مع وجود حجز قائم اليوم أو لاحقًا",
    "Allow booking with an outstanding booking today or later",
  ],
  [
    "allowDirectWithUpcoming",
    "السماح بالتسجيل المباشر مع وجود حجز قائم",
    "Allow direct registration with an outstanding booking",
  ],
  [
    "blockBookingWithOpenVisit",
    "منع الحجز مع وجود زيارة مفتوحة للمريض",
    "Block bookings while the patient has an open visit",
  ],
  [
    "blockRepeatDirectSameDay",
    "منع تكرار التسجيل المباشر للمريض في اليوم نفسه",
    "Block repeat direct registration on the same day",
  ],
  ["disableBooking", "إيقاف إنشاء الحجوزات", "Stop new bookings"],
  [
    "disableDirectRegistration",
    "إيقاف التسجيل المباشر دون حجز",
    "Stop direct registration without a booking",
  ],
  [
    "disableSameDayBooking",
    "منع حجز زيارة في اليوم نفسه",
    "Block same-day bookings",
  ],
  [
    "disableUrgent",
    "إيقاف تسجيل وحجز الزيارات المستعجلة",
    "Stop urgent registrations and bookings",
  ],
  [
    "disableCapacityOverride",
    "منع تجاوز السعة حتى مع تأكيد الموظف",
    "Block staff capacity overrides",
  ],
  [
    "requireBookingComplaint",
    "اشتراط سبب الزيارة عند الحجز",
    "Require a chief complaint when booking",
  ],
  [
    "requireRegistrationComplaint",
    "اشتراط سبب الزيارة عند تسجيل الحضور",
    "Require a chief complaint at attendance",
  ],
  [
    "disableCancellation",
    "منع إلغاء الحجوزات والزيارات",
    "Block booking and visit cancellation",
  ],
  [
    "disableRescheduling",
    "منع تعديل بيانات الحجز أو موعده",
    "Block booking edits and rescheduling",
  ],
  [
    "disableRestoration",
    "منع استعادة الحجوزات والزيارات الملغاة",
    "Block cancelled booking and visit restoration",
  ],
  ["disableNoShow", "منع تسجيل عدم الحضور", "Block marking no-show"],
  [
    "disableReorder",
    "منع إعادة ترتيب الحجوزات والانتظار",
    "Block booking and queue reordering",
  ],
  ["disableSwap", "منع تبديل مواعيد الحجوزات", "Block swapping booking times"],
  [
    "disableCarryForward",
    "منع ترحيل زيارة الانتظار إلى يوم العمل الحالي",
    "Block carrying waiting visits to the current workday",
  ],
] as const;
export type RegistrationPolicy = Partial<
  Record<(typeof flags)[number][0], boolean>
> & {
  minAdvanceDays?: number;
  maxAdvanceDays?: number;
};

export function RegistrationPolicySettings({
  value = {},
  onChange,
  disabled,
}: {
  value?: RegistrationPolicy;
  onChange: (value: RegistrationPolicy) => void;
  disabled: boolean;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  return (
    <>
      <AdministrationSection
        className="wide administration-settings-group"
        title={
          ar ? "قواعد تسجيل الزيارات والحجز" : "Registration and booking rules"
        }
      >
        <p className="wide">
          {ar
            ? "تطبق القواعد في الخادم على الحجز والتعديل والاستعادة وحجز المتابعة واعتماد طلبات ولي الأمر. إيقاف الحجز لا يمنع تسجيل حضور حجز قائم. صلاحيات الحساب وإغلاق البيانات تظل مطلوبة."
            : "Server rules cover bookings, edits, restoration, follow-up bookings and guardian request approval. Stopping new bookings still permits attendance of an existing booking. Account permissions and data access remain required."}
        </p>
        {flags.map(([key, arabic, english]) => (
          <label key={key} className="field">
            <span>{ar ? arabic : english}</span>
            <input
              type="checkbox"
              name={key}
              checked={value[key] ?? key === "blockBookingWithOpenVisit"}
              disabled={disabled}
              onChange={(e) =>
                onChange({
                  blockBookingWithOpenVisit: true,
                  ...value,
                  [key]: e.target.checked,
                })
              }
            />
          </label>
        ))}
        {(["minAdvanceDays", "maxAdvanceDays"] as const).map((key) => (
          <label key={key} className="field">
            <span>
              {key === "minAdvanceDays"
                ? ar
                  ? "أقل عدد أيام قبل الحجز"
                  : "Minimum advance days"
                : ar
                  ? "أقصى عدد أيام للحجز المسبق (0 = دون حد)"
                  : "Maximum advance days (0 = unlimited)"}
            </span>
            <input
              type="number"
              name={key}
              min={0}
              max={3650}
              step={1}
              required
              value={value[key] ?? 0}
              disabled={disabled}
              onChange={(e) =>
                onChange({ ...value, [key]: e.target.valueAsNumber })
              }
            />
          </label>
        ))}
        <p className="wide">
          {ar
            ? "قواعد إلزامية: حضور واحد للحجز نفسه، وعدم إنشاء زيارة انتظار أو فحص ثانية للمريض أثناء وجوده بالفعل، والتحقق من هوية المريض، وحماية السجلات والمدفوعات. عند السماح بحجوزات متعددة قد تظل سعة اليوم ومتطلبات نوع الزيارة مانعة للحجز."
            : "Mandatory integrity rules: one attendance per booking, no second waiting or in-room visit for the same patient, patient identity checks, and record and payment protection. Daily capacity and visit-type requirements still apply when multiple bookings are enabled."}
        </p>
      </AdministrationSection>
    </>
  );
}

export function RegistrationPolicyLinks() {
  const { lang, navigate } = useApp(),
    ar = lang === "ar";
  return (
    <>
      <AdministrationSection
        className="wide administration-settings-group"
        title={
          ar
            ? "إعدادات مرتبطة بالتسجيل والحجز"
            : "Related registration and booking settings"
        }
      >
        <div className="form-actions">
          {[
            [
              "registration-sources",
              "مصادر التسجيل والحجز",
              "Registration and booking sources",
            ],
            [
              "hours",
              "أيام العمل والمواعيد والإجازات",
              "Workdays, hours and holidays",
            ],
            [
              "visit-types",
              "أنواع الزيارات والأسعار ومتطلباتها",
              "Visit types, fees and requirements",
            ],
            [
              "booking-capacity",
              "السعة اليومية وحدود بوابة ولي الأمر",
              "Daily capacity and guardian limits",
            ],
            [
              "vitals",
              "القياسات ومتطلبات دخول غرفة الطبيب",
              "Measurements and room-entry requirements",
            ],
            ["payment-methods", "طرق الدفع", "Payment methods"],
            ["team", "الحسابات والصلاحيات", "Accounts and permissions"],
          ].map(([id, arabic, english]) => (
            <button key={id} type="button" onClick={() => navigate?.(id)}>
              {ar ? arabic : english}
            </button>
          ))}
        </div>
      </AdministrationSection>
    </>
  );
}
