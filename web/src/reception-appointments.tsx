import { useEffect, useState } from "react";
import type { Row } from "./api";
import { useApp, useResource, State } from "./ui";
import { ReceptionAppointmentCancel } from "./reception-appointment-cancel";
import { ReceptionPagination } from "./reception-pagination";
import { useReceptionListReorder } from "./reception-list-reorder";
import { nextReceptionDay } from "./reception-day-clock";
import Modal from "./modal";
import {
  receptionCapabilities,
  receptionLabel,
  receptionPatientReference,
  requestBookingDay,
  type ReceptionFilters,
} from "./reception-model";
export function AppointmentsPanel({
  clinic,
  today,
  onSelect,
  filters: externalFilters,
  onFiltersChange,
  columns = ["name", "status", "slot", "visitType"],
  density = "comfortable",
  onCountChange,
  filtersOpen = false,
  filterId,
}: {
  clinic: Row;
  today: string;
  onSelect: (appointment: Row) => void;
  filters?: ReceptionFilters;
  onFiltersChange?: (filters: ReceptionFilters) => void;
  columns?: string[];
  density?: string;
  onCountChange?: (count: string | null) => void;
  filtersOpen?: boolean;
  filterId?: string;
}) {
  const { actor, lang, t, receptionAccessPending } = useApp();
  const c = receptionCapabilities(actor);
  const ar = lang === "ar";
  const [cancelling, setCancelling] = useState<Row | null>(null);
  const [viewing, setViewing] = useState<Row | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const day = selectedDay || nextReceptionDay(today);
  const historical = day < today;
  const readOnly = (row: Row) =>
    historical || !!(row.startAt && requestBookingDay(row.startAt) < today);
  const select = (row: Row) => {
    if (r.fetching || r.error || receptionAccessPending) return;
    if (readOnly(row)) setViewing(row);
    else onSelect(row);
  };
  const [localFilters, setLocalFilters] = useState<ReceptionFilters>({
    status: "all",
    priority: "all",
    visitType: "all",
    sort: "slot",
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
  const reorder = useReceptionListReorder({
    kind: "appointments",
    day,
    scope: `${query.toString()}|page:${r.page}`,
    enabled: !historical && ["", "slot"].includes(filters.sort || "slot"),
    fetching: r.fetching || r.loading || r.loadingMore,
    error: r.error,
    snapshot: r.data,
    onReload: r.reload,
    rows: (r.data || [])
      .filter(
        (row) =>
          row.status === "scheduled" &&
          !row.visitId &&
          !row.arrivedAt &&
          !row.receptionArrivedAt &&
          !readOnly(row) &&
          !!row.startAt &&
          requestBookingDay(row.startAt) === day,
      )
      .map((row) => ({
        id: row.id,
        name: row.patientName || t("patient"),
        version: row.version,
      })),
  });
  useEffect(() => {
    onCountChange?.(
      r.data && !r.error ? `${r.data.length}${r.hasMore ? "+" : ""}` : null,
    );
  }, [r.data, r.error, r.hasMore, onCountChange]);
  useEffect(() => {
    setCancelling(null);
    setViewing(null);
  }, [day]);
  const labels: Record<string, [string, string]> = {
    name: ["الطفل", "Child"],
    status: ["الحالة", "Status"],
    slot: ["الموعد", "Slot"],
    arrival: ["الحضور", "Arrival"],
    visitType: ["نوع الزيارة", "Visit type"],
    priority: ["الأولوية", "Priority"],
    source: ["المصدر", "Source"],
    queueOrder: ["الدور", "Queue"],
  };
  const visible = columns.filter((column) => labels[column]);
  if (!visible.includes("name")) visible.unshift("name");
  const time = (value: string) =>
    value
      ? new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Africa/Cairo",
        }).format(new Date(value))
      : "—";
  const value = (row: Row, column: string) =>
    column === "name" ? (
      <>
        <div className="reception-child-heading">
          {reorder.grip(row.id)}
          <button className="reception-child" onClick={() => select(row)}>
            {row.patientName || t("patient")}
          </button>
        </div>
        {(row.canonicalPatientId || row.patientId) && (
          <small className="reception-row-identity">
            <bdi dir="ltr" title={row.canonicalPatientId || row.patientId}>
              {receptionPatientReference(
                row.canonicalPatientId || row.patientId,
              )}
            </bdi>
          </small>
        )}
      </>
    ) : column === "slot" ? (
      time(row.startAt)
    ) : column === "arrival" ? (
      time(row.receptionArrivedAt || row.arrivedAt)
    ) : column === "status" ? (
      <span
        className={`reception-status ${!row.visitId && ["scheduled", "confirmed"].includes(row.status) ? "settled" : row.operatingStatus || row.status}`}
      >
        {!row.visitId && ["scheduled", "confirmed"].includes(row.status)
          ? ar
            ? "حجز مؤكد"
            : "Confirmed booking"
          : receptionLabel(row.operatingStatus || row.status, lang)}
      </span>
    ) : column === "visitType" ? (
      (clinic.visitTypes || []).find(
        (type: Row) => type.id === row.visitType,
      )?.[ar ? "nameAr" : "nameEn"] || row.visitType
    ) : column === "priority" ? (
      receptionLabel(row.priority, lang)
    ) : column === "source" ? (
      receptionLabel(row.source, lang)
    ) : (
      row[column] || "—"
    );
  return (
    <>
      {!historical && reorder.feedback}
      <div
        className="reception-booking-tools"
        id={filterId}
        hidden={!filtersOpen}
      >
        <label>
          {ar ? "تاريخ المواعيد" : "Appointment date"}
          <input
            type="date"
            value={day}
            onChange={(e) => setSelectedDay(e.target.value || null)}
          />
        </label>
        <label>
          {ar ? "مصدر الحجز" : "Booking source"}
          <select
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
        <details>
          <summary>
            {ar ? "مزيد من فلاتر المواعيد" : "More appointment filters"}
          </summary>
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
            {ar ? "حالة الموعد" : "Appointment status"}
            <select
              value={filters.status || "all"}
              onChange={(e) => change("status", e.target.value)}
            >
              {[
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
            {ar ? "ترتيب المواعيد" : "Appointment sort"}
            <select
              value={filters.sort || "slot"}
              onChange={(e) => change("sort", e.target.value)}
            >
              {[
                ["queue", "الدور", "Queue order"],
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
              value={filters.fromTime || ""}
              onChange={(e) => change("fromTime", e.target.value)}
            />
          </label>
          <label>
            {ar ? "المواعيد إلى الوقت" : "Appointments to time"}
            <input
              type="time"
              value={filters.toTime || ""}
              onChange={(e) => change("toTime", e.target.value)}
            />
          </label>
        </details>
      </div>
      {historical && (
        <p className="reception-history-note" role="status">
          {ar
            ? "حجوزات الأيام السابقة للعرض فقط."
            : "Past bookings are read-only."}
        </p>
      )}
      <State
        resource={{
          loading: r.loading,
          error: r.error,
          reload: r.reload,
        }}
      >
        <div className="reception-table-scroll">
          <table
            className={`reception-queue-table reception-appointments-table ${density}`}
          >
            <thead>
              <tr>
                {visible.map((column) => (
                  <th key={column}>{labels[column][ar ? 0 : 1]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(r.data || []).map((row) => (
                <tr key={row.id} {...reorder.rowProps(row.id)}>
                  {visible.map((column) => (
                    <td
                      key={column}
                      data-column={column}
                      data-label={labels[column][ar ? 0 : 1]}
                    >
                      {value(row, column)}
                    </td>
                  ))}
                  <td
                    data-column="actions"
                    className="reception-actions-cell"
                    data-label={ar ? "الإجراءات" : "Actions"}
                    colSpan={visible.length}
                  >
                    <div className="reception-row-actions">
                      <button onClick={() => select(row)}>
                        {readOnly(row)
                          ? ar
                            ? "عرض الحجز"
                            : "View booking"
                          : ar
                            ? "مراجعة / تعديل"
                            : "Review booking"}
                      </button>
                      {!readOnly(row) &&
                        !row.visitId &&
                        !["cancelled", "no_show"].includes(row.status) && (
                          <button
                            className="link-button"
                            onClick={() => setCancelling(row)}
                          >
                            {ar ? "إلغاء الموعد" : "Cancel appointment"}
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!r.data?.length && (
          <p className="reception-empty">
            {ar
              ? "لا توجد مواعيد تطابق العرض"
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
      {cancelling &&
        !readOnly(cancelling) &&
        c.booking &&
        !receptionAccessPending && (
          <ReceptionAppointmentCancel
            appointment={cancelling}
            onClose={() => setCancelling(null)}
            onSaved={() => {
              setCancelling(null);
              r.reload();
            }}
          />
        )}
      {viewing && c.booking && !receptionAccessPending && (
        <Modal
          id="reception-booking-history-dialog"
          title={ar ? "تفاصيل الحجز" : "Booking details"}
          subtitle={
            ar
              ? "حجوزات الأيام السابقة للعرض فقط."
              : "Past bookings are read-only."
          }
          closeLabel={t("close")}
          onClose={() => setViewing(null)}
        >
          <h3>{viewing.patientName || t("patient")}</h3>
          <small className="reception-row-identity">
            <bdi
              dir="ltr"
              title={viewing.canonicalPatientId || viewing.patientId}
            >
              {receptionPatientReference(
                viewing.canonicalPatientId || viewing.patientId || "",
              )}
            </bdi>
          </small>
          <dl className="reception-booking-history-details">
            <div>
              <dt>{ar ? "التاريخ" : "Date"}</dt>
              <dd>
                <bdi dir="ltr">{requestBookingDay(viewing.startAt)}</bdi>
              </dd>
            </div>
            {[
              "slot",
              "status",
              "arrival",
              "visitType",
              "priority",
              "source",
            ].map((column) => (
              <div key={column}>
                <dt>{labels[column][ar ? 0 : 1]}</dt>
                <dd>{value(viewing, column)}</dd>
              </div>
            ))}
            {viewing.notes && (
              <div>
                <dt>{ar ? "ملاحظات" : "Notes"}</dt>
                <dd>{viewing.notes}</dd>
              </div>
            )}
          </dl>
        </Modal>
      )}
    </>
  );
}
