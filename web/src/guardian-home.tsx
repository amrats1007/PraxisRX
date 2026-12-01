import { displayLocale, formatQuantity } from "./i18n";
import { emptyDataText } from "./i18n";
import {
  ArrowLeft,
  ArrowRight,
  Baby,
  BriefcaseMedical,
  Cake,
  CalendarDays,
  CircleCheck,
  Clock3,
  Hash,
  Headset,
  HeartHandshake,
  Hourglass,
  ListOrdered,
  ShieldCheck,
  Stethoscope,
  TriangleAlert,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { children, field, list, type Row } from "./api";
import {
  ClinicContactDetails,
  clinicDayNames,
  clinicTime,
  clinicWeeklyHours,
} from "./clinic-presentation";
import { Card, day, State, time, useApp, useResource } from "./ui";
import { compareAppointmentSchedule } from "./appointment-schedule";
import "./guardian-booking-tags.css";
import "./guardian-home.css";
import { PatientName, PatientNameIcon } from "./patient-name";
import { receptionAge, receptionPatientReference } from "./reception-model";
import { guardianRelationship } from "./guardian-relationship";
import {
  guardianFeatureAccess,
  guardianPageAccess,
} from "./guardian-permissions";
import type { Lang } from "./i18n";

type Glance = {
  key: string;
  icon: LucideIcon;
  label: string;
  value: string;
  page: string;
  tone?: "attention";
};

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The clinic's weekday (0 = Sunday) and minutes past midnight, in Cairo. */
function clinicClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value || "";
  return {
    weekday: weekdays.indexOf(part("weekday")),
    minutes: Number(part("hour")) * 60 + Number(part("minute")),
  };
}

const clockMinutes = (value: unknown) => {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(value ?? ""));
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
};

/** A count for the welcome summary: a dash until the list has loaded. */
function glanceCount(
  resource: { loading: boolean; error: string; hasMore?: boolean },
  count: number,
) {
  if (resource.loading || resource.error) return "—";
  return String(count) + (resource.hasMore ? "+" : "");
}

/** The clinic's week, today first in emphasis, with whether it is open now. */
function GuardianClinicHours({ clinic, lang }: { clinic: Row; lang: Lang }) {
  const arabic = lang === "ar";
  const weekly = clinicWeeklyHours(clinic);
  if (!weekly.length) return null;
  const days = clinicDayNames(lang);
  const now = clinicClock();
  const today = weekly.find((entry) => entry.day === now.weekday);
  const opens = clockMinutes(today?.opens);
  const closes = clockMinutes(today?.closes);
  const open =
    opens !== undefined &&
    closes !== undefined &&
    (closes > opens
      ? now.minutes >= opens && now.minutes < closes
      : now.minutes >= opens || now.minutes < closes);
  // Egyptian weeks start on Saturday.
  const order = [6, 0, 1, 2, 3, 4, 5];
  return (
    <Card
      className="guardian-clinic-hours"
      title={arabic ? "مواعيد العيادة" : "Clinic Hours"}
      aside={
        <span className="guardian-open-state" data-open={open}>
          <span aria-hidden="true" />
          {open
            ? arabic
              ? "مفتوحة الآن"
              : "Open Now"
            : arabic
              ? "مغلقة الآن"
              : "Closed Now"}
        </span>
      }
    >
      <dl className="guardian-hours-list">
        {order.map((index) => {
          const hours = weekly.find((entry) => entry.day === index);
          const isToday = index === now.weekday;
          return (
            <div
              key={index}
              data-today={isToday || undefined}
              data-closed={!hours || undefined}
            >
              <dt>
                {days[index]}
                {isToday && (
                  <span className="guardian-today-tag">
                    {arabic ? "اليوم" : "Today"}
                  </span>
                )}
              </dt>
              <dd>
                {hours ? (
                  <bdi dir={arabic ? "rtl" : "ltr"}>
                    <span dir={arabic ? "rtl" : "ltr"}>
                      {clinicTime(hours.opens, lang)}
                    </span>
                    {" – "}
                    <span dir={arabic ? "rtl" : "ltr"}>
                      {clinicTime(hours.closes, lang)}
                    </span>
                  </bdi>
                ) : arabic ? (
                  "مغلق"
                ) : (
                  "Closed"
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}

/** The services the clinic offers. */
function GuardianClinicServices({
  clinic,
  lang,
}: {
  clinic: Row;
  lang: Lang;
}) {
  const arabic = lang === "ar";
  const name = (row: Row) => field(row, arabic ? "nameAr" : "nameEn");
  const services = list(clinic.services).filter(
    (service) => service.enabled && name(service),
  );
  if (!services.length) return null;
  return (
    <Card
      className="guardian-clinic-services"
      title={arabic ? "خدمات العيادة" : "Clinic Services"}
      aside={
        <span className="guardian-panel-icon" aria-hidden="true">
          <BriefcaseMedical size={20} />
        </span>
      }
    >
      <ul className="guardian-service-list">
        {services.map((service, index) => (
          <li key={service.id || index}>
            <Stethoscope size={16} aria-hidden="true" />
            {name(service)}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function GuardianHome({ clinic }: { clinic: Row }) {
  const { actor, lang, t, navigate } = useApp();
  const arabic = lang === "ar";
  const canManageChildren = guardianFeatureAccess(actor, "guardian-children");
  const canBook = guardianFeatureAccess(actor, "guardian-appointments");
  const childResource = useResource<Row>(
    canManageChildren ? "/guardian/children?limit=25" : null,
  );
  const appointments = useResource<Row[]>(
    canBook
      ? "/guardian/appointments?day=" + day() + "&bookingsOnly=true&limit=25"
      : null,
  );
  const bookingRequests = useResource<Row[]>(
    canBook ? "/guardian/booking-requests?status=pending&limit=25" : null,
  );
  const linked = children(childResource.data);
  const today = list(appointments.data)
    .slice()
    .sort(compareAppointmentSchedule);
  const pendingRequests = list(bookingRequests.data).length;
  const Arrow = arabic ? ArrowLeft : ArrowRight;
  const go = (page: string, patient?: Row) => {
    if (!guardianPageAccess(actor, page)) return;
    const context = patient
      ? { patientId: patient.id, patientName: patient.name }
      : undefined;
    if (navigate) navigate(page, context);
    else window.location.assign("/guardian/" + page);
  };
  const birthDate = (value: string) =>
    value
      ? new Intl.DateTimeFormat(displayLocale(lang), {
          dateStyle: "medium",
          timeZone: "UTC",
        }).format(new Date(value + "T00:00:00Z"))
      : "—";
  // The age reads as a plain value; an estimated birth date keeps its ≈ mark.
  const childAge = (child: Row) =>
    /^\d{4}-\d{2}-\d{2}$/.test(child.dob || "")
      ? receptionAge(child.dob, day(), lang)
      : "";
  const childFacts = (child: Row) =>
    [
      ["age", Cake, arabic ? "السن" : "Age", childAge(child)],
      [
        "gender",
        UserRound,
        t("gender"),
        child.gender ? t(String(child.gender)) : "",
      ],
      [
        "relationship",
        HeartHandshake,
        t("relationship"),
        guardianRelationship(child, lang, t),
      ],
      [
        "dob",
        CalendarDays,
        t("dob"),
        child.dob
          ? (child.dobEstimated ? "≈ " : "") + birthDate(child.dob)
          : "",
      ],
    ] as Array<[string, LucideIcon, string, string]>;
  const morning = clinicClock().minutes < 12 * 60;
  const greeting = arabic
    ? morning
      ? "صباح الخير، "
      : "مساء الخير، "
    : morning
      ? "Good morning, "
      : "Good evening, ";

  const glance: Glance[] = [];
  if (canManageChildren)
    glance.push({
      key: "patients",
      icon: Users,
      label: arabic ? "المرضى المرتبطون" : "Linked Patients",
      value: glanceCount(childResource, linked.length),
      page: "children",
    });
  if (canBook) {
    glance.push({
      key: "today",
      icon: CalendarDays,
      label: arabic ? "مواعيد اليوم" : "Today’s Appointments",
      value: glanceCount(appointments, today.length),
      page: "appointments",
    });
    glance.push({
      key: "requests",
      icon: Hourglass,
      label: arabic ? "طلبات قيد المراجعة" : "Pending Requests",
      value: glanceCount(bookingRequests, pendingRequests),
      page: "appointments",
      tone: pendingRequests > 0 ? "attention" : undefined,
    });
  }

  const hasHours = clinicWeeklyHours(clinic).length > 0;
  const hasServices = list(clinic.services).some(
    (service) =>
      service.enabled && field(service, arabic ? "nameAr" : "nameEn"),
  );
  const family = canManageChildren || canBook;
  const clinicInfo = hasHours || hasServices;

  return (
    <div className="guardian-home">
      <section
        className="guardian-welcome"
        aria-labelledby="guardian-welcome-title"
        data-glance={glance.length > 0 || undefined}
      >
        <Baby
          className="guardian-welcome-watermark"
          size={220}
          strokeWidth={1}
          aria-hidden="true"
        />
        <div className="guardian-welcome-text">
          <span className="guardian-kicker">
            <ShieldCheck size={16} aria-hidden="true" />
            {arabic ? "رعاية متصلة بعيادتك" : "Connected to Your Clinic"}
          </span>
          <h2 id="guardian-welcome-title">
            {greeting}
            {actor?.name}
          </h2>
          <p>
            {arabic
              ? "تابع خدمات العيادة المتاحة لحسابك وتواصل مع فريق العيادة للمساعدة."
              : "Access the clinic services available to your account and contact the clinic team for help."}
          </p>
          {family && (
            <div className="guardian-welcome-actions">
              {canBook && (
                <button className="primary" onClick={() => go("appointments")}>
                  <CalendarDays size={19} aria-hidden="true" />
                  {arabic ? "حجز موعد" : "Book an Appointment"}
                  <Arrow size={17} aria-hidden="true" />
                </button>
              )}
              {canManageChildren && (
                <button onClick={() => go("children")}>
                  <Users size={18} aria-hidden="true" />
                  {arabic ? "المرضى" : "Patients and Requests"}
                </button>
              )}
            </div>
          )}
        </div>
        {glance.length > 0 && (
          <ul
            className="guardian-glance"
            aria-label={arabic ? "ملخص سريع" : "At a Glance"}
          >
            {glance.map(({ key, icon: Icon, label, value, page, tone }) => {
              const content = (
                <>
                  <span className="guardian-glance-icon" aria-hidden="true">
                    <Icon size={19} />
                  </span>
                  <span className="guardian-glance-value">
                    <bdi>{value}</bdi>
                  </span>
                  <span className="guardian-glance-label">{label}</span>
                  {guardianPageAccess(actor, page) && (
                    <Arrow
                      className="guardian-glance-arrow"
                      size={16}
                      aria-hidden="true"
                    />
                  )}
                </>
              );
              return (
                <li key={key} data-glance={key} data-tone={tone}>
                  {guardianPageAccess(actor, page) ? (
                    <button
                      type="button"
                      aria-label={label + ": " + value}
                      onClick={() => go(page)}
                    >
                      {content}
                    </button>
                  ) : (
                    <div>{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {(family || clinicInfo) && (
        <div className="guardian-home-columns">
          {family && (
            <div className="guardian-home-main">
              {canManageChildren && (
                <Card
                  className="guardian-children-panel"
                  title={arabic ? "المرضى المرتبطون" : "Linked Patients"}
                  aside={
                    <button
                      className="guardian-text-action"
                      onClick={() => go("children")}
                    >
                      {arabic ? "إدارة المرضى" : "Manage Patients"}
                      <Arrow size={15} aria-hidden="true" />
                    </button>
                  }
                >
                  <State
                    resource={childResource}
                    moreLabel={
                      arabic ? "تحميل مرضى إضافيين" : "Load More Patients"
                    }
                  >
                    {linked.length > 0 ? (
                      <div className="guardian-child-grid">
                        {linked.map((child) => {
                          const fileNumber = receptionPatientReference(child);
                          return (
                            <article
                              className="guardian-child-card"
                              key={child.id}
                            >
                              <div className="guardian-child-identity">
                                <PatientNameIcon className="guardian-child-avatar" />
                                <div>
                                  <h3>{child.name}</h3>
                                  {fileNumber !== "—" && (
                                    <span className="guardian-child-file">
                                      <Hash size={14} aria-hidden="true" />
                                      {arabic
                                        ? "رقم الملف"
                                        : "File Number"}{" "}
                                      <bdi>{fileNumber}</bdi>
                                    </span>
                                  )}
                                </div>
                              </div>
                              <dl className="guardian-child-facts">
                                {childFacts(child).map(
                                  ([key, Icon, label, value]) => (
                                    <div key={key} data-field={key}>
                                      <dt>
                                        <Icon size={14} aria-hidden="true" />
                                        {label}
                                      </dt>
                                      <dd>
                                        <bdi>{value || "—"}</bdi>
                                      </dd>
                                    </div>
                                  ),
                                )}
                              </dl>
                            </article>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="guardian-start" data-empty-state="true">
                        <span className="guardian-start-icon">
                          <Users size={28} aria-hidden="true" />
                        </span>
                        <h3 data-empty-state="true">
                          {emptyDataText(arabic, "guardianLinkedChildren")}
                        </h3>
                        <p>
                          {arabic
                            ? "يربط فريق العيادة أطفالك بحسابك بعد التحقق من هويتك وصلة القرابة أثناء زيارة العيادة، ثم يتاح الحجز والسجل الطبي."
                            : "The clinic team links your children to your account after verifying your identity and relationship during a clinic visit; booking and medical records then become available."}
                        </p>
                      </div>
                    )}
                  </State>
                </Card>
              )}

              {canBook && (
                <Card
                  className="guardian-appointments-panel"
                  title={arabic ? "مواعيد اليوم" : "Today’s Appointments"}
                  aside={
                    <button
                      className="guardian-text-action"
                      onClick={() => go("appointments")}
                    >
                      {arabic
                        ? "كل المواعيد وطلبات الحجز"
                        : "All Appointments and Bookings"}
                      <Arrow size={15} aria-hidden="true" />
                    </button>
                  }
                >
                  <State
                    resource={appointments}
                    moreLabel={
                      arabic ? "تحميل مواعيد إضافية" : "Load More Appointments"
                    }
                  >
                    {today.length ? (
                      <ol className="guardian-today-list">
                        {today.map((appointment) => {
                          const visitType = field(appointment, "visitType");
                          const type = list(clinic.visitTypes).find(
                            (item) => item.id === visitType,
                          );
                          const typeName = type
                            ? field(
                                type,
                                arabic ? "nameAr" : "nameEn",
                                visitType,
                              )
                            : visitType;
                          const patient = linked.find(
                            (item) => item.id === appointment.patientId,
                          );
                          const { bookingDay, bookingOrder, priority } =
                            appointment;
                          const hasBookingOrder =
                            Number.isInteger(bookingOrder) && bookingOrder > 0;
                          const urgent = priority === "urgent";
                          return (
                            <li key={appointment.id}>
                              <article>
                                <h3>
                                  <PatientName>
                                    {field(
                                      appointment,
                                      "patientName",
                                      patient?.name || t("patient"),
                                    )}
                                  </PatientName>
                                </h3>
                                <p className="guardian-booking-tags">
                                  {typeName && (
                                    <span className="guardian-booking-tag">
                                      <Stethoscope
                                        size={14}
                                        aria-hidden="true"
                                      />
                                      {typeName}
                                    </span>
                                  )}
                                  {(urgent || priority === "normal") && (
                                    <span
                                      className="guardian-booking-tag"
                                      data-tone={urgent ? "urgent" : "normal"}
                                    >
                                      {urgent ? (
                                        <TriangleAlert
                                          size={14}
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <CircleCheck
                                          size={14}
                                          aria-hidden="true"
                                        />
                                      )}
                                      {t(priority)}
                                    </span>
                                  )}
                                  {bookingDay ? (
                                    hasBookingOrder && (
                                      <span
                                        className="guardian-booking-tag"
                                        data-tone="position"
                                      >
                                        <ListOrdered
                                          size={14}
                                          aria-hidden="true"
                                        />
                                        {arabic
                                          ? "دور الحجز"
                                          : "Booking Position"}{" "}
                                        <bdi
                                          dir="ltr"
                                          data-booking-order={bookingOrder}
                                        >
                                          {bookingOrder}
                                        </bdi>
                                      </span>
                                    )
                                  ) : (
                                    <span
                                      className="guardian-booking-tag"
                                      data-tone="position"
                                    >
                                      <Clock3 size={14} aria-hidden="true" />
                                      <bdi>
                                        {time(
                                          appointment.startAt ||
                                            appointment.slotAt,
                                          lang,
                                        )}
                                      </bdi>
                                    </span>
                                  )}
                                </p>
                              </article>
                            </li>
                          );
                        })}
                      </ol>
                    ) : (
                      <div
                        className="guardian-today-empty"
                        data-empty-state="true"
                      >
                        <span className="guardian-start-icon">
                          <CalendarDays size={26} aria-hidden="true" />
                        </span>
                        <h3 data-empty-state="true">
                          {emptyDataText(arabic, "guardianTodayAppointments")}
                        </h3>
                        <p>
                          {arabic
                            ? "يمكنك مراجعة حجوزاتك واختيار يوم متاح من صفحة «حجز زيارة»."
                            : "Review your bookings and choose an available day on the Book a Visit page."}
                        </p>
                      </div>
                    )}
                  </State>

                  <section
                    className="guardian-requests"
                    aria-labelledby="guardian-requests-title"
                  >
                    <h3 id="guardian-requests-title">
                      {arabic
                        ? "طلبات حجز بانتظار المراجعة"
                        : "Booking Requests Awaiting Review"}
                    </h3>
                    <State resource={bookingRequests}>
                      <div
                        className="guardian-requests-summary"
                        data-tone={
                          pendingRequests > 0 ? "attention" : undefined
                        }
                      >
                        <span
                          className="guardian-requests-icon"
                          aria-hidden="true"
                        >
                          <Hourglass size={20} />
                        </span>
                        {pendingRequests > 0 ? (
                          <div>
                            <p className="guardian-requests-count">
                              {bookingRequests.hasMore
                                ? arabic
                                  ? "أكثر من "
                                  : "More than "
                                : ""}
                              {formatQuantity(
                                pendingRequests,
                                "bookingRequest",
                                lang,
                              )}{" "}
                              {arabic
                                ? "بانتظار موافقة الاستقبال"
                                : "awaiting reception approval"}
                            </p>
                            <p>
                              {arabic
                                ? "لا يُعدّ الموعد مؤكدًا حتى يوافق عليه الاستقبال."
                                : "A requested time is confirmed only after reception approves it."}
                            </p>
                          </div>
                        ) : (
                          <p data-empty-state="compact">
                            {emptyDataText(
                              arabic,
                              "guardianPendingBookingRequests",
                            )}
                          </p>
                        )}
                        {pendingRequests > 0 && (
                          <button
                            className="guardian-text-action"
                            onClick={() => go("appointments")}
                          >
                            {arabic ? "مراجعة الطلبات" : "Review Requests"}
                            <Arrow size={15} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </State>
                  </section>
                </Card>
              )}
            </div>
          )}

          {clinicInfo && (
            <div className="guardian-home-side">
              <GuardianClinicHours clinic={clinic} lang={lang} />
              <GuardianClinicServices clinic={clinic} lang={lang} />
            </div>
          )}
        </div>
      )}

      <section className="guardian-help" aria-labelledby="guardian-help-title">
        <div className="guardian-help-intro">
          <span className="guardian-help-icon" aria-hidden="true">
            <Headset size={24} />
          </span>
          <div>
            <h2 id="guardian-help-title">
              {arabic
                ? "فريق العيادة بجانبك"
                : "The clinic team is here to help"}
            </h2>
            <p>
              {arabic
                ? "للمساعدة في ربط مريض أو تحديث بيانات حسابك، تواصل مع العيادة."
                : "Contact the clinic for help linking a patient or updating your account."}
            </p>
          </div>
        </div>
        <ClinicContactDetails
          clinic={clinic}
          lang={lang}
          mapsBelowAddress
          showEmail
        />
      </section>
    </div>
  );
}
