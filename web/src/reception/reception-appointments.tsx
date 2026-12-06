import { ActionButton } from "../shared/action-button";
import { ReceptionTableScroll } from "./reception-table-scroll";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { emptyDataText } from "../shared/i18n";
import { useRegistrationSources } from "../registration/registration-sources";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, type Row } from "../shared/api";
import { useApp, useResource, State } from "../shared/ui";
import { useResourceTransition } from "../shared/resource-transition";
import { useReceptionWorkday } from "./reception-day-clock";
import type { ReceptionDay } from "./reception-model";
import { PatientName } from "../patients/patient-name";
import { ReceptionAppointmentCancel } from "./reception-appointment-cancel";
import {
  registrationPolicyBlock,
  useRegistrationPolicy,
} from "../registration/registration-policy-access";
import { ReceptionBookingRestore } from "./reception-booking-restore";
import { ReceptionRefundDialog } from "./reception-refund-dialog";
import { ReceptionEventTimeBadge } from "./reception-event-time";
import { ReceptionPagination } from "./reception-pagination";
import { useReceptionListReorder } from "./reception-list-reorder";
import { displayLocale, westernDigits } from "../shared/i18n";
import { formatDateTime } from "../shared/date-time";
import { isPaidVisitChoice, visitPaymentLabel } from "../finance/visit-payment-choice";
import {
  UserCheck,
  RotateCcw,
  Clock3,
  DoorOpen,
  Folder,
  UserRound,
  Stethoscope,
  Building2,
  Phone,
  CreditCard,
  Undo2,
} from "lucide-react";
import {
  canRegisterIntoRoom,
  examinationContext,
  registerAndEnterLabel,
} from "./register-and-enter";
import {
  ReceptionActionMenu,
  ReceptionBadgeStrip,
  ReceptionFact,
  ReceptionPill,
  ReceptionVisitNotes,
  type ReceptionPresentation,
} from "./reception-record";
import { PreparationForm } from "../visits/visit-preparation-form";
import {
  HolidayNotice,
  requireHolidayAvailability,
  useHolidayAvailability,
} from "../scheduling/holiday-availability";
import {
  receptionCapabilities,
  receptionLabel,
  receptionAge,
  receptionPatientReference,
  receptionAppointmentDay,
  receptionVisitActionPermissions,
  receptionRefundPaid,
  type ReceptionFilters,
} from "./reception-model";

function hasBookingPosition(row: Row) {
  return (
    !!row.bookingDay &&
    Number.isInteger(row.bookingOrder) &&
    row.bookingOrder > 0
  );
}
function isPendingBooking(row: Row) {
  return !row.visitId && ["scheduled", "confirmed"].includes(row.status);
}
function showBookingStatus(row: Row) {
  return row.status !== "cancelled" && !isPendingBooking(row);
}
export type BookingCounts = { scheduled: number; cancelled: number };

/**
 * The booking list's reads. The desk owns them so they start with the waiting
 * list instead of after the saved desk arrangement has loaded.
 */
export function useBookingListResources(
  day: string,
  source: ReceptionFilters,
  enabled: boolean,
) {
  const filters: ReceptionFilters = {
    ...source,
    status: source.status === "cancelled" ? "cancelled" : "scheduled",
  };
  delete filters.fromTime;
  delete filters.toTime;
  const query = new URLSearchParams({
    day,
    limit: "50",
    ...Object.fromEntries(
      Object.entries(filters)
        .filter(
          ([key, value]) =>
            value !== "" && !["preparation", "day"].includes(key),
        )
        .map(([key, value]) => [key, key === "source" ? value.trim() : value]),
    ),
  });
  const list = useResource<Row[]>(
    enabled ? "/staff/appointments?" + query : null,
    "page",
  );
  const countsQuery = new URLSearchParams(query);
  countsQuery.delete("status");
  countsQuery.delete("sort");
  countsQuery.set("countsOnly", "true");
  const counts = useResource<BookingCounts>(
    enabled ? "/staff/appointments?" + countsQuery : null,
  );
  return {
    filters,
    query,
    list,
    counts: counts.error ? null : counts.data,
  };
}
export type BookingListResources = ReturnType<typeof useBookingListResources>;

export function AppointmentsPanel({
  clinic,
  day,
  attendanceClock,
  attendanceAvailable,
  refreshWorkday,
  onSelect,
  bookings,
  onFiltersChange,
  columns = ["name", "status", "slot", "visitType"],
  density = "comfortable",
  paymentFilter = false,
  filtersOpen = false,
  filterId,
  presentation = "compact",
  tableNavigationTarget,
}: {
  clinic: Row;
  day: string;
  attendanceClock: Pick<ReceptionDay, "day" | "serverNow" | "nextDayAt"> | null;
  attendanceAvailable: boolean;
  refreshWorkday: () => void;
  onSelect: (appointment: Row) => void;
  bookings: BookingListResources;
  onFiltersChange: (filters: ReceptionFilters) => void;
  columns?: string[];
  density?: string;
  paymentFilter?: boolean;
  filtersOpen?: boolean;
  filterId?: string;
  presentation?: ReceptionPresentation;
  tableNavigationTarget?: HTMLElement | null;
}) {
  const { actor, lang, t, receptionAccessPending, notify, navigate } = useApp();
  // The combined workflow can admit a booked patient straight into the room.
  const enterRoomDirectly = canRegisterIntoRoom(actor);
  const resourceTransition = useResourceTransition();
  const sourceSettings = useRegistrationSources();
  const c = receptionCapabilities(actor);
  const canRestore =
    actor?.portal === "staff" &&
    actor.permissions.some((p) => p === "*" || p === "appointments.manage");
  const ar = lang === "ar";
  const attendanceDay = useReceptionWorkday(attendanceClock);
  const holidayAttendance = useHolidayAvailability(
    "attendance",
    attendanceDay || "",
    c.visitCreate,
  );
  const holidayCurrentDay =
    holidayAttendance.data?.dayBasis === "workday" &&
    holidayAttendance.data?.workdayConfigured
      ? holidayAttendance.data.operatingDay
      : holidayAttendance.data?.today;
  const attendanceHolidayBlocked =
    holidayAttendance.data?.days?.find(
      (entry) => entry.date === holidayCurrentDay,
    )?.allowed === false;
  const attendanceDayMessage = ar
    ? "يمكن تسجيل الحضور لحجوزات يوم عمل العيادة الحالي فقط."
    : "Attendance can only be recorded for the current clinic workday.";
  const attendedBookingMessage = ar
    ? "تم تسجيل حضور المريض لهذا الحجز. راجع الزيارة المرتبطة من قائمة الانتظار."
    : "Attendance has already been recorded for this booking. Review the linked visit in the waiting list.";
  const [cancelling, setCancelling] = useState<Row | null>(null);
  const cancelBlocked = registrationPolicyBlock(
    useRegistrationPolicy(),
    "cancel",
    ar,
  );
  const [refunding, setRefunding] = useState<Row | null>(null);
  const canRefund = receptionVisitActionPermissions(actor).refund;
  const select = (row: Row) => {
    if (fetching || r.error || receptionAccessPending) return;
    if (row.visitId || row.arrivedAt || row.receptionArrivedAt) {
      notify(attendedBookingMessage);
      return;
    }
    onSelect(row);
  };
  const handleAttendanceError = (error: unknown) => {
    if (!(error instanceof ApiError) || error.httpStatus !== 409) return false;
    if (error.code === "attendance_day_mismatch") {
      notify(error.message);
      refreshWorkday();
      r.reload();
      return true;
    }
    if (error.code === "attendance_exists") {
      notify(attendedBookingMessage);
      return true;
    }
    if (error.code === "patient_already_arrived") {
      notify(
        ar
          ? "للمريض زيارة مسجّلة بالفعل. راجع الزيارة الحالية في قائمة الانتظار قبل تسجيل حضور جديد."
          : "This patient already has an active visit. Review it in the waiting list before recording another attendance.",
      );
      return true;
    }
    return false;
  };
  const { filters, query, list: r } = bookings;
  const change = (key: string, value: string) =>
    onFiltersChange({ ...filters, [key]: value });
  const fetching = resourceTransition.pending || r.fetching;
  const availableBookings = (r.data || []).filter(
    (row) =>
      row.status === "scheduled" &&
      !row.visitId &&
      !row.arrivedAt &&
      !row.receptionArrivedAt &&
      receptionAppointmentDay(row) === day,
  );
  // Active types come from the clinic snapshot; types on loaded bookings
  // (disabled or added since the app loaded) use the server-resolved names.
  const visitTypeOptions = new Map<string, Row>();
  for (const type of clinic.visitTypes || [])
    visitTypeOptions.set(type.id, type);
  for (const row of r.data || [])
    if (row.visitType && !visitTypeOptions.has(row.visitType))
      visitTypeOptions.set(row.visitType, {
        nameAr: row.visitTypeNameAr,
        nameEn: row.visitTypeNameEn,
      });
  if (
    filters.visitType &&
    filters.visitType !== "all" &&
    !visitTypeOptions.has(filters.visitType)
  )
    visitTypeOptions.set(filters.visitType, {});
  const moveRows = (rows: Row[]) =>
    rows.map((row) => ({
      id: row.id,
      name: row.patientName || t("patient"),
      version: row.version,
    }));
  const orderSort =
    filters.status !== "cancelled" &&
    ["", "slot", "queue"].includes(filters.sort || "queue");
  const hasOrderedBookings = (r.data || []).some(hasBookingPosition);
  const orderedReorder = useReceptionListReorder({
    kind: "booking-order",
    day,
    scope: `${query.toString()}|page:${r.page}`,
    enabled: orderSort,
    fetching: fetching || r.loading || r.loadingMore,
    error: r.error,
    snapshot: r.data,
    onReload: r.reload,
    rows: moveRows(availableBookings.filter(hasBookingPosition)),
  });
  // Keep both command lifecycles mounted so a pending time swap remains
  // recoverable when an ordered booking appears in the same day's list.
  const timedReorder = useReceptionListReorder({
    kind: "appointments",
    day,
    scope: `${query.toString()}|page:${r.page}`,
    enabled: orderSort && !hasOrderedBookings,
    fetching: fetching || r.loading || r.loadingMore,
    error: r.error,
    snapshot: r.data,
    onReload: r.reload,
    rows: hasOrderedBookings
      ? []
      : moveRows(
          availableBookings.filter(
            (row) => !!row.startAt && !hasBookingPosition(row),
          ),
        ),
  });
  const reorderFor = (row: Row) =>
    hasBookingPosition(row) ? orderedReorder : timedReorder;
  useEffect(() => {
    setCancelling(null);
  }, [day, filters.status]);
  const labels: Record<string, [string, string]> = {
    name: ["المريض", "Patient"],
    status: ["الحالة", "Status"],
    slot: ["دور الحجز / الموعد", "Booking Position / Time"],
    arrival: ["وقت الحجز", "Booking Time"],
    visitType: ["نوع الزيارة", "Visit Type"],
    source: ["المصدر", "Source"],
    queueOrder: ["دور الحجز", "Booking Position"],
    bookingOrder: ["دور الحجز", "Booking Position"],
    identity: ["رقم الملف", "File Number"],
    age: ["العمر", "Age"],
    gender: ["النوع", "Gender"],
    phone: ["رقم الهاتف", "Phone Number"],
    payment: ["طريقة الدفع", "Payment Method"],
    cancellation: ["وقت إلغاء الزيارة", "Visit Cancellation Time"],
  };
  // The cancelled filter gives the cancellation time its own column instead
  // of stacking it under the booking time.
  const showCancellationColumn = filters.status === "cancelled";
  const visible = columns.filter(
    (column) =>
      labels[column] &&
      !["bookingOrder", "queueOrder"].includes(column) &&
      (column !== "slot" ||
        (r.data || []).some((row) => !hasBookingPosition(row))) &&
      (column !== "status" || (r.data || []).some(showBookingStatus)),
  );
  if (!visible.includes("name")) visible.unshift("name");
  if (
    !visible.includes("arrival") &&
    (r.data || []).some(
      (row) => (row.operatingStatus || row.status) === "cancelled",
    )
  )
    visible.push("arrival");
  if (showCancellationColumn && !visible.includes("cancellation")) {
    const arrival = visible.indexOf("arrival");
    visible.splice(
      arrival < 0 ? visible.length : arrival + 1,
      0,
      "cancellation",
    );
  }
  const ledgerColumns =
    presentation === "ledger"
      ? [
          "name",
          "identity",
          "age",
          "gender",
          "phone",
          "payment",
          ...visible.filter(
            (column) =>
              ![
                "name",
                "status",
                "identity",
                "age",
                "gender",
                "phone",
                "payment",
              ].includes(column),
          ),
        ]
      : visible;
  const time = (value: string) =>
    value && Number.isFinite(Date.parse(value))
      ? new Intl.DateTimeFormat(displayLocale(lang), {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Africa/Cairo",
        }).format(new Date(value))
      : "—";
  const shortDate = (value: string) => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "Africa/Cairo",
    }).formatToParts(new Date(value));
    const part = (type: string) =>
      parts.find((item) => item.type === type)?.value || "";
    return `${part("year")}/${part("month")}/${part("day")}`;
  };
  const bookingTimeBadge = (row: Row) => {
    const label = ar ? "وقت الحجز" : "Booking Time";
    const recorded =
      typeof row.createdAt === "string" &&
      Number.isFinite(Date.parse(row.createdAt));
    const fullTime = recorded
      ? formatDateTime(new Date(row.createdAt), displayLocale(lang))
      : ar
        ? "غير مسجل"
        : "Not Recorded";
    return (
      <ReceptionFact
        className="reception-booking-time-badge"
        Icon={Clock3}
        title={`${label}: ${fullTime}`}
      >
        <bdi>
          {recorded ? (
            <time dateTime={row.createdAt}>
              {shortDate(row.createdAt)} · {time(row.createdAt)}
            </time>
          ) : (
            "—"
          )}
        </bdi>
      </ReceptionFact>
    );
  };
  const fileBadge = (row: Row) =>
    (row.canonicalPatientId || row.patientId) && (
      <ReceptionFact
        className="reception-patient-reference"
        Icon={Folder}
        title={ar ? "الملف" : "File Number"}
      >
        <bdi dir="ltr">{receptionPatientReference(row)}</bdi>
      </ReceptionFact>
    );
  const heading = (row: Row) => (
    <div className="reception-child-heading">
      {reorderFor(row).grip(row.id)}
      <span
        className="reception-child"
        data-tooltip={row.patientName || t("patient")}
        aria-description={row.patientName || t("patient")}
      >
        <PatientName>{row.patientName || t("patient")}</PatientName>
      </span>
    </div>
  );
  const identity = (row: Row) => (
    <small className="reception-row-identity">
      {row.dob && (
        <ReceptionFact Icon={UserRound}>
          {receptionAge(row.dob, day, lang)}
        </ReceptionFact>
      )}
    </small>
  );
  const genderBadge = (row: Row) => (
    <ReceptionFact
      className="reception-patient-gender"
      Icon={UserRound}
      title={t("gender")}
    >
      {row.gender === "male" || row.gender === "female"
        ? t(row.gender)
        : ar
          ? "غير محدد"
          : "Unspecified"}
    </ReceptionFact>
  );
  const phoneBadge = (row: Row) => (
    <ReceptionFact
      className="reception-patient-phone"
      Icon={Phone}
      title={t("phone")}
    >
      {row.phone?.trim() ? (
        <bdi dir="ltr">{westernDigits(row.phone).trim()}</bdi>
      ) : ar ? (
        "غير مسجل"
      ) : (
        "Not Recorded"
      )}
    </ReceptionFact>
  );
  const paymentBadge = (row: Row) => (
    <ReceptionPill
      className="reception-payment-method"
      Icon={CreditCard}
      tone={isPaidVisitChoice(row) ? "teal" : "danger"}
      label={visitPaymentLabel(row, lang)}
    >
      {visitPaymentLabel(row, lang)}
    </ReceptionPill>
  );
  const rank = (row: Row) => (
    <span
      className="reception-rank"
      aria-label={ar ? "دور الحجز" : "Booking Position"}
      data-booking-order={
        hasBookingPosition(row) ? row.bookingOrder : undefined
      }
    >
      <bdi dir="ltr">{hasBookingPosition(row) ? row.bookingOrder : "—"}</bdi>
    </span>
  );
  const value = (row: Row, column: string): ReactNode =>
    column === "name" ? (
      <div className="reception-row-primary">
        {heading(row)}
        {visible.includes("status") && value(row, "status")}
      </div>
    ) : column === "identity" ? (
      fileBadge(row)
    ) : column === "age" ? (
      identity(row)
    ) : column === "gender" ? (
      genderBadge(row)
    ) : column === "phone" ? (
      phoneBadge(row)
    ) : column === "payment" ? (
      paymentBadge(row)
    ) : column === "slot" ? (
      !hasBookingPosition(row) && (
        <ReceptionFact Icon={Clock3} title={ar ? "الموعد" : "Slot"}>
          {time(row.startAt)}
        </ReceptionFact>
      )
    ) : column === "arrival" ? (
      <span className="reception-time-badges">
        {bookingTimeBadge(row)}
        {!showCancellationColumn &&
          (row.operatingStatus || row.status) === "cancelled" && (
            <ReceptionEventTimeBadge row={row} lang={lang} />
          )}
      </span>
    ) : column === "cancellation" ? (
      (row.operatingStatus || row.status) === "cancelled" ? (
        <ReceptionEventTimeBadge
          row={row}
          lang={lang}
          eventType="cancellation"
        />
      ) : (
        "—"
      )
    ) : column === "status" ? (
      showBookingStatus(row) && (
        <ReceptionPill
          className={`reception-status ${row.operatingStatus || row.status}`}
          Icon={row.operatingStatus === "in_room" ? DoorOpen : Clock3}
          tone={
            ["cancelled", "no_show"].includes(row.status)
              ? "warning"
              : row.operatingStatus === "in_room"
                ? "blue"
                : "teal"
          }
        >
          {receptionLabel(row.operatingStatus || row.status, lang)}
        </ReceptionPill>
      )
    ) : column === "visitType" ? (
      <ReceptionFact Icon={Stethoscope}>
        {row[ar ? "visitTypeNameAr" : "visitTypeNameEn"] ||
          (clinic.visitTypes || []).find(
            (type: Row) => type.id === row.visitType,
          )?.[ar ? "nameAr" : "nameEn"] ||
          row[ar ? "visitTypeNameEn" : "visitTypeNameAr"] ||
          row.visitType}
      </ReceptionFact>
    ) : column === "source" ? (
      <ReceptionFact Icon={Building2}>
        {sourceSettings.label(row.source)}
      </ReceptionFact>
    ) : (
      row[column] || "—"
    );
  const actions = (row: Row) => (
    <div className="reception-row-actions">
      {row.status === "cancelled" && canRestore && (
        <ReceptionBookingRestore
          row={row}
          disabled={fetching || !!r.error || receptionAccessPending}
          onSaved={() => r.reload()}
        />
      )}
      {c.visitCreate &&
        !row.visitId &&
        !row.arrivedAt &&
        !row.receptionArrivedAt &&
        row.status === "scheduled" && (
          <fieldset
            className="reception-appointment-attendance"
            disabled={fetching || !!r.error || receptionAccessPending}
          >
            <PreparationForm
              draftKey={`appointment-attendance:${row.id}`}
              stage="visit.arrive"
              section="arrival"
              version={row.version}
              path="/staff/visits"
              label={<UserCheck size={18} aria-hidden="true" />}
              submitLabel={ar ? "الحضور" : "Record Attendance"}
              submitClassName="reception-icon-action reception-attendance-action"
              newAttemptDisabled={
                attendanceHolidayBlocked ||
                !attendanceAvailable ||
                !attendanceDay ||
                receptionAppointmentDay(row) !== attendanceDay
              }
              newAttemptDisabledReason={
                attendanceHolidayBlocked
                  ? ar
                    ? "تسجيل الحضور غير مسموح خلال أجازة العيادة الحالية."
                    : "Attendance is unavailable during the current clinic holiday."
                  : attendanceDayMessage
              }
              beforeSubmit={() =>
                requireHolidayAvailability("attendance", "", lang)
              }
              retryAction={{
                label: <RotateCcw size={18} aria-hidden="true" />,
                className: "reception-icon-action reception-attendance-action",
              }}
              confirmation={{
                title: ar ? "تأكيد تسجيل الحضور" : "Confirm Attendance",
                subtitle: ar
                  ? "إضافة المريض إلى قائمة الانتظار"
                  : "Add the patient to the waiting list",
                message: ar
                  ? "هل تريد تسجيل حضور المريض وإضافته إلى قائمة الانتظار؟"
                  : "Record this patient's attendance and add them to the waiting list?",
                confirmLabel: ar ? "تسجيل الحضور" : "Confirm Attendance",
                disabled: fetching || !!r.error || receptionAccessPending,
              }}
              body={(v) => ({
                patientId: row.patientId,
                appointmentId: row.id,
                appointmentVersion: v.__version,
              })}
              onSaved={() => r.reload()}
              onError={handleAttendanceError}
            >
              {null}
            </PreparationForm>
            {enterRoomDirectly && (
              <PreparationForm
                draftKey={`appointment-attendance-room:${row.id}`}
                stage="visit.arrive"
                section="arrival"
                version={row.version}
                path="/staff/visits"
                label={<DoorOpen size={18} aria-hidden="true" />}
                submitLabel={registerAndEnterLabel(ar)}
                submitClassName="reception-icon-action reception-attendance-action"
                newAttemptDisabled={
                  attendanceHolidayBlocked ||
                  !attendanceAvailable ||
                  !attendanceDay ||
                  receptionAppointmentDay(row) !== attendanceDay
                }
                newAttemptDisabledReason={
                  attendanceHolidayBlocked
                    ? ar
                      ? "تسجيل الحضور غير مسموح خلال أجازة العيادة الحالية."
                      : "Attendance is unavailable during the current clinic holiday."
                    : attendanceDayMessage
                }
                beforeSubmit={() =>
                  requireHolidayAvailability("attendance", "", lang)
                }
                retryAction={{
                  label: <RotateCcw size={18} aria-hidden="true" />,
                  className:
                    "reception-icon-action reception-attendance-action",
                }}
                confirmation={{
                  title: ar
                    ? "تأكيد الحضور ودخول الغرفة"
                    : "Confirm Attendance and Room Entry",
                  subtitle: ar
                    ? "إدخال المريض غرفة الكشف مباشرة"
                    : "Admit the patient straight into the exam room",
                  message: ar
                    ? "هل تريد تسجيل حضور المريض وإدخاله غرفة الكشف الآن؟"
                    : "Record this patient's attendance and admit them to the exam room now?",
                  confirmLabel: registerAndEnterLabel(ar),
                  disabled: fetching || !!r.error || receptionAccessPending,
                }}
                body={(v) => ({
                  patientId: row.patientId,
                  appointmentId: row.id,
                  appointmentVersion: v.__version,
                  enterRoom: true,
                })}
                onSaved={(visit) => {
                  r.reload();
                  navigate?.(
                    "clinical",
                    examinationContext(
                      { ...visit, patientId: row.patientId },
                      row.patientName,
                    ),
                  );
                }}
                onError={handleAttendanceError}
              >
                {null}
              </PreparationForm>
            )}
          </fieldset>
        )}
      <ReceptionActionMenu label={ar ? "مزيد من الإجراءات" : "More Actions"}>
        <ActionButton
          action="edit"
          type="button"
          className="reception-menu-action"
          disabled={
            fetching || !!r.error || receptionAccessPending || !canRestore
          }
          onClick={() => select(row)}
        >
          <span>{ar ? "تعديل الزيارة" : "Edit Visit"}</span>
        </ActionButton>
        {canRefund &&
          ["scheduled", "confirmed", "cancelled"].includes(row.status) && (
            <button
              type="button"
              className="reception-menu-action"
              disabled={
                fetching ||
                !!r.error ||
                receptionAccessPending ||
                !receptionRefundPaid(row)
              }
              onClick={() => setRefunding({ ...row, appointmentId: row.id })}
            >
              <Undo2 size={18} aria-hidden="true" />
              <span>{ar ? "استرداد" : "Refund"}</span>
            </button>
          )}
        {c.bookingDelete && !row.visitId && row.status !== "no_show" && (
          <ActionButton
            action="cancel"
            type="button"
            className="reception-menu-action reception-icon-action-danger"
            data-tooltip={cancelBlocked || undefined}
            aria-description={cancelBlocked || undefined}
            disabled={
              fetching ||
              !!r.error ||
              receptionAccessPending ||
              row.status === "cancelled" ||
              !!cancelBlocked
            }
            onClick={() => setCancelling(row)}
          >
            <span>{ar ? "إلغاء الزيارة" : "Cancel Visit"}</span>
          </ActionButton>
        )}
      </ReceptionActionMenu>
    </div>
  );
  return (
    <>
      {c.visitCreate && <HolidayNotice action="attendance" />}
      {orderedReorder.feedback}
      {timedReorder.feedback}
      <div
        className="reception-booking-tools"
        id={filterId}
        hidden={!filtersOpen}
      >
        <div className="reception-filter-fields">
          <label>
            {ar ? "بحث" : "Search"}
            <input
              placeholder={fieldPlaceholder(ar ? "بحث" : "Search", "search")}
              type="search"
              maxLength={200}
              value={filters.search || ""}
              onChange={(e) => change("search", e.target.value)}
            />
          </label>
          <label>
            {ar ? "مصدر الحجز" : "Booking Source"}
            <select
              className="reception-booking-source"
              data-tooltip={ar ? "مصدر الحجز" : "Booking Source"}
              aria-description={ar ? "مصدر الحجز" : "Booking Source"}
              aria-label={ar ? "مصدر الحجز" : "Booking Source"}
              value={filters.source || "all"}
              onChange={(event) =>
                change(
                  "source",
                  event.target.value === "all" ? "" : event.target.value,
                )
              }
            >
              <option value="all">{ar ? "الكل" : "All Sources"}</option>
              {Array.from(
                new Set(
                  [
                    ...sourceSettings.value.sources.map((source) => source.id),
                    ...(r.data || []).map((row) => row.source),
                    filters.source,
                  ].filter(
                    (source): source is string =>
                      typeof source === "string" && !!source,
                  ),
                ),
              ).map((source) => (
                <option key={source} value={source}>
                  {sourceSettings.label(source)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {ar ? "أولوية الزيارة" : "Visit Priority"}
            <select
              value={filters.priority || "all"}
              onChange={(e) => change("priority", e.target.value)}
            >
              {["all", "normal", "urgent"].map((v) => (
                <option key={v} value={v}>
                  {receptionLabel(v, lang)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {ar ? "نوع الزيارة" : "Visit Type"}
            <select
              value={filters.visitType || "all"}
              onChange={(e) => change("visitType", e.target.value)}
            >
              <option value="all">{t("all")}</option>
              {[...visitTypeOptions].map(([id, type]) => (
                <option key={id} value={id}>
                  {type[ar ? "nameAr" : "nameEn"] ||
                    type[ar ? "nameEn" : "nameAr"] ||
                    id}
                </option>
              ))}
            </select>
          </label>
          {paymentFilter && (
            <label>
              {ar ? "حالة الدفع" : "Payment Status"}
              <select
                value={filters.payment || "all"}
                onChange={(e) => change("payment", e.target.value)}
              >
                <option value="all">{t("all")}</option>
                <option value="paid">{ar ? "تم الدفع" : "Paid"}</option>
                <option value="unpaid">{ar ? "غير مدفوع" : "Unpaid"}</option>
              </select>
            </label>
          )}
          <label>
            {ar ? "ترتيب حسب" : "Sort by"}
            <select
              value={filters.sort === "name" ? "name" : "queue"}
              onChange={(e) => change("sort", e.target.value)}
            >
              <option value="queue">
                {ar ? "دور الحجز" : "Booking Position"}
              </option>
              <option value="name">{ar ? "اسم المريض" : "Patient Name"}</option>
            </select>
          </label>
        </div>
      </div>
      <State
        resource={{
          loading: r.loading,
          error: r.error,
          errorCode: r.errorCode,
          reload: r.reload,
        }}
      >
        {r.data?.length ? (
          <ReceptionTableScroll
            lang={lang}
            label={ar ? "أعمدة قائمة الحجز" : "Booking List Columns"}
            navigationTarget={tableNavigationTarget}
          >
            <table
              className={`reception-queue-table reception-appointments-table reception-list-table ${density}`}
              data-presentation={presentation}
            >
              <thead>
                <tr>
                  {ledgerColumns.map((column) => (
                    <th key={column} data-column={column}>
                      {labels[column][ar ? 0 : 1]}
                    </th>
                  ))}
                  <th data-column="actions">{ar ? "الإجراءات" : "Actions"}</th>
                </tr>
              </thead>
              <tbody>
                {(r.data || []).map((row) => (
                  <tr
                    key={row.id}
                    {...reorderFor(row).rowProps(row.id)}
                    data-priority={row.priority}
                  >
                    {presentation === "compact" ? (
                      <td
                        className="reception-record-cell"
                        colSpan={visible.length + 1}
                      >
                        <div className="reception-record reception-record--booking">
                          {rank(row)}
                          <div className="reception-record-content">
                            <div className="reception-row-primary">
                              {heading(row)}
                              {visible.includes("status") &&
                                value(row, "status")}
                              {visible.includes("slot") && (
                                <span className="reception-record-slot">
                                  {value(row, "slot")}
                                </span>
                              )}
                            </div>
                            <ReceptionBadgeStrip lang={lang}>
                              {fileBadge(row)}
                              {identity(row)}
                              {genderBadge(row)}
                              {phoneBadge(row)}
                              {paymentBadge(row)}
                              {visible
                                .filter(
                                  (column) =>
                                    ![
                                      "name",
                                      "status",
                                      "slot",
                                      "identity",
                                      "age",
                                      "gender",
                                      "phone",
                                      "payment",
                                    ].includes(column),
                                )
                                .map((column) => (
                                  <span
                                    className={`reception-record-${column}`}
                                    key={column}
                                  >
                                    {value(row, column)}
                                  </span>
                                ))}
                            </ReceptionBadgeStrip>
                            <ReceptionVisitNotes
                              priority={row.priority}
                              notes={row.notes}
                              lang={lang}
                              cancellationReason={
                                row.status === "cancelled"
                                  ? row.cancelledReason
                                  : undefined
                              }
                            />
                          </div>
                          {actions(row)}
                        </div>
                      </td>
                    ) : (
                      <>
                        {ledgerColumns.map((column) => (
                          <td
                            key={column}
                            data-column={column}
                            data-label={labels[column][ar ? 0 : 1]}
                            className={
                              column === "name"
                                ? "reception-patient-cell"
                                : ["slot", "arrival", "cancellation"].includes(
                                      column,
                                    )
                                  ? "reception-time-cell"
                                  : column === "status"
                                    ? "reception-state-cell"
                                    : "reception-fact-cell"
                            }
                          >
                            {column === "name" ? (
                              <>
                                <div className="reception-ledger-patient">
                                  {rank(row)}
                                  <div>{value(row, column)}</div>
                                </div>
                                <ReceptionVisitNotes
                                  priority={row.priority}
                                  notes={row.notes}
                                  lang={lang}
                                  cancellationReason={
                                    row.status === "cancelled"
                                      ? row.cancelledReason
                                      : undefined
                                  }
                                />
                              </>
                            ) : (
                              value(row, column)
                            )}
                          </td>
                        ))}
                        <td
                          data-column="actions"
                          className="reception-actions-cell"
                          data-label={ar ? "الإجراءات" : "Actions"}
                        >
                          {actions(row)}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </ReceptionTableScroll>
        ) : (
          <div data-empty-state="true" className="reception-empty">
            {emptyDataText(
              ar,
              Object.entries(filters).some(
                ([key, value]) =>
                  !["status", "sort", "day", "preparation"].includes(key) &&
                  !!value.trim() &&
                  value !== "all",
              )
                ? "receptionBookingMatches"
                : filters.status === "cancelled"
                  ? "receptionCancelledBookings"
                  : "receptionScheduledBookings",
            )}
          </div>
        )}
      </State>
      {!r.error && (
        <ReceptionPagination
          page={r.page}
          hasPrevious={r.hasPrevious}
          hasMore={r.hasMore}
          loading={resourceTransition.pending || r.loading || r.loadingMore}
          onPrevious={r.previousPage}
          onNext={r.loadMore}
        />
      )}
      {refunding && canRefund && (
        <ReceptionRefundDialog
          row={refunding}
          clinic={clinic}
          onClose={() => setRefunding(null)}
          onSaved={() => r.reload()}
        />
      )}
      {cancelling && c.bookingDelete && !receptionAccessPending && (
        <ReceptionAppointmentCancel
          appointment={cancelling}
          onClose={() => setCancelling(null)}
          onSaved={() => {
            setCancelling(null);
            r.reload();
          }}
        />
      )}
    </>
  );
}
