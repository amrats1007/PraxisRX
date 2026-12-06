import {
  CalendarCheck,
  CalendarRange,
  ChevronDown,
  ClipboardList,
  ListChecks,
  ShieldCheck,
} from "lucide-react";
import { useApp } from "../shared/ui";
import "./registration-policy.css";

const groups = [
  {
    id: "registration-policy-access",
    icon: CalendarCheck,
    title: ["إتاحة الحجز والتسجيل", "Booking and Registration Availability"],
    flags: [
      ["disableBooking", "إيقاف إنشاء الحجوزات", "Stop New Bookings"],
      [
        "disableGuardianRequests",
        "إيقاف استقبال طلبات حجز ولي الأمر",
        "Stop Accepting Guardian Booking Requests",
      ],
      [
        "disableDirectRegistration",
        "إيقاف التسجيل المباشر دون حجز",
        "Stop Direct Registration Without a Booking",
      ],
      [
        "disableSameDayBooking",
        "منع حجز زيارة في اليوم نفسه",
        "Block Same-Day Bookings",
      ],
      [
        "disableUrgent",
        "إيقاف تسجيل وحجز الزيارات المستعجلة",
        "Stop Urgent Registrations and Bookings",
      ],
    ],
  },
  {
    id: "registration-policy-window",
    icon: CalendarRange,
    title: ["مواعيد الحجز والتعارضات", "Booking Window and Conflicts"],
    showAdvanceDays: true,
    flags: [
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
    ],
  },
  {
    id: "registration-policy-requirements",
    icon: ClipboardList,
    title: ["متطلبات التسجيل والسعة", "Registration Requirements and Capacity"],
    flags: [
      [
        "requireBookingComplaint",
        "اشتراط سبب الزيارة عند الحجز",
        "Require a Chief Complaint When Booking",
      ],
      [
        "requireRegistrationComplaint",
        "اشتراط سبب الزيارة عند تسجيل الحضور",
        "Require a Chief Complaint at Attendance",
      ],
      [
        "disableCapacityOverride",
        "منع تجاوز السعة حتى مع تأكيد الموظف",
        "Block Staff Capacity Overrides",
      ],
    ],
  },
  {
    id: "registration-policy-management",
    icon: ListChecks,
    title: ["إدارة الحجوزات والزيارات", "Booking and Visit Management"],
    flags: [
      [
        "disableRegistrationEdit",
        "منع تعديل بيانات تسجيل الزيارة",
        "Block Visit Registration Edits",
      ],
      [
        "disableRescheduling",
        "منع تعديل بيانات الحجز أو موعده",
        "Block Booking Edits and Rescheduling",
      ],
      [
        "disableCancellation",
        "منع إلغاء الحجوزات والزيارات",
        "Block Booking and Visit Cancellation",
      ],
      [
        "disableRestoration",
        "منع استعادة الحجوزات والزيارات الملغاة",
        "Block Cancelled Booking and Visit Restoration",
      ],
      ["disableNoShow", "منع تسجيل عدم الحضور", "Block Marking No-Show"],
      [
        "disableReorder",
        "منع إعادة ترتيب الحجوزات والانتظار",
        "Block Booking and Queue Reordering",
      ],
      [
        "disableSwap",
        "منع تبديل مواعيد الحجوزات",
        "Block Swapping Booking Times",
      ],
      [
        "disableCarryForward",
        "منع ترحيل زيارة الانتظار إلى يوم العمل الحالي",
        "Block carrying waiting visits to the current workday",
      ],
    ],
  },
] as const;

const advanceDays = [
  ["minAdvanceDays", "أقل عدد أيام قبل الحجز", "Minimum Advance Days"],
  [
    "maxAdvanceDays",
    "أقصى عدد أيام للحجز المسبق (0 = دون حد)",
    "Maximum advance days (0 = unlimited)",
  ],
] as const;

export type RegistrationPolicy = Partial<
  Record<(typeof groups)[number]["flags"][number][0], boolean> &
    Record<(typeof advanceDays)[number][0], number>
>;

export function RegistrationPolicyNavigation() {
  const { lang } = useApp();
  const ar = lang === "ar";
  return (
    <nav
      className="registration-policy-navigation"
      aria-label={ar ? "أقسام القواعد" : "Rule Sections"}
    >
      {groups.map(({ id, title, icon: Icon }) => (
        <button
          type="button"
          key={id}
          onClick={() => {
            const heading = document.getElementById(id);
            heading?.focus({ preventScroll: true });
            heading?.scrollIntoView({ block: "start" });
          }}
        >
          <Icon size={19} aria-hidden="true" />
          <span>{title[ar ? 0 : 1]}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      ))}
    </nav>
  );
}

export function RegistrationPolicySettings({
  value,
  onChange,
  disabled,
}: {
  value: RegistrationPolicy;
  onChange: (value: RegistrationPolicy) => void;
  disabled: boolean;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  return (
    <div className="wide registration-policy-groups">
      {groups.map((group) => {
        const Icon = group.icon;
        return (
          <section
            key={group.id}
            className="registration-policy-group"
            aria-labelledby={group.id}
          >
            <h2 id={group.id} tabIndex={-1}>
              <Icon size={20} aria-hidden="true" />
              {group.title[ar ? 0 : 1]}
            </h2>
            {"showAdvanceDays" in group && (
              <div className="registration-policy-fields registration-policy-days">
                {advanceDays.map(([key, arabic, english]) => {
                  // The server refuses a maximum below the minimum; say so on
                  // the field instead of after saving. 0 means no maximum.
                  const min = value.minAdvanceDays ?? 0,
                    max = value.maxAdvanceDays ?? 0;
                  const rangeError =
                    key === "maxAdvanceDays" && max > 0 && max < min
                      ? ar
                        ? "أقصى عدد أيام يجب ألا يقل عن أقل عدد أيام، أو اجعله 0 دون حد."
                        : "Maximum days must not be less than minimum days, or set it to 0 for no limit."
                      : "";
                  return (
                    <label key={key} className="field">
                      <span>{ar ? arabic : english}</span>
                      <input
                        type="number"
                        name={key}
                        min={0}
                        max={3650}
                        step={1}
                        required
                        value={value[key] ?? 0}
                        disabled={disabled}
                        aria-invalid={rangeError ? true : undefined}
                        aria-describedby={
                          rangeError ? `${key}-range-error` : undefined
                        }
                        ref={(input) => input?.setCustomValidity(rangeError)}
                        onChange={(e) =>
                          onChange({ ...value, [key]: e.target.valueAsNumber })
                        }
                      />
                      {rangeError && (
                        <small
                          id={`${key}-range-error`}
                          className="field-error"
                          role="alert"
                        >
                          {rangeError}
                        </small>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
            <div className="registration-policy-fields">
              {group.flags.map(([key, arabic, english]) => (
                <label
                  key={key}
                  className="system-toggle registration-policy-toggle"
                >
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
            </div>
          </section>
        );
      })}
      <aside className="registration-policy-integrity">
        <ShieldCheck size={22} aria-hidden="true" />
        <div>
          <h2>{ar ? "قواعد إلزامية" : "Mandatory Rules"}</h2>
          <p>
            {ar
              ? "يُسجّل الحضور مرة واحدة لكل حجز، وتبقى هوية المريض والسجلات والمدفوعات محمية. لا يمكن إنشاء زيارة انتظار أو فحص ثانية للمريض أثناء وجوده بالفعل. تسري صلاحيات الحساب والسعة اليومية ومتطلبات نوع الزيارة."
              : "Attendance is recorded once per booking, with patient identity, record and payment safeguards. A patient can have only one waiting or in-room visit. Account permissions, daily capacity and visit-type requirements still apply."}
          </p>
        </div>
      </aside>
    </div>
  );
}
