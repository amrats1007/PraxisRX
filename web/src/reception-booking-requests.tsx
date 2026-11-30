import { NumericDateInput } from "./numeric-date-input";
import { useOperationNotice } from "./operation-feedback";
import { emptyDataText } from "./i18n";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarX2,
  FlaskConical,
  Search,
  UserX,
  UsersRound,
} from "lucide-react";
import type { Row } from "./api";
import { ActionButton } from "./action-button";
import { useApplicationOperation } from "./application-access";
import { BookingTestResultsList } from "./booking-test-results";
import Modal from "./modal";
import { State, useApp, useResource } from "./ui";
import { displayLocale } from "./i18n";
import { PatientName } from "./patient-name";
import { RegistrationDialog } from "./registration-dialog";
import { ReceptionAppointmentCancel } from "./reception-appointment-cancel";
import { ReceptionPagination } from "./reception-pagination";
import {
  receptionAppointmentDay,
  receptionCapabilities,
  receptionLabel,
  type ReceptionBookingRequest,
} from "./reception-model";
import {
  registrationPolicyBlock,
  useRegistrationPolicy,
} from "./registration-policy-access";
import "./reception-booking-requests.css";

export function ReceptionBookingRequests({
  clinic,
  source = "doctor_followup",
}: {
  clinic: Row;
  source?: "doctor_followup" | "guardian_portal";
}) {
  const { actor, lang, online, receptionAccessPending } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor);
  const [status, setStatus] = useState("pending"),
    [day, setDay] = useState(""),
    [search, setSearch] = useState(""),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState<ReceptionBookingRequest | null>(null),
    [resultsRequestId, setResultsRequestId] = useState<string | null>(null),
    [bookingAction, setBookingAction] = useState<{
      row: ReceptionBookingRequest;
      action: "edit" | "cancel";
    } | null>(null),
    setNotice = useOperationNotice();
  const canEdit = useApplicationOperation(
    "appointments.manage",
    "appointments",
  );
  const canCancel = useApplicationOperation(
    "appointments.delete",
    "appointments",
  );
  const policy = useRegistrationPolicy();
  const editBlocked = registrationPolicyBlock(policy, "reschedule", ar);
  const cancelBlocked = registrationPolicyBlock(policy, "cancel", ar);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const guardian = source === "guardian_portal";
  const notesLabel = ar ? "الملاحظات" : "Notes";
  const testsLabel = ar ? "الفحوصات" : "Tests";
  // "All" mixes booked and unbooked rows; unbooked ones show "—" there.
  const showBookingColumns = status === "booked" || status === "all";
  const listPath =
    (c.booking || c.review) && !receptionAccessPending
      ? `/staff/reception/followups?status=${status}&limit=25&source=${source}${guardian ? "&includeGuardian=true" : ""}${day ? "&day=" + encodeURIComponent(day) : ""}`
      : null;
  const requests = useResource<ReceptionBookingRequest[]>(
    listPath && query
      ? `${listPath}&search=${encodeURIComponent(query)}`
      : listPath,
    "page",
    { keepPreviousDataFor: listPath ?? undefined },
  );
  const resultsRequest =
    guardian && listPath
      ? requests.data?.find((row) => row.id === resultsRequestId)
      : undefined;
  const searchPending = search.trim() !== query || requests.showingPreviousData;
  const activeAction =
    !receptionAccessPending &&
    bookingAction &&
    (bookingAction.action === "edit" ? canEdit : canCancel)
      ? bookingAction
      : null;
  const actionRow = activeAction?.row;
  const bookingQuery = actionRow
    ? new URLSearchParams({
        appointmentId: actionRow.appointmentId,
        patientId: actionRow.patientId,
        status: "scheduled",
      })
    : null;
  if (bookingQuery && actionRow && actionRow.appointmentActionable == null) {
    // Older appointment lists ignore appointmentId, so narrow the lookup by day.
    const bookedDay = receptionAppointmentDay({
      bookingDay: actionRow.bookingDay,
      startAt: actionRow.appointmentStartAt,
    });
    if (bookedDay) bookingQuery.set("day", bookedDay);
  }
  const linkedBooking = useResource<Row[]>(
    bookingQuery ? `/staff/appointments?${bookingQuery}` : null,
    "all",
  );
  const appointment = linkedBooking.data?.find(
    (row) => row.id === actionRow?.appointmentId,
  );
  const appointmentAvailable =
    appointment?.status === "scheduled" &&
    !appointment.arrivedAt &&
    !appointment.visitId;
  const closeAction = () => setBookingAction(null);
  const saveAction = () => {
    closeAction();
    requests.reload();
  };
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const editVisitLabel = ar ? "تعديل الزيارة" : "Edit Visit";
  const cancelVisitLabel = ar ? "إلغاء الزيارة" : "Cancel Visit";
  const searchLabel = ar
    ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
    : "Patient name, file number, phone or address";
  const calendarDate = (value: string) =>
    value
      ? new Intl.DateTimeFormat(displayLocale(lang), {
          dateStyle: "medium",
          timeZone: "Africa/Cairo",
        }).format(new Date(value))
      : "—";
  const typeName = (id: string, nameAr?: string, nameEn?: string) => {
    const current = (clinic.visitTypes || []).find(
      (type: Row) => type.id === id,
    );
    return (
      (ar ? nameAr || current?.nameAr : nameEn || current?.nameEn) ||
      (ar ? nameEn || current?.nameEn : nameAr || current?.nameAr) ||
      (id ? (ar ? "نوع زيارة غير متاح" : "Visit Type Unavailable") : "—")
    );
  };
  const requestedType = (row: ReceptionBookingRequest) =>
    typeName(row.visitType, row.visitTypeNameAr, row.visitTypeNameEn);
  // A booked request shows its booking's type, which reception may have
  // changed while booking or editing; the original request stays beside it.
  const bookedType = (row: ReceptionBookingRequest) =>
    row.bookingStatus === "booked" && row.appointmentVisitType
      ? typeName(
          row.appointmentVisitType,
          row.appointmentVisitTypeNameAr,
          row.appointmentVisitTypeNameEn,
        )
      : "";
  // A guardian request stays approved after its visit is cancelled or
  // missed; say so instead of showing a queue position that no longer holds.
  const bookingEnded = (row: ReceptionBookingRequest) =>
    row.bookingStatus === "booked" &&
    (row.appointmentStatus === "cancelled" ||
      row.appointmentStatus === "no_show");
  // A request that will not become a visit: never booked (expired or
  // cancelled by the guardian), or booked and then cancelled or missed.
  const requestClosed = (row: ReceptionBookingRequest) =>
    row.bookingStatus === "expired" ||
    row.bookingStatus === "cancelled" ||
    bookingEnded(row);
  return (
    <section
      className="reception-booking-requests"
      aria-label={ar ? "طلبات حجز الزيارات" : "Visit Booking Requests"}
    >
      <div className="reception-request-filters">
        <label className="field reception-request-search">
          <span>{ar ? "البحث عن مريض" : "Find a Patient"}</span>
          <span className="reception-request-search-input">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              aria-label={searchLabel}
              placeholder={searchLabel}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </span>
        </label>
        <label className="field">
          <span>{ar ? "حالة الحجز" : "Booking Status"}</span>
          <select
            aria-label={ar ? "حالة الحجز" : "Booking Status"}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="pending">
              {ar ? "بانتظار الحجز" : "Awaiting Booking"}
            </option>
            <option value="booked">{ar ? "تم الحجز" : "Booked"}</option>
            <option value="all">{ar ? "الكل" : "All"}</option>
          </select>
        </label>
        <label className="field reception-request-date-filter">
          <span>{ar ? "تاريخ الزيارة" : "Visit Date"}</span>
          <NumericDateInput
            aria-label={ar ? "تاريخ الزيارة" : "Visit Date"}
            value={day}
            onValue={(value) => setDay(value)}
          />
        </label>
      </div>

      <State
        resource={{
          error: requests.error,
          errorCode: requests.errorCode,
          loading: requests.loading,
          reload: requests.reload,
        }}
      >
        <div
          className="reception-followup-requests"
          data-booked-columns={showBookingColumns || undefined}
          data-all-statuses={status === "all" || undefined}
          data-guardian-columns={guardian || undefined}
          aria-busy={searchPending || undefined}
        >
          {!!requests.data?.length && (
            <div className="reception-request-list-header" aria-hidden="true">
              <span>{ar ? "المريض" : "Patient"}</span>
              <span>{ar ? "المصدر" : "Source"}</span>
              <span>{ar ? "نوع الزيارة" : "Visit Type"}</span>
              <span>{ar ? "التاريخ المطلوب" : "Requested Date"}</span>
              {showBookingColumns && (
                <>
                  <span>{ar ? "تاريخ الزيارة" : "Visit Date"}</span>
                  <span>{ar ? "الدور" : "Position"}</span>
                </>
              )}
              {guardian && (
                <>
                  <span>{notesLabel}</span>
                  <span>{testsLabel}</span>
                </>
              )}
              <span>{ar ? "الإجراءات" : "Actions"}</span>
            </div>
          )}
          {(requests.data || []).map((row) => (
            <article
              className="reception-followup-request"
              data-source={row.source}
              data-ended={
                requestClosed(row)
                  ? bookingEnded(row)
                    ? row.appointmentStatus
                    : row.bookingStatus
                  : undefined
              }
              key={`${row.source}:${row.id}`}
            >
              <div className="reception-request-patient">
                <h2>
                  <PatientName>{row.patientName}</PatientName>
                </h2>
              </div>
              <dl>
                <div className="reception-request-source-column">
                  <dt>{ar ? "المصدر" : "Source"}</dt>
                  <dd className="reception-request-source">
                    {row.source === "guardian_portal" ? (
                      <>
                        <UsersRound size={15} aria-hidden="true" />
                        {ar ? "بوابة ولي الأمر" : "Guardian Portal"}
                      </>
                    ) : (
                      <>{ar ? "متابعة الطبيب" : "Doctor Follow-Up"}</>
                    )}
                  </dd>
                </div>
                <div className="reception-request-visit-type">
                  <dt>{ar ? "نوع الزيارة" : "Visit Type"}</dt>
                  {bookedType(row) &&
                  row.appointmentVisitType !== row.visitType ? (
                    <dd className="reception-request-type-change">
                      <span>{bookedType(row)}</span>
                      <small>
                        {ar ? "المطلوب: " : "Requested: "}
                        {requestedType(row)}
                      </small>
                    </dd>
                  ) : (
                    <dd>{bookedType(row) || requestedType(row)}</dd>
                  )}
                </div>
                <div className="reception-request-date">
                  <dt>{ar ? "التاريخ المطلوب" : "Requested Date"}</dt>
                  <dd
                    className={
                      row.bookingStatus === "expired" ||
                      row.bookingStatus === "cancelled"
                        ? "reception-request-booking-ended"
                        : undefined
                    }
                  >
                    {row.requestedDate ? (
                      <time dateTime={row.requestedDate}>
                        {calendarDate(row.requestedDate)}
                      </time>
                    ) : (
                      <span>{ar ? "غير محدد" : "Not Specified"}</span>
                    )}
                    {row.bookingStatus === "expired" && (
                      <small
                        className="reception-request-expired"
                        data-tooltip={
                          ar
                            ? "أُغلقت زيارات اليوم المطلوب قبل حجز الطلب"
                            : "The requested day's visits closed before the request was booked"
                        }
                      >
                        <CalendarX2 size={13} aria-hidden="true" />
                        {receptionLabel("expired", lang)}
                      </small>
                    )}
                    {row.bookingStatus === "cancelled" && (
                      <small
                        className="reception-request-cancelled"
                        data-tooltip={
                          row.source === "guardian_portal" &&
                          row.guardianRequest.reason?.trim()
                            ? `${ar ? "سبب الإلغاء" : "Cancellation Reason"}: ${row.guardianRequest.reason.trim()}`
                            : undefined
                        }
                      >
                        <CalendarX2 size={13} aria-hidden="true" />
                        {receptionLabel("cancelled", lang)}
                      </small>
                    )}
                  </dd>
                </div>
                {showBookingColumns && (
                  <>
                    <div className="reception-request-visit-date">
                      <dt>{ar ? "تاريخ الزيارة" : "Visit Date"}</dt>
                      <dd
                        className={
                          bookingEnded(row)
                            ? "reception-request-booking-ended"
                            : undefined
                        }
                      >
                        {row.bookingDay || row.appointmentStartAt ? (
                          <time
                            dateTime={row.bookingDay || row.appointmentStartAt}
                          >
                            {calendarDate(
                              row.bookingDay || row.appointmentStartAt,
                            )}
                          </time>
                        ) : (
                          "—"
                        )}
                        {bookingEnded(row) && (
                          <small>
                            {row.appointmentStatus === "no_show" ? (
                              <UserX size={13} aria-hidden="true" />
                            ) : (
                              <CalendarX2 size={13} aria-hidden="true" />
                            )}
                            {receptionLabel(row.appointmentStatus, lang)}
                          </small>
                        )}
                      </dd>
                    </div>
                    <div className="reception-request-position">
                      <dt>{ar ? "الدور" : "Position"}</dt>
                      <dd>
                        {bookingEnded(row) ? "—" : (row.bookingOrder ?? "—")}
                      </dd>
                    </div>
                  </>
                )}
                {guardian && (
                  <>
                    <div className="reception-request-notes">
                      <dt>{notesLabel}</dt>
                      <dd>
                        <bdi>
                          {(row.source === "guardian_portal" &&
                            row.guardianRequest.notes?.trim()) ||
                            "—"}
                        </bdi>
                      </dd>
                    </div>
                    <div className="reception-request-tests">
                      <dt>{testsLabel}</dt>
                      <dd>
                        {row.source === "guardian_portal" &&
                        row.guardianRequest?.testResults?.length ? (
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            disabled={receptionAccessPending || searchPending}
                            onClick={() => setResultsRequestId(row.id)}
                          >
                            {ar ? "النتيجة" : "Result"}
                          </button>
                        ) : (
                          "—"
                        )}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
              {row.bookingStatus === "pending" &&
                c.bookingCreate &&
                (row.source === "doctor_followup" || c.review) && (
                  <div className="reception-request-disposition">
                    <button
                      type="button"
                      className="primary"
                      disabled={receptionAccessPending || searchPending}
                      onClick={() => {
                        setNotice("");
                        setSelected(row);
                      }}
                    >
                      {ar ? "استكمال الحجز" : "Complete Booking"}
                      <Arrow size={16} aria-hidden="true" />
                    </button>
                  </div>
                )}
              {row.bookingStatus === "booked" &&
                row.appointmentId &&
                (row.appointmentActionable ??
                  row.appointmentStatus === "scheduled") &&
                (canEdit || canCancel) && (
                  <div className="reception-request-disposition">
                    {canEdit && (
                      <ActionButton
                        action="edit"
                        type="button"
                        primary={false}
                        iconOnly
                        aria-label={editVisitLabel}
                        aria-description={editBlocked || undefined}
                        data-tooltip={editBlocked || editVisitLabel}
                        disabled={
                          !online ||
                          receptionAccessPending ||
                          searchPending ||
                          !!editBlocked
                        }
                        onClick={() =>
                          setBookingAction({
                            row,
                            action: "edit",
                          })
                        }
                      />
                    )}
                    {canCancel && (
                      <ActionButton
                        action="cancel"
                        type="button"
                        iconOnly
                        aria-label={cancelVisitLabel}
                        aria-description={cancelBlocked || undefined}
                        data-tooltip={cancelBlocked || cancelVisitLabel}
                        className="reception-icon-action-danger"
                        disabled={
                          !online ||
                          receptionAccessPending ||
                          searchPending ||
                          !!cancelBlocked
                        }
                        onClick={() =>
                          setBookingAction({
                            row,
                            action: "cancel",
                          })
                        }
                      />
                    )}
                  </div>
                )}
              {row.followupChanged && (
                <p className="reception-request-changed">
                  {ar
                    ? "عدّل الطبيب موعد المتابعة أو نوع الزيارة بعد الحجز؛ راجع الحجز المرتبط."
                    : "The doctor changed the follow-up date or visit type after booking; review the linked appointment."}
                </p>
              )}
            </article>
          ))}
          {requests.data?.length === 0 && (
            <div className="reception-requests-empty" data-empty-state="true">
              <p>
                {emptyDataText(
                  ar,
                  query || day
                    ? "receptionVisitRequestMatches"
                    : status === "pending"
                      ? "receptionAwaitingBookings"
                      : status === "booked"
                        ? "receptionBookedVisitRequests"
                        : "receptionVisitRequests",
                )}
              </p>
              <small>
                {guardian
                  ? ar
                    ? "ستظهر هنا طلبات الحجز المرسلة عبر بوابة ولي الأمر."
                    : "Booking requests sent through the guardian portal appear here."
                  : ar
                    ? "ستظهر هنا طلبات متابعة الطبيب المتاحة لحسابك."
                    : "Doctor follow-up requests available to your account appear here."}
              </small>
            </div>
          )}
        </div>
      </State>
      {resultsRequest?.source === "guardian_portal" &&
        !!resultsRequest.guardianRequest?.testResults?.length && (
          <Modal
            title={ar ? "نتائج فحوصات خارجية" : "External Test Results"}
            titleIcon={<FlaskConical size={18} aria-hidden="true" />}
            titleBadge={
              <small>
                {ar ? "كما أبلغ بها ولي الأمر" : "As reported by the guardian"}
              </small>
            }
            closeLabel={ar ? "إغلاق" : "Close"}
            onClose={() => setResultsRequestId(null)}
            className="booking-test-result-dialog"
          >
            <BookingTestResultsList
              results={resultsRequest.guardianRequest.testResults}
              lang={lang}
              portal="staff"
            />
          </Modal>
        )}
      {activeAction && (
        <State resource={linkedBooking}>
          {appointmentAvailable ? (
            activeAction.action === "edit" ? (
              <RegistrationDialog
                key={appointment.id}
                clinic={clinic}
                appointment={appointment}
                initialMode="booking"
                editBookingOnOpen
                onClose={closeAction}
                onSaved={saveAction}
              />
            ) : (
              <ReceptionAppointmentCancel
                key={appointment.id}
                appointment={appointment}
                onClose={closeAction}
                onSaved={saveAction}
              />
            )
          ) : linkedBooking.data ? (
            <div className="state" role="status">
              {ar
                ? "هذا الحجز غير متاح للتعديل أو الإلغاء."
                : "This booking is unavailable for editing or cancellation."}
              <ActionButton action="close" type="button" onClick={saveAction}>
                {ar ? "إغلاق" : "Close"}
              </ActionButton>
            </div>
          ) : null}
        </State>
      )}
      {!requests.error && (
        <ReceptionPagination
          page={requests.page}
          hasPrevious={requests.hasPrevious}
          hasMore={requests.hasMore}
          loading={searchPending || requests.loading || requests.loadingMore}
          onPrevious={requests.previousPage}
          onNext={requests.loadMore}
        />
      )}
      {selected && !receptionAccessPending && c.bookingCreate && (
        <RegistrationDialog
          clinic={clinic}
          patient={{
            id: selected.patientId,
            name: selected.patientName,
            patientNumber: selected.patientNumber,
          }}
          {...(selected.source === "guardian_portal"
            ? { bookingRequest: selected.guardianRequest }
            : { followupRequest: selected })}
          initialMode="booking"
          onClose={() => setSelected(null)}
          onSaved={() => {
            setSelected(null);
            setNotice(
              selected.source === "guardian_portal"
                ? ar
                  ? "تم تأكيد الحجز"
                  : "Booking confirmed"
                : ar
                  ? "تم حجز الزيارة وربطها بمتابعة الطبيب."
                  : "Visit booked and linked to the doctor's follow-up.",
            );
            requests.reload();
          }}
        />
      )}
    </section>
  );
}
