import {
  receptionLabel,
  receptionAge,
  receptionCapabilities,
  receptionPatientReference,
  receptionVisitActionPermissions,
  type ReceptionVisitAction,
  type ReceptionDay,
  type ReceptionRow,
} from "./reception-model";
import type { Row } from "./api";
import { useApp } from "./ui";
import { useReceptionListReorder } from "./reception-list-reorder";
import { displayLocale } from "./i18n";
import { Ruler, FlaskConical, Undo2, CalendarX2, Pencil } from "lucide-react";
const visitActions = [
  { action: "measurements", ar: "القياسات", en: "Measurements", Icon: Ruler },
  {
    action: "results",
    ar: "نتائج الفحوصات",
    en: "Test results",
    Icon: FlaskConical,
  },
  { action: "refund", ar: "استرداد", en: "Refund", Icon: Undo2 },
  {
    action: "cancel",
    ar: "إلغاء الزيارة",
    en: "Cancel visit",
    Icon: CalendarX2,
  },
  { action: "edit", ar: "تعديل", en: "Edit", Icon: Pencil },
] as const;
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
  onAction,
  onOpenFile,
  columns = ["name", "status", "slot", "visitType"],
  density = "comfortable",
  reorderSort = "queue",
  reorderScope = "",
  reorderFetching = false,
  reorderError,
  onReordered,
}: {
  day: ReceptionDay;
  clinic?: Row;
  onSelect: (row: ReceptionRow) => void;
  onAction?: (row: ReceptionRow, action: ReceptionVisitAction) => void;
  onOpenFile?: (row: ReceptionRow) => void;
  columns?: string[];
  density?: string;
  reorderSort?: string;
  reorderScope?: string;
  reorderFetching?: boolean;
  reorderError?: string;
  onReordered?: () => void;
}) {
  const { actor, lang, t, receptionAccessPending } = useApp();
  const capabilities = receptionCapabilities(actor);
  const actionPermissions = receptionVisitActionPermissions(actor);
  const reorder = useReceptionListReorder({
    kind: "queue",
    day: day.day,
    scope: reorderScope,
    enabled: !!onReordered && ["", "queue"].includes(reorderSort),
    fetching: reorderFetching,
    error: reorderError,
    snapshot: day,
    onReload: onReordered || (() => {}),
    rows: day.rows
      .filter(
        (row) =>
          row.kind === "visit" &&
          row.status === "waiting" &&
          row.operatingDay === day.day &&
          !!row.visitId,
      )
      .map((row) => ({
        id: row.visitId!,
        name: row.patientName,
        version: row.version,
      })),
  });
  const time = (v?: string) =>
    v
      ? new Intl.DateTimeFormat(displayLocale(lang), {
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
        <span
          className="reception-rank"
          aria-label={lang === "ar" ? "الدور" : "Queue position"}
        >
          {row.kind === "visit" && row.status === "waiting"
            ? row.queueOrder || "—"
            : "—"}
        </span>
        <div className="reception-child-heading">
          {reorder.grip(row.visitId || "")}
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
        </div>
        <small className="reception-row-identity">
          <bdi dir="ltr" title={receptionPatientReference(row)}>
            {receptionPatientReference(row)}
          </bdi>
          {" · "}
          {row.dobEstimated ? "≈ " : ""}
          {receptionAge(row.dob, day.day, lang)}
        </small>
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
      <span
        className={`reception-status ${row.kind === "expected" ? "not_arrived" : row.status}`}
      >
        {row.kind === "expected"
          ? lang === "ar"
            ? "لم يحضر بعد"
            : "Not yet arrived"
          : receptionLabel(row.status, lang)}
      </span>
    ) : column === "identity" ? (
      <bdi dir="ltr" title={receptionPatientReference(row)}>
        {receptionPatientReference(row)}
      </bdi>
    ) : column === "age" ? (
      (row.dobEstimated ? "≈ " : "") + receptionAge(row.dob, day.day, lang)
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
              {...reorder.rowProps(row.visitId || row.id)}
              key={
                row.appointmentId
                  ? `appointment:${row.appointmentId}`
                  : `visit:${row.visitId || row.id}`
              }
            >
              {visible.map((column) => (
                <td
                  key={column}
                  data-column={column}
                  data-label={labels[column][lang === "ar" ? 0 : 1]}
                >
                  {value(row, column)}
                </td>
              ))}
              <td className="reception-actions-cell" colSpan={visible.length}>
                <div className="reception-row-actions">
                  {onAction &&
                    row.kind === "visit" &&
                    row.visitId &&
                    ["waiting", "in_room"].includes(row.status) && (
                      <div
                        className="reception-visit-icon-actions"
                        role="group"
                        aria-label={
                          (lang === "ar"
                            ? "إجراءات زيارة "
                            : "Visit actions for ") + row.patientName
                        }
                      >
                        {visitActions
                          .filter(({ action }) => actionPermissions[action])
                          .map(({ action, ar, en, Icon }) => {
                            const label = lang === "ar" ? ar : en;
                            return (
                              <button
                                key={action}
                                type="button"
                                className={`reception-icon-action${action === "cancel" ? " reception-icon-action-danger" : ""}`}
                                aria-label={label}
                                title={label}
                                disabled={
                                  receptionAccessPending ||
                                  (action === "cancel" &&
                                    row.status !== "waiting") ||
                                  (action === "edit" &&
                                    row.status !== "waiting" &&
                                    !capabilities.registryWrite)
                                }
                                onClick={(event) => {
                                  event.currentTarget.focus();
                                  onAction(row, action);
                                }}
                              >
                                <Icon size={18} aria-hidden="true" />
                              </button>
                            );
                          })}
                      </div>
                    )}
                  {row.kind === "visit" &&
                    row.status === "waiting" &&
                    capabilities.queueManage && (
                      <button
                        disabled={
                          !!day.room ||
                          (row.readiness?.paymentStatus != null &&
                            row.readiness.paymentStatus !== "settled") ||
                          (row.readiness?.preparationStatus != null &&
                            row.readiness.preparationStatus !== "complete")
                        }
                        onClick={() => onSelect(row)}
                        title={
                          lang === "ar"
                            ? "مراجعة التجهيز ثم تأكيد الدخول"
                            : "Review readiness and confirm room entry"
                        }
                      >
                        {lang === "ar" ? "دخول الغرفة" : "Enter room"}
                      </button>
                    )}
                  {onOpenFile && (
                    <button
                      className="link-button"
                      onClick={() => onOpenFile(row)}
                    >
                      {lang === "ar" ? "ملف المريض" : "Patient file"}
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  const previous = day.rows.filter(
    (row) => row.operatingDay !== day.day && row.status === "waiting",
  );
  const current = day.rows.filter(
    (row) => row.kind === "visit" && !previous.includes(row),
  );
  return (
    <>
      {reorder.feedback}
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

export function QueueCounts({ day }: { day: ReceptionDay }) {
  const { lang } = useApp();
  return (
    <div
      className="reception-counts reception-queue-counts"
      role="group"
      aria-label={lang === "ar" ? "حالة الانتظار" : "Queue counts"}
    >
      {[
        [day.counts.waiting, lang === "ar" ? "منتظر" : "Waiting"],
        [day.counts.inRoom, lang === "ar" ? "بالغرفة" : "In room"],
      ].map(([count, label]) => (
        <span key={label}>
          <b>{count}</b>
          {label}
        </span>
      ))}
    </div>
  );
}
