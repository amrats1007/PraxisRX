import {
  receptionLabel,
  receptionAge,
  type ReceptionDay,
  type ReceptionRow,
} from "./reception-model";
import type { Row } from "./api";
import { useApp } from "./ui";
const labels: Record<string, [string, string]> = {
  name: ["الطفل", "Child"],
  status: ["الحالة", "Status"],
  slot: ["الموعد", "Slot"],
  arrival: ["الحضور", "Arrival"],
  visitType: ["نوع الزيارة", "Visit type"],
  priority: ["الأولوية", "Priority"],
  source: ["المصدر", "Source"],
  queueOrder: ["الدور", "Queue"],
  age: ["العمر", "Age"],
  identity: ["الملف", "Identity"],
  payment: ["رسوم الزيارة", "Visit fee"],
  preparation: ["التجهيز", "Preparation"],
};
export function QueuePanel({
  day,
  clinic,
  onSelect,
  columns = ["name", "status", "slot", "visitType"],
  density = "comfortable",
}: {
  day: ReceptionDay;
  clinic?: Row;
  onSelect: (row: ReceptionRow) => void;
  columns?: string[];
  density?: string;
}) {
  const { lang, t } = useApp();
  const time = (v?: string) =>
    v
      ? new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Africa/Cairo",
        }).format(new Date(v))
      : "—";
  const readiness = (row: ReceptionRow, kind: "payment" | "preparation") => {
    const status =
      kind === "payment"
        ? row.readiness?.paymentStatus
        : row.readiness?.preparationStatus;
    if (!status) return null;
    const text: Record<string, [string, string]> =
      kind === "payment"
        ? {
            settled: ["رسوم الزيارة مسددة", "Fees settled"],
            outstanding: ["رسوم الزيارة غير مكتملة", "Outstanding fee"],
            unavailable: ["راجع رسوم الزيارة", "Review visit fee"],
          }
        : {
            not_started: ["لم يبدأ التجهيز", "Preparation not started"],
            incomplete: ["التجهيز ناقص", "Preparation incomplete"],
            complete: ["التجهيز مكتمل", "Preparation complete"],
          };
    return (
      <small className={`reception-status ${status}`}>
        {text[status]?.[lang === "ar" ? 0 : 1] || "—"}
      </small>
    );
  };
  const value = (row: ReceptionRow, column: string) =>
    column === "name" ? (
      <>
        <button
          className="reception-child"
          onClick={(event) => {
            event.currentTarget.focus();
            onSelect(row);
          }}
        >
          {row.patientName}
          {row.priority === "urgent" && (
            <small className="reception-status urgent">
              {lang === "ar" ? "عاجل" : "Urgent"}
            </small>
          )}
        </button>
        {row.kind === "visit" && row.readiness && (
          <div className="reception-readiness-badges">
            {!columns.includes("payment") && readiness(row, "payment")}
            {!columns.includes("preparation") && readiness(row, "preparation")}
          </div>
        )}
      </>
    ) : column === "payment" || column === "preparation" ? (
      readiness(row, column) || "—"
    ) : column === "slot" ? (
      time(row.slotAt)
    ) : column === "arrival" ? (
      time(row.arrivedAt)
    ) : column === "status" ? (
      <span className={`reception-status ${row.status}`}>
        {receptionLabel(row.status, lang)}
      </span>
    ) : column === "identity" ? (
      row.canonicalPatientId
    ) : column === "age" ? (
      receptionAge(row.dob, day.day, lang)
    ) : column === "priority" ? (
      receptionLabel(row.priority, lang)
    ) : column === "source" ? (
      receptionLabel(row.source, lang)
    ) : column === "visitType" ? (
      (clinic?.visitTypes || []).find(
        (type: Row) => type.id === row.visitType,
      )?.[lang === "ar" ? "nameAr" : "nameEn"] || row.visitType
    ) : (
      (row as any)[column] || "—"
    );
  const visible = columns.filter((column) => labels[column]);
  if (!visible.includes("name")) visible.unshift("name");
  const table = (rows: ReceptionRow[]) => (
    <div className="reception-table-scroll">
      <table className={`reception-queue-table ${density}`}>
        <thead>
          <tr>
            {visible.map((column) => (
              <th key={column}>{labels[column][lang === "ar" ? 0 : 1]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={
                row.appointmentId
                  ? `appointment:${row.appointmentId}`
                  : `visit:${row.visitId || row.id}`
              }
            >
              {visible.map((column) => (
                <td key={column}>{value(row, column)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  const previous = day.rows.filter(
    (row) => row.operatingDay !== day.day && row.status === "waiting",
  );
  const current = day.rows.filter((row) => !previous.includes(row));
  return (
    <>
      <div className="reception-counts">
        {[
          [day.counts.expected, lang === "ar" ? "متوقع" : "Expected"],
          [day.counts.waiting, lang === "ar" ? "منتظر" : "Waiting"],
          [day.counts.inRoom, lang === "ar" ? "بالغرفة" : "In room"],
        ].map(([count, label]) => (
          <span key={label}>
            <b>{count}</b>
            {label}
          </span>
        ))}
      </div>
      {day.room && (
        <div className="reception-room">
          <span>{lang === "ar" ? "في الغرفة الآن" : "In the room now"}</span>
          <button onClick={() => onSelect(day.room!)}>
            {day.room.patientName}
          </button>
        </div>
      )}
      {current.length ? (
        table(current)
      ) : (
        <p className="reception-empty">
          {lang === "ar"
            ? "لا توجد صفوف تطابق العرض"
            : "No children match this view"}
        </p>
      )}
      {previous.length > 0 && (
        <section className="reception-previous">
          <h3>
            {lang === "ar"
              ? "منتظرون من يوم سابق"
              : "Waiting from a previous day"}
          </h3>
          {table(previous)}
        </section>
      )}
    </>
  );
}
