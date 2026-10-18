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
import { visitPaymentLabel } from "./visit-payment-choice";
import { PatientName } from "./patient-name";
import {
  PatientNationalIdBadge,
  patientNationalId,
} from "./patient-national-id-badge";
import type { Row } from "./api";
import { useApp } from "./ui";
import { useReceptionListReorder } from "./reception-list-reorder";
import { displayLocale } from "./i18n";
import {
  Ruler,
  FlaskConical,
  CalendarX2,
  Pencil,
  Clock3,
  CalendarClock,
  UserCheck,
  DoorOpen,
  LogOut,
  CreditCard,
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
const visitActions = [
  {
    action: "measurements",
    ar: "الشكوى والقياسات",
    en: "Complaint and measurements",
    Icon: Ruler,
  },
  {
    action: "results",
    ar: "نتائج الفحوصات",
    en: "Test results",
    Icon: FlaskConical,
  },
  {
    action: "payment",
    ar: "طريقة الدفع",
    en: "Payment method",
    Icon: CreditCard,
  },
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
  slot: ["وقت التسجيل / الحضور", "Registration / arrival time"],
  visitType: ["نوع الزيارة", "Visit type"],
  source: ["المصدر", "Source"],
  queueOrder: ["الدور", "Queue"],
  age: ["العمر", "Age"],
  dob: ["تاريخ الميلاد", "Birth date"],
  identity: ["رقم الملف", "File number"],
  nationalId: ["الرقم القومى", "National ID"],
  payment: ["طريقة الدفع", "Payment method"],
  notes: ["الملاحظات", "Notes"],
};
export function QueuePanel({
  day,
  clinic,
  onAction,
  onOpenFile,
  columns = ["name", "status", "slot", "visitType"],
  density = "comfortable",
  reorderSort = "queue",
  reorderScope = "",
  reorderFetching = false,
  reorderError,
  onReordered,
  presentation = "compact",
}: {
  day: ReceptionDay;
  clinic?: Row;
  onAction?: (row: ReceptionRow, action: ReceptionVisitAction) => void;
  onOpenFile?: (row: ReceptionRow) => void;
  columns?: string[];
  density?: string;
  reorderSort?: string;
  reorderScope?: string;
  reorderFetching?: boolean;
  reorderError?: string;
  onReordered?: () => void;
  presentation?: ReceptionPresentation;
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
          row.operatingDay <= day.day &&
          !!row.visitId,
      )
      .map((row) => ({
        id: row.visitId!,
        name: row.patientName,
        version: row.version,
      })),
  });
  const time = (v?: string) =>
    v && Number.isFinite(Date.parse(v))
      ? new Intl.DateTimeFormat(displayLocale(lang), {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Africa/Cairo",
        }).format(new Date(v))
      : "—";
  const visitTimeBadge = (row: ReceptionRow) => {
    if (
      row.kind !== "visit" ||
      !["direct", "booking"].includes(row.registrationOrigin || "")
    )
      return null;
    const direct = row.registrationOrigin === "direct";
    const at = direct ? row.slotAt : row.arrivedAt;
    const label = direct
      ? lang === "ar"
        ? "وقت التسجيل"
        : "Registration time"
      : lang === "ar"
        ? "وقت الحضور"
        : "Arrival time";
    const fullTime =
      at && Number.isFinite(Date.parse(at))
        ? new Intl.DateTimeFormat(displayLocale(lang), {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: "Africa/Cairo",
          }).format(new Date(at))
        : lang === "ar"
          ? "غير مسجل"
          : "Not recorded";
    return (
      <ReceptionFact
        className={`reception-visit-time-badge reception-visit-time-${direct ? "direct" : "arrival"}`}
        Icon={direct ? CalendarClock : UserCheck}
        title={`${label}: ${fullTime}`}
      >
        <span className="reception-visit-time-label">{label}</span>
        {" · "}
        <bdi>{time(at)}</bdi>
      </ReceptionFact>
    );
  };
  const paymentBadge = (row: ReceptionRow) => (
    <ReceptionPill
      Icon={CreditCard}
      tone={
        row.paymentMode === "cash" || row.paymentMode === "transfer"
          ? "teal"
          : "neutral"
      }
      label={visitPaymentLabel(row, lang)}
    >
      {visitPaymentLabel(row, lang)}
    </ReceptionPill>
  );
  const rank = (row: ReceptionRow) => (
    <span
      className="reception-rank"
      aria-label={lang === "ar" ? "الدور" : "Queue position"}
    >
      {row.kind === "visit" && row.status === "waiting"
        ? row.queueOrder || "—"
        : "—"}
    </span>
  );
  const heading = (row: ReceptionRow) => (
    <div className="reception-child-heading">
      {reorder.grip(row.visitId || "")}
      <span className="reception-child" title={row.patientName}>
        <PatientName>{row.patientName}</PatientName>
      </span>
    </div>
  );
  const identity = (row: ReceptionRow) => (
    <small className="reception-row-identity">
      <ReceptionFact Icon={UserRound}>
        {(row.dobEstimated ? "≈ " : "") + receptionAge(row.dob, day.day, lang)}
      </ReceptionFact>
    </small>
  );
  const nationalIdBadge = (row: ReceptionRow) =>
    capabilities.registryRead && patientNationalId(row) ? (
      <PatientNationalIdBadge patient={row} />
    ) : null;
  const value = (row: ReceptionRow, column: string) =>
    column === "name" ? (
      <div className="reception-row-primary">{heading(row)}</div>
    ) : column === "nationalId" ? (
      nationalIdBadge(row) || "—"
    ) : column === "dob" ? (
      row.dob ? (
        <bdi dir={lang === "ar" ? "rtl" : "ltr"}>
          {row.dobEstimated ? "≈ " : ""}
          {row.dob.split("-").reverse().join("/")}
        </bdi>
      ) : (
        "—"
      )
    ) : column === "notes" ? (
      <ReceptionVisitNotes notes={row.notes} lang={lang} />
    ) : column === "payment" ? (
      paymentBadge(row) || "—"
    ) : column === "slot" ? (
      visitTimeBadge(row) || "—"
    ) : column === "status" ? (
      ["waiting", "in_room", "post_consultation"].includes(
        row.status,
      ) ? null : (
        <ReceptionPill
          className={`reception-status ${row.kind === "expected" ? "not_arrived" : row.status}`}
          Icon={row.status === "in_room" ? DoorOpen : Clock3}
          tone={
            row.kind === "expected"
              ? "warning"
              : row.status === "in_room"
                ? "blue"
                : "teal"
          }
        >
          {row.kind === "expected"
            ? lang === "ar"
              ? "لم يحضر بعد"
              : "Not yet arrived"
            : receptionLabel(row.status, lang)}
        </ReceptionPill>
      )
    ) : column === "identity" ? (
      <bdi dir="ltr" title={receptionPatientReference(row)}>
        {receptionPatientReference(row)}
      </bdi>
    ) : column === "age" ? (
      identity(row)
    ) : column === "source" ? (
      <ReceptionFact Icon={Building2}>
        {receptionLabel(row.source, lang)}
      </ReceptionFact>
    ) : column === "visitType" ? (
      <ReceptionFact Icon={Stethoscope}>
        {(clinic?.visitTypes || []).find(
          (type: Row) => type.id === row.visitType,
        )?.[lang === "ar" ? "nameAr" : "nameEn"] || row.visitType}
      </ReceptionFact>
    ) : (
      (row as any)[column] || "—"
    );
  const visible = [...new Set(columns.filter((column) => labels[column]))];
  if (!visible.includes("name")) visible.unshift("name");
  if (!visible.includes("slot"))
    visible.splice(Math.max(1, visible.indexOf("status") + 1), 0, "slot");
  const secondaryColumns = [
    ...new Set(["visitType", "source", ...visible]),
  ].filter(
    (column) =>
      visible.includes(column) &&
      ![
        "name",
        "status",
        "slot",
        "identity",
        "age",
        "queueOrder",
        "payment",
      ].includes(column),
  );
  const ledgerColumns =
    presentation === "ledger"
      ? [
          "name",
          "age",
          "dob",
          "identity",
          "nationalId",
          ...visible.filter(
            (column) =>
              ![
                "name",
                "status",
                "age",
                "dob",
                "identity",
                "nationalId",
              ].includes(column),
          ),
        ]
      : [...visible];
  if (
    !ledgerColumns.includes("payment") &&
    day.rows.some((row) => row.kind === "visit" && row.readiness?.paymentStatus)
  )
    ledgerColumns.push("payment");
  if (presentation === "ledger" && !ledgerColumns.includes("notes"))
    ledgerColumns.push("notes");
  const actions = (row: ReceptionRow) => {
    const canAct =
      !!onAction &&
      row.kind === "visit" &&
      !!row.visitId &&
      ["waiting", "in_room", "post_consultation"].includes(row.status);
    const inRoom = row.status === "in_room";
    const roomAction = inRoom ? "exit" : "entry";
    const roomLabel = inRoom
      ? lang === "ar"
        ? "خروج من الغرفة"
        : "Exit room"
      : lang === "ar"
        ? "دخول الغرفة"
        : "Enter room";
    const actionButton = (item: (typeof visitActions)[number]) => {
      const { action, ar, en, Icon } = item;
      const label = lang === "ar" ? ar : en;
      return (
        <button
          key={action}
          type="button"
          className={`reception-menu-action${action === "cancel" ? " reception-icon-action-danger" : ""}`}
          aria-label={label}
          title={label}
          disabled={
            receptionAccessPending ||
            (action === "cancel" && row.status !== "waiting") ||
            (action === "edit" && row.status !== "waiting")
          }
          onClick={(event) => {
            event.currentTarget.focus();
            onAction?.(row, action);
          }}
        >
          <Icon size={18} aria-hidden="true" />
          <span>{label}</span>
        </button>
      );
    };
    const extra = canAct
      ? visitActions.filter(
          ({ action }) =>
            actionPermissions[action] &&
            (row.status !== "post_consultation" ||
              action === "payment" ||
              action === "results"),
        )
      : [];
    return (
      <div className="reception-row-actions">
        {canAct && actionPermissions[roomAction] && (
          <button
            type="button"
            className={`reception-icon-action reception-room-action${inRoom ? " reception-room-exit-action" : ""}`}
            aria-label={roomLabel}
            disabled={
              receptionAccessPending ||
              (!inRoom &&
                row.readiness?.preparationStatus != null &&
                row.readiness.preparationStatus !== "complete")
            }
            title={roomLabel}
            onClick={(event) => {
              event.currentTarget.focus();
              onAction?.(row, roomAction);
            }}
          >
            {inRoom ? (
              <LogOut size={18} aria-hidden="true" />
            ) : (
              <DoorOpen size={18} aria-hidden="true" />
            )}
          </button>
        )}
        {(extra.length > 0 || onOpenFile) && (
          <ReceptionActionMenu
            label={lang === "ar" ? "مزيد من الإجراءات" : "More actions"}
          >
            {extra.map(actionButton)}
            {onOpenFile && (
              <button
                className="reception-menu-action"
                onClick={() => onOpenFile(row)}
              >
                <Folder size={18} aria-hidden="true" />
                <span>{lang === "ar" ? "ملف المريض" : "Patient file"}</span>
              </button>
            )}
          </ReceptionActionMenu>
        )}
      </div>
    );
  };
  const table = (rows: ReceptionRow[]) => (
    <div className="reception-table-scroll">
      <table
        className={`reception-queue-table reception-list-table ${density}`}
        data-presentation={presentation}
      >
        <thead>
          <tr>
            {ledgerColumns.map((column) => (
              <th key={column} data-column={column}>
                {labels[column][lang === "ar" ? 0 : 1]}
              </th>
            ))}
            <th data-column="actions">
              {lang === "ar" ? "الإجراءات" : "Actions"}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              {...reorder.rowProps(row.visitId || row.id)}
              data-priority={row.priority}
              key={
                row.appointmentId
                  ? `appointment:${row.appointmentId}`
                  : `visit:${row.visitId || row.id}`
              }
            >
              {presentation === "compact" ? (
                <td
                  className="reception-record-cell"
                  colSpan={ledgerColumns.length + 1}
                >
                  <div className="reception-record reception-record--queue">
                    {rank(row)}
                    <div className="reception-record-content">
                      <div className="reception-row-primary">
                        {heading(row)}
                        {visible.includes("status") && value(row, "status")}
                      </div>
                      <ReceptionBadgeStrip lang={lang}>
                        <ReceptionFact
                          className="reception-patient-reference"
                          Icon={Folder}
                          title={lang === "ar" ? "الملف" : "Patient number"}
                        >
                          <bdi dir="ltr">{receptionPatientReference(row)}</bdi>
                        </ReceptionFact>
                        {identity(row)}
                        {nationalIdBadge(row)}
                        {paymentBadge(row)}
                        {visitTimeBadge(row)}
                        {secondaryColumns.map((column) => (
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
                      data-label={labels[column][lang === "ar" ? 0 : 1]}
                      className={
                        column === "name"
                          ? "reception-patient-cell"
                          : column === "slot"
                            ? "reception-time-cell"
                            : ["status", "payment"].includes(column)
                              ? "reception-state-cell"
                              : "reception-fact-cell"
                      }
                    >
                      {column === "name" && !visible.includes("queueOrder") ? (
                        <div className="reception-ledger-patient">
                          {rank(row)}
                          <div>{value(row, column)}</div>
                        </div>
                      ) : (
                        value(row, column)
                      )}
                    </td>
                  ))}
                  <td className="reception-actions-cell" data-column="actions">
                    {actions(row)}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  const visits = day.rows.filter((row) => row.kind === "visit");
  return (
    <>
      {reorder.feedback}
      {visits.length ? (
        table(visits)
      ) : (
        <p className="reception-empty">
          {lang === "ar"
            ? "لا توجد زيارات مسجلة تطابق العرض"
            : "No children match this view"}
        </p>
      )}
    </>
  );
}

export function QueueCounts({
  day,
  selectedStatus,
  onStatusChange,
}: {
  day: ReceptionDay | null;
  selectedStatus: string;
  onStatusChange: (status: string) => void;
}) {
  const { lang } = useApp();
  return (
    <div
      className="reception-counts reception-queue-counts"
      role="group"
      aria-label={lang === "ar" ? "حالة الانتظار" : "Queue counts"}
      aria-busy={!day}
    >
      {[
        {
          status: "waiting",
          count: day?.counts.waiting,
          label: lang === "ar" ? "منتظر" : "Waiting",
        },
        {
          status: "in_room",
          count: day?.counts.inRoom,
          label: lang === "ar" ? "بالغرفة" : "In room",
        },
        {
          status: "post_consultation",
          count: day?.counts.postConsultation,
          label: lang === "ar" ? "تم الكشف" : "Consulted",
        },
      ].map(({ status, count, label }) => (
        <button
          type="button"
          key={status}
          data-status={status}
          aria-pressed={selectedStatus === status}
          onClick={() => onStatusChange(status)}
        >
          <b>{count ?? "—"}</b>
          {label}
        </button>
      ))}
    </div>
  );
}
