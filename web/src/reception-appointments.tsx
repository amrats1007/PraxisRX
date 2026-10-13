import { useState } from "react";
import type { Row } from "./api";
import { useApp, useResource, State } from "./ui";
import {
  receptionCapabilities,
  receptionLabel,
  type ReceptionFilters,
} from "./reception-model";
export function AppointmentsPanel({
  clinic,
  onSelect,
  filters: externalFilters,
  onFiltersChange,
  columns = ["name", "status", "slot", "visitType"],
  density = "comfortable",
}: {
  clinic: Row;
  onSelect: (appointment: Row) => void;
  filters?: ReceptionFilters;
  onFiltersChange?: (filters: ReceptionFilters) => void;
  columns?: string[];
  density?: string;
}) {
  const { actor, lang, t, receptionAccessPending } = useApp();
  const c = receptionCapabilities(actor);
  const ar = lang === "ar";
  const [day, setDay] = useState(() =>
    new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "Africa/Cairo",
    }).format(new Date()),
  );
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
      <button className="reception-child" onClick={() => onSelect(row)}>
        {row.patientName || t("patient")}
      </button>
    ) : column === "slot" ? (
      time(row.startAt)
    ) : column === "arrival" ? (
      time(row.receptionArrivedAt || row.arrivedAt)
    ) : column === "status" ? (
      receptionLabel(row.operatingStatus || row.status, lang)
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
      <div className="reception-booking-tools">
        <label>
          {ar ? "تاريخ المواعيد" : "Appointment date"}
          <input
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </label>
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
        <details>
          <summary>
            {ar ? "مزيد من فلاتر المواعيد" : "More appointment filters"}
          </summary>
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
      <State resource={r}>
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
                <tr key={row.id}>
                  {visible.map((column) => (
                    <td key={column}>{value(row, column)}</td>
                  ))}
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
    </>
  );
}
