import { useEffect, useState } from "react";
import {
  PatientNationalIdBadge,
  patientNationalId,
} from "./patient-national-id-badge";
import type { Row } from "./api";
import { useApp, useResource, State } from "./ui";
import { PatientName } from "./patient-name";
import { ReceptionAppointmentCancel } from "./reception-appointment-cancel";
import { ReceptionPagination } from "./reception-pagination";
import { useReceptionListReorder } from "./reception-list-reorder";
import { displayLocale } from "./i18n";
import {
  UserCheck,
  Pencil,
  CalendarX2,
  Clock3,
  DoorOpen,
  Folder,
  UserRound,
  Stethoscope,
  Building2,
} from "lucide-react";
import {
  ReceptionActionMenu,
  ReceptionBadgeStrip,
  ReceptionFact,
  ReceptionPill,
  ReceptionVisitNotes,
  type ReceptionPresentation,
} from "./reception-record";
import { PreparationForm } from "./visit-preparation-form";
import {
  receptionCapabilities,
  receptionLabel,
  receptionAge,
  receptionPatientReference,
  receptionAppointmentDay,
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
export function AppointmentsPanel({
  clinic,
  day,
  onSelect,
  filters: externalFilters,
  onFiltersChange,
  columns = ["name", "status", "slot", "visitType"],
  density = "comfortable",
  onCountChange,
  filtersOpen = false,
  filterId,
  presentation = "compact",
}: {
  clinic: Row;
  day: string;
  onSelect: (appointment: Row) => void;
  filters?: ReceptionFilters;
  onFiltersChange?: (filters: ReceptionFilters) => void;
  columns?: string[];
  density?: string;
  onCountChange?: (count: string | null) => void;
  filtersOpen?: boolean;
  filterId?: string;
  presentation?: ReceptionPresentation;
}) {
  const { actor, lang, t, receptionAccessPending } = useApp();
  const c = receptionCapabilities(actor);
  const ar = lang === "ar";
  const [cancelling, setCancelling] = useState<Row | null>(null);
  const select = (row: Row) => {
    if (r.fetching || r.error || receptionAccessPending) return;
    onSelect(row);
  };
  const [localFilters, setLocalFilters] = useState<ReceptionFilters>({
    status: "scheduled",
    priority: "all",
    visitType: "all",
    sort: "queue",
  });
  const filters = externalFilters || localFilters;
  const change = (key: string, value: string) =>
    (onFiltersChange || setLocalFilters)({ ...filters, [key]: value });
  const query = new URLSearchParams({
    day,
    ...Object.fromEntries(
      Object.entries(filters)
        .filter(
          ([key, value]) =>
            value !== "" && !["payment", "preparation", "day"].includes(key),
        )
        .map(([key, value]) => [key, key === "source" ? value.trim() : value]),
    ),
  });
  const r = useResource<Row[]>(
    c.booking && !receptionAccessPending
      ? "/staff/appointments?" + query
      : null,
    "page",
  );
  const availableBookings = (r.data || []).filter(
    (row) =>
      row.status === "scheduled" &&
      !row.visitId &&
      !row.arrivedAt &&
      !row.receptionArrivedAt &&
      receptionAppointmentDay(row) === day,
  );
  const moveRows = (rows: Row[]) =>
    rows.map((row) => ({
      id: row.id,
      name: row.patientName || t("patient"),
      version: row.version,
    }));
  const orderSort = ["", "slot", "queue"].includes(filters.sort || "queue");
  const hasOrderedBookings = (r.data || []).some(hasBookingPosition);
  const orderedReorder = useReceptionListReorder({
    kind: "booking-order",
    day,
    scope: `${query.toString()}|page:${r.page}`,
    enabled: orderSort,
    fetching: r.fetching || r.loading || r.loadingMore,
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
    fetching: r.fetching || r.loading || r.loadingMore,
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
    onCountChange?.(
      r.data && !r.error ? `${r.data.length}${r.hasMore ? "+" : ""}` : null,
    );
  }, [r.data, r.error, r.hasMore, onCountChange]);
  useEffect(() => {
    setCancelling(null);
  }, [day]);
  const labels: Record<string, [string, string]> = {
    name: ["الطفل", "Child"],
    status: ["الحالة", "Status"],
    slot: ["دور الحجز / الموعد", "Booking position / time"],
    arrival: ["وقت الحجز", "Booking time"],
    visitType: ["نوع الزيارة", "Visit type"],
    source: ["المصدر", "Source"],
    queueOrder: ["دور الحجز", "Booking position"],
    bookingOrder: ["دور الحجز", "Booking position"],
    notes: ["الملاحظات", "Notes"],
  };
  const visible = columns.filter(
    (column) =>
      labels[column] &&
      !["bookingOrder", "queueOrder"].includes(column) &&
      (column !== "slot" ||
        (r.data || []).some((row) => !hasBookingPosition(row))) &&
      (column !== "status" ||
        (r.data || []).some((row) => !isPendingBooking(row))),
  );
  if (!visible.includes("name")) visible.unshift("name");
  const ledgerColumns =
    presentation === "ledger" && !visible.includes("notes")
      ? [...visible, "notes"]
      : visible;
  const time = (value: string) =>
    value && Number.isFinite(Date.parse(value))
      ? new Intl.DateTimeFormat(displayLocale(lang), {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Africa/Cairo",
        }).format(new Date(value))
      : "—";
  const bookingTimeBadge = (row: Row) => {
    const label = ar ? "وقت الحجز" : "Booking time";
    const recorded =
      typeof row.createdAt === "string" &&
      Number.isFinite(Date.parse(row.createdAt));
    const fullTime = recorded
      ? new Intl.DateTimeFormat(displayLocale(lang), {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "Africa/Cairo",
        }).format(new Date(row.createdAt))
      : ar
        ? "غير مسجل"
        : "Not recorded";
    return (
      <ReceptionFact
        className="reception-booking-time-badge"
        Icon={Clock3}
        title={`${label}: ${fullTime}`}
      >
        {label}
        {" · "}
        <bdi dir="ltr">
          {recorded ? (
            <time dateTime={row.createdAt}>{time(row.createdAt)}</time>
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
        title={ar ? "الملف" : "Patient number"}
      >
        <bdi dir="ltr">{receptionPatientReference(row)}</bdi>
      </ReceptionFact>
    );
  const heading = (row: Row) => (
    <div className="reception-child-heading">
      {reorderFor(row).grip(row.id)}
      <button
        className="reception-child"
        title={row.patientName || t("patient")}
        onClick={() => select(row)}
      >
        <PatientName>{row.patientName || t("patient")}</PatientName>
      </button>
    </div>
  );
  const identity = (row: Row) => (
    <small className="reception-row-identity">
      {row.dob && (
        <ReceptionFact Icon={UserRound}>
          {(row.dobEstimated ? "≈ " : "") + receptionAge(row.dob, day, lang)}
        </ReceptionFact>
      )}
    </small>
  );
  const nationalIdBadge = (row: Row) =>
    c.registryRead && patientNationalId(row) ? (
      <PatientNationalIdBadge patient={row} />
    ) : null;
  const rank = (row: Row) => (
    <span
      className="reception-rank"
      aria-label={ar ? "دور الحجز" : "Booking position"}
      data-booking-order={
        hasBookingPosition(row) ? row.bookingOrder : undefined
      }
    >
      <bdi dir="ltr">{hasBookingPosition(row) ? row.bookingOrder : "—"}</bdi>
    </span>
  );
  const value = (row: Row, column: string) =>
    column === "name" ? (
      <>
        <div className="reception-row-primary">{heading(row)}</div>
        <div className="reception-row-secondary">
          {fileBadge(row)}
          {identity(row)}
          {nationalIdBadge(row)}
        </div>
      </>
    ) : column === "notes" ? (
      <ReceptionVisitNotes notes={row.notes} lang={lang} />
    ) : column === "slot" ? (
      !hasBookingPosition(row) && (
        <ReceptionFact Icon={Clock3} title={ar ? "الموعد" : "Slot"}>
          {time(row.startAt)}
        </ReceptionFact>
      )
    ) : column === "arrival" ? (
      bookingTimeBadge(row)
    ) : column === "status" ? (
      !isPendingBooking(row) && (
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
        {(clinic.visitTypes || []).find(
          (type: Row) => type.id === row.visitType,
        )?.[ar ? "nameAr" : "nameEn"] || row.visitType}
      </ReceptionFact>
    ) : column === "source" ? (
      <ReceptionFact Icon={Building2}>
        {receptionLabel(row.source, lang)}
      </ReceptionFact>
    ) : (
      row[column] || "—"
    );
  const actions = (row: Row) => (
    <div className="reception-row-actions">
      {c.queueManage &&
        !row.visitId &&
        !row.arrivedAt &&
        !row.receptionArrivedAt &&
        row.status === "scheduled" && (
          <fieldset
            className="reception-appointment-attendance"
            disabled={r.fetching || !!r.error || receptionAccessPending}
          >
            <PreparationForm
              draftKey={`appointment-attendance:${row.id}`}
              stage="visit.arrive"
              section="arrival"
              version={row.version}
              path="/staff/visits"
              label={<UserCheck size={18} aria-hidden="true" />}
              submitLabel={ar ? "الحضور" : "Record attendance"}
              submitClassName="reception-icon-action reception-attendance-action"
              body={(v) => ({
                patientId: row.patientId,
                appointmentId: row.id,
                appointmentVersion: v.__version,
              })}
              onSaved={() => r.reload()}
            >
              {null}
            </PreparationForm>
          </fieldset>
        )}
      <button
        className="reception-icon-action"
        aria-label={ar ? "مراجعة / تعديل" : "Review booking"}
        title={ar ? "مراجعة / تعديل" : "Review booking"}
        disabled={r.fetching || !!r.error || receptionAccessPending}
        onClick={() => select(row)}
      >
        <Pencil size={18} aria-hidden="true" />
      </button>
      {!row.visitId && !["cancelled", "no_show"].includes(row.status) && (
        <ReceptionActionMenu label={ar ? "مزيد من الإجراءات" : "More actions"}>
          <button
            className="reception-menu-action reception-icon-action-danger"
            disabled={r.fetching || !!r.error || receptionAccessPending}
            onClick={() => setCancelling(row)}
          >
            <CalendarX2 size={18} aria-hidden="true" />
            <span>{ar ? "إلغاء الموعد" : "Cancel appointment"}</span>
          </button>
        </ReceptionActionMenu>
      )}
    </div>
  );
  return (
    <>
      {orderedReorder.feedback}
      {timedReorder.feedback}
      <div
        className="reception-booking-tools"
        id={filterId}
        hidden={!filtersOpen}
      >
        <div className="reception-filter-fields">
          <label>
            {ar ? "بحث المواعيد" : "Search appointments"}
            <input
              type="search"
              maxLength={200}
              value={filters.search || ""}
              onChange={(e) => change("search", e.target.value)}
            />
          </label>
          <label>
            {ar ? "مصدر الحجز" : "Booking source"}
            <select
              className="reception-booking-source"
              title={ar ? "مصدر الحجز" : "Booking source"}
              value={filters.source || "all"}
              onChange={(event) =>
                change(
                  "source",
                  event.target.value === "all" ? "" : event.target.value,
                )
              }
            >
              <option value="all">{ar ? "كل المصادر" : "All sources"}</option>
              <option value="phone">{ar ? "الهاتف" : "Phone"}</option>
              <option value="guardian">
                {ar ? "بوابة العائلة" : "Family portal"}
              </option>
              <option value="doctor-followup">
                {ar ? "إعادة الطبيب" : "Doctor follow-up"}
              </option>
              <option value="staff">{ar ? "الاستقبال" : "Reception"}</option>
              {filters.source &&
                !["phone", "guardian", "doctor-followup", "staff"].includes(
                  filters.source,
                ) && (
                  <option value={filters.source}>
                    {receptionLabel(filters.source, lang)}
                  </option>
                )}
            </select>
          </label>
          <label>
            {ar ? "حالة الموعد" : "Appointment status"}
            <select
              value={filters.status || "all"}
              onChange={(e) => change("status", e.target.value)}
            >
              {[
                "scheduled",
                "all",
                "expected",
                "waiting",
                "in_room",
                "post_consultation",
                "previous",
              ].map((v) => (
                <option key={v} value={v}>
                  {receptionLabel(v, lang)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {ar ? "أولوية الموعد" : "Appointment priority"}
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
            {ar ? "ترتيب قائمة الحجز" : "Booking list sort"}
            <select
              value={filters.sort || "queue"}
              onChange={(e) => change("sort", e.target.value)}
            >
              {[
                ["queue", "دور الحجز", "Booking position"],
                ["slot", "الموعد", "Slot time"],
                ["arrival", "الحضور", "Arrival time"],
                ["name", "الاسم", "Name"],
              ].map(([v, a, en]) => (
                <option key={v} value={v}>
                  {ar ? a : en}
                </option>
              ))}
            </select>
          </label>
          <label>
            {ar ? "نوع الموعد" : "Appointment visit type"}
            <select
              value={filters.visitType || "all"}
              onChange={(e) => change("visitType", e.target.value)}
            >
              <option value="all">{t("all")}</option>
              {(clinic.visitTypes || []).map((type: Row) => (
                <option key={type.id} value={type.id}>
                  {type[ar ? "nameAr" : "nameEn"] || type.id}
                </option>
              ))}
            </select>
          </label>
          <label>
            {ar ? "مصدر الموعد" : "Appointment source"}
            <input
              maxLength={100}
              value={filters.source || ""}
              onChange={(e) => change("source", e.target.value)}
              onBlur={(e) => change("source", e.target.value.trim())}
            />
          </label>
          <label>
            {ar ? "المواعيد من الوقت" : "Appointments from time"}
            <input
              type="time"
              lang="en"
              value={filters.fromTime || ""}
              onChange={(e) => change("fromTime", e.target.value)}
            />
          </label>
          <label>
            {ar ? "المواعيد إلى الوقت" : "Appointments to time"}
            <input
              type="time"
              lang="en"
              value={filters.toTime || ""}
              onChange={(e) => change("toTime", e.target.value)}
            />
          </label>
        </div>
      </div>
      <State
        resource={{
          loading: r.loading,
          error: r.error,
          reload: r.reload,
        }}
      >
        <div className="reception-table-scroll">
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
                            {visible.includes("status") && value(row, "status")}
                            {visible.includes("slot") && (
                              <span className="reception-record-slot">
                                {value(row, "slot")}
                              </span>
                            )}
                          </div>
                          <ReceptionBadgeStrip lang={lang}>
                            {fileBadge(row)}
                            {identity(row)}
                            {nationalIdBadge(row)}
                            {visible
                              .filter(
                                (column) =>
                                  !["name", "status", "slot"].includes(column),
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
                          <ReceptionVisitNotes notes={row.notes} lang={lang} />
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
                              : ["slot", "arrival"].includes(column)
                                ? "reception-time-cell"
                                : column === "status"
                                  ? "reception-state-cell"
                                  : "reception-fact-cell"
                          }
                        >
                          {column === "name" ? (
                            <div className="reception-ledger-patient">
                              {rank(row)}
                              <div>{value(row, column)}</div>
                            </div>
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
        </div>
        {!r.data?.length && (
          <p className="reception-empty">
            {ar
              ? "لا توجد زيارات محجوزة تطابق العرض"
              : "No appointments match this view"}
          </p>
        )}
      </State>
      {!r.error && (
        <ReceptionPagination
          page={r.page}
          hasPrevious={r.hasPrevious}
          hasMore={r.hasMore}
          loading={r.loading || r.loadingMore}
          onPrevious={r.previousPage}
          onNext={r.loadMore}
        />
      )}
      {cancelling && c.booking && !receptionAccessPending && (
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
