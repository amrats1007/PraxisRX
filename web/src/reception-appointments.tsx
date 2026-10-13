import { useState } from "react";
import { type Row } from "./api";
import { useApp, useResource, State } from "./ui";
import { receptionCapabilities } from "./reception-model";
export function AppointmentsPanel({
  clinic,
  onSelect,
}: {
  clinic: Row;
  onSelect: (appointment: Row) => void;
}) {
  const { actor, lang, t, receptionAccessPending } = useApp();
  const c = receptionCapabilities(actor);
  const [day, setDay] = useState(() =>
    new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "Africa/Cairo",
    }).format(new Date()),
  );
  const r = useResource<Row[]>(
    c.booking && !receptionAccessPending
      ? "/staff/appointments?day=" + day
      : null,
    "page",
  );
  const rows = r.data || [];
  return (
    <>
      <div className="reception-booking-tools">
        <label>
          {lang === "ar" ? "تاريخ المواعيد" : "Appointment date"}
          <input
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </label>
      </div>
      <State resource={r}>
        <div className="reception-appointment-list">
          {rows.map((row) => (
            <button
              className="reception-appointment"
              key={row.id}
              onClick={() => onSelect(row)}
            >
              <span className="reception-appointment-time">
                {row.startAt
                  ? new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", {
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Africa/Cairo",
                    }).format(new Date(row.startAt))
                  : "—"}
              </span>
              <span>
                <strong>{row.patientName || t("patient")}</strong>
                <small>
                  {(clinic.visitTypes || []).find(
                    (type: Row) => type.id === row.visitType,
                  )?.[lang === "ar" ? "nameAr" : "nameEn"] ||
                    row.visitType}{" "}
                  · {t(row.status)}
                </small>
              </span>
            </button>
          ))}
          {!rows.length && (
            <p className="reception-empty">
              {lang === "ar"
                ? "لا توجد مواعيد تطابق العرض"
                : "No appointments match this view"}
            </p>
          )}
        </div>
      </State>
    </>
  );
}
