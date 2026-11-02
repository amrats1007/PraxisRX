import { displayLocale } from "./i18n";
import { emptyDataText } from "./i18n";
import {
  ArrowLeft,
  ArrowRight,
  Baby,
  CalendarDays,
  CircleCheck,
  Clock3,
  FileHeart,
  FileText,
  MessageCircle,
  Plus,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import { children, field, list, type Row } from "./api";
import { ClinicContactDetails } from "./clinic-presentation";
import { Badge, Card, day, State, useApp, useResource } from "./ui";
import {
  AppointmentSchedule,
  compareAppointmentSchedule,
} from "./appointment-schedule";
import "./guardian-home.css";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { PatientName, PatientNameIcon } from "./patient-name";
import {
  guardianFeatureAccess,
  guardianPageAccess,
} from "./guardian-permissions";

export function GuardianHome({ clinic }: { clinic: Row }) {
  const { actor, lang, t, navigate } = useApp();
  const arabic = lang === "ar";
  const canManageChildren = guardianFeatureAccess(actor, "guardian-children");
  const canBook = guardianFeatureAccess(actor, "guardian-appointments");
  const canReadRecords = guardianFeatureAccess(actor, "guardian-records");
  const canReadDocuments = guardianFeatureAccess(actor, "guardian-documents");
  const canUsePayments = guardianFeatureAccess(actor, "guardian-payments");
  const canChat = guardianFeatureAccess(actor, "guardian-chat");
  const childResource = useResource<Row>(
    canManageChildren ? "/guardian/children?limit=25" : null,
  );
  const appointments = useResource<Row[]>(
    canBook ? "/guardian/appointments?day=" + day() + "&limit=25" : null,
  );
  const bookingRequests = useResource<Row[]>(
    canBook ? "/guardian/booking-requests?status=pending&limit=25" : null,
  );
  const linked = children(childResource.data);
  const requests = list(childResource.data?.requests).filter(
    (request) => field(request, "status", "pending") === "pending",
  );
  const today = list(appointments.data)
    .slice()
    .sort(compareAppointmentSchedule);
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

  return (
    <div className="guardian-home">
      <section
        className="guardian-welcome"
        aria-labelledby="guardian-welcome-title"
      >
        <div>
          <span className="guardian-kicker">
            <ShieldCheck size={17} aria-hidden="true" />
            {arabic ? "رعاية متصلة بعيادتك" : "Connected to your clinic"}
          </span>
          <h2 id="guardian-welcome-title">
            {arabic ? "أهلًا، " : "Welcome, "}
            {actor?.name}
          </h2>
          <p>
            {arabic
              ? "تابع خدمات العيادة المتاحة لحسابك وتواصل مع فريق العيادة للمساعدة."
              : "Access the clinic services available to your account and contact the clinic team for help."}
          </p>
          <div className="guardian-welcome-actions">
            {canBook && (
              <button className="primary" onClick={() => go("appointments")}>
                <CalendarDays size={19} aria-hidden="true" />
                {arabic ? "حجز موعد" : "Book an appointment"}
                <Arrow size={17} aria-hidden="true" />
              </button>
            )}
            {canManageChildren && (
              <button onClick={() => go("children")}>
                <Users size={18} aria-hidden="true" />
                {arabic ? "المرضى وطلبات الإضافة" : "Patients and requests"}
              </button>
            )}
          </div>
        </div>
        <div className="guardian-welcome-art" aria-hidden="true">
          <div>
            <Baby size={52} strokeWidth={1.5} />
          </div>
          <span className="guardian-welcome-check">
            <CircleCheck size={25} />
          </span>
          <span className="guardian-welcome-calendar">
            <CalendarDays size={25} />
          </span>
        </div>
      </section>

      {(canManageChildren || canBook) && (
        <div className="guardian-home-columns">
          {canManageChildren && (
            <Card
              className="guardian-children-panel"
              title={arabic ? "المرضى المرتبطون بحسابك" : "Linked patients"}
              aside={
                <button
                  className="guardian-text-action"
                  onClick={() => go("children")}
                >
                  {arabic ? "إدارة المرضى" : "Manage patients"}
                  <Arrow size={15} aria-hidden="true" />
                </button>
              }
            >
              <State
                resource={childResource}
                moreLabel={arabic ? "تحميل مرضى إضافيين" : "Load more patients"}
              >
                {linked.length > 0 ? (
                  <div className="guardian-child-grid">
                    {linked.map((child) => (
                      <article className="guardian-child-card" key={child.id}>
                        <div className="guardian-child-identity">
                          <PatientNameIcon className="guardian-child-avatar" />
                          <div>
                            <h3>{child.name}</h3>
                            <PatientNationalIdBadge patient={child} />
                            <span className="guardian-linked-label">
                              <CircleCheck size={13} aria-hidden="true" />
                              {arabic
                                ? "مرتبط بحسابك"
                                : "Linked to your account"}
                            </span>
                          </div>
                        </div>
                        <p className="guardian-child-dob">
                          {t("dob")}{" "}
                          <span>
                            {birthDate(child.dob)}
                            {child.dobEstimated
                              ? arabic
                                ? " (تقريبي)"
                                : " (estimated)"
                              : ""}
                          </span>
                        </p>
                        <div className="guardian-child-actions">
                          {canReadRecords && (
                            <button
                              aria-label={
                                arabic
                                  ? `السجل الطبي للمريض ${child.name}`
                                  : `Medical records for ${child.name}`
                              }
                              onClick={() => go("records", child)}
                            >
                              <FileHeart size={17} aria-hidden="true" />
                              {arabic ? "السجل الطبي" : "Medical records"}
                            </button>
                          )}
                          {canUsePayments && (
                            <button
                              aria-label={
                                arabic
                                  ? `الحسابات للمريض ${child.name}`
                                  : `Patient account for ${child.name}`
                              }
                              onClick={() => go("finance", child)}
                            >
                              <Wallet size={17} aria-hidden="true" />
                              {arabic ? "الحسابات" : "Patient account"}
                            </button>
                          )}
                          {canReadDocuments && (
                            <button
                              aria-label={
                                arabic
                                  ? `المستندات للمريض ${child.name}`
                                  : `Documents for ${child.name}`
                              }
                              onClick={() => go("documents", child)}
                            >
                              <FileText size={17} aria-hidden="true" />
                              {arabic ? "المستندات" : "Documents"}
                            </button>
                          )}
                          {canBook && (
                            <button
                              aria-label={
                                arabic
                                  ? `حجز موعد للمريض ${child.name}`
                                  : `Book an appointment for ${child.name}`
                              }
                              onClick={() => go("appointments", child)}
                            >
                              <CalendarDays size={17} aria-hidden="true" />
                              {arabic ? "حجز موعد" : "Book"}
                            </button>
                          )}
                          {canChat && (
                            <button
                              aria-label={
                                arabic
                                  ? `محادثة عن المريض ${child.name}`
                                  : `Message about ${child.name}`
                              }
                              onClick={() => go("chat", child)}
                            >
                              <MessageCircle size={17} aria-hidden="true" />
                              {arabic ? "محادثة" : "Message"}
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="guardian-start" data-empty-state="true">
                    <span className="guardian-start-icon">
                      <Users size={29} aria-hidden="true" />
                    </span>
                    <h3 data-empty-state="true">
                      {emptyDataText(arabic, "guardianLinkedChildren")}
                    </h3>
                    <p>
                      {arabic
                        ? "أرسل طلب إضافة المريض. يتحقق فريق العيادة من الهوية وصلة القرابة أثناء الزيارة قبل إتاحة الحجز والسجل الطبي."
                        : "Request to add a patient. The clinic verifies identity and your relationship in person before booking and medical records become available."}
                    </p>
                    <button onClick={() => go("children")}>
                      <Plus size={17} aria-hidden="true" />
                      {t("requestChild")}
                    </button>
                  </div>
                )}
                {requests.length > 0 && (
                  <div className="guardian-pending">
                    <h3>
                      <Clock3 size={17} aria-hidden="true" />
                      {arabic
                        ? "طلبات إضافة المرضى"
                        : "Patient registration requests"}
                    </h3>
                    {requests.map((request) => (
                      <div key={request.id}>
                        <span>
                          <PatientName>{request.name}</PatientName>
                        </span>
                        <Badge>{field(request, "status", "pending")}</Badge>
                      </div>
                    ))}
                    <p>
                      {arabic
                        ? "يتابع فريق العيادة هذه الطلبات للتحقق من الهوية وصلة القرابة."
                        : "The clinic team reviews these requests to verify identity and relationship."}
                    </p>
                  </div>
                )}
              </State>
            </Card>
          )}

          {canBook && (
            <Card
              className="guardian-appointments-panel"
              title={arabic ? "مواعيد اليوم" : "Today’s appointments"}
              aside={
                <CalendarDays
                  size={22}
                  className="guardian-panel-icon"
                  aria-hidden="true"
                />
              }
            >
              <State
                resource={appointments}
                moreLabel={
                  arabic ? "تحميل مواعيد إضافية" : "Load more appointments"
                }
              >
                {today.length ? (
                  <div className="guardian-today-list">
                    {today.map((appointment) => {
                      const type = list(clinic.visitTypes).find(
                        (item) => item.id === field(appointment, "visitType"),
                      );
                      return (
                        <article key={appointment.id}>
                          <div className="guardian-appointment-time">
                            {appointment.bookingDay ? (
                              <CalendarDays size={18} aria-hidden="true" />
                            ) : (
                              <Clock3 size={18} aria-hidden="true" />
                            )}
                            <AppointmentSchedule
                              appointment={appointment}
                              lang={lang}
                            />
                          </div>
                          <h3>
                            <PatientName>
                              {field(
                                appointment,
                                "patientName",
                                linked.find(
                                  (item) =>
                                    item.id === field(appointment, "patientId"),
                                )?.name || t("patient"),
                              )}
                            </PatientName>
                          </h3>
                          <PatientNationalIdBadge
                            patient={linked.find(
                              (item) => item.id === appointment.patientId,
                            )}
                          />
                          <p>
                            {type
                              ? field(type, arabic ? "nameAr" : "nameEn")
                              : field(appointment, "visitType")}
                          </p>
                          <Badge>{appointment.status}</Badge>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="guardian-today-empty" data-empty-state="true">
                    <CalendarDays size={32} aria-hidden="true" />
                    <h3 data-empty-state="true">
                      {emptyDataText(arabic, "guardianTodayAppointments")}
                    </h3>
                    <p>
                      {arabic
                        ? "يمكنك مراجعة حجوزاتك واختيار وقت متاح من صفحة المواعيد."
                        : "Review your bookings and choose an available time on the appointments page."}
                    </p>
                  </div>
                )}
                <button
                  className="guardian-text-action"
                  onClick={() => go("appointments")}
                >
                  {arabic
                    ? "كل المواعيد والحجوزات"
                    : "All appointments and bookings"}
                  <Arrow size={16} aria-hidden="true" />
                </button>
              </State>
            </Card>
          )}
        </div>
      )}

      {canBook && (
        <Card
          title={
            arabic
              ? "طلبات حجز بانتظار المراجعة"
              : "Booking requests awaiting review"
          }
        >
          <State resource={bookingRequests}>
            {bookingRequests.data?.length ? (
              <p>
                {bookingRequests.data.length}
                {bookingRequests.hasMore ? "+" : ""} ·{" "}
                {arabic
                  ? "طلبات غير مؤكدة؛ يتأكد الوقت عند موافقة الاستقبال"
                  : "Unconfirmed requests; reception approval confirms the time"}
              </p>
            ) : (
              <p data-empty-state="true">
                {emptyDataText(arabic, "guardianPendingBookingRequests")}
              </p>
            )}
            <button onClick={() => go("appointments")}>
              {arabic ? "مراجعة طلبات المواعيد" : "Review appointment requests"}
            </button>
          </State>
        </Card>
      )}
      {(canReadRecords || canReadDocuments || canUsePayments || canChat) && (
        <section
          className="guardian-shortcuts"
          aria-label={arabic ? "خدمات حسابك" : "Your account services"}
        >
          {[
            {
              page: "records",
              icon: FileHeart,
              title: arabic ? "السجلات الطبية" : "Medical records",
              body: arabic
                ? "السجلات المحفوظة ونتائج الفحوصات."
                : "Saved records and test results.",
            },
            {
              page: "documents",
              icon: FileText,
              title: arabic ? "المستندات والتصدير" : "Documents and export",
              body: arabic
                ? "تنزيل المستندات الصادرة وتصدير السجل الزمني."
                : "Download issued documents and export the clinical timeline.",
            },
            {
              page: "finance",
              icon: Wallet,
              title: arabic ? "حسابات المرضى" : "Patient accounts",
              body: arabic
                ? "الرسوم والمدفوعات المؤكدة."
                : "Charges and confirmed payments.",
            },
            {
              page: "chat",
              icon: MessageCircle,
              title: arabic ? "تواصل مع العيادة" : "Contact the clinic",
              body: arabic
                ? "محادثات آمنة مع فريق العيادة حول رعاية المريض."
                : "Secure conversations with the clinic about the patient’s care.",
            },
          ]
            .filter((item) => guardianPageAccess(actor, item.page))
            .map((item) => (
              <button
                className="guardian-shortcut"
                key={item.page}
                onClick={() => go(item.page)}
              >
                <span className="guardian-shortcut-icon">
                  <item.icon size={24} aria-hidden="true" />
                </span>
                <span>
                  <strong>{item.title}</strong>
                  <small>{item.body}</small>
                </span>
                <Arrow size={18} aria-hidden="true" />
              </button>
            ))}
        </section>
      )}
      <section className="guardian-help" aria-labelledby="guardian-help-title">
        <div>
          <h2 id="guardian-help-title">
            {arabic ? "فريق العيادة بجانبك" : "The clinic team is here to help"}
          </h2>
          <p>
            {arabic
              ? "للمساعدة في ربط مريض أو تحديث بيانات حسابك، تواصل مع العيادة."
              : "Contact the clinic for help linking a patient or updating your account."}
          </p>
        </div>
        <ClinicContactDetails clinic={clinic} lang={lang} />
      </section>
    </div>
  );
}
