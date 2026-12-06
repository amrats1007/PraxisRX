import { canRegisterIntoRoom } from "./register-and-enter";
import { DATE_TIME_SEPARATOR, formatDateTime } from "../shared/date-time";
import { fileDate } from "../patients/patient-file-date";
import { emptyDataText } from "../shared/i18n";
import { ReceptionTableScroll } from "./reception-table-scroll";
import { ActionButton } from "../shared/action-button";
import { useRegistrationSources } from "../registration/registration-sources";
import {
  receptionLabel,
  receptionAge,
  receptionCapabilities,
  receptionPatientReference,
  receptionVisitActionPermissions,
  receptionRefundPaid,
  requestBookingDay,
  type ReceptionVisitAction,
  type ReceptionDay,
  type ReceptionRow,
  type ReceptionFilters,
} from "./reception-model";
import { isPaidVisitChoice, visitPaymentLabel } from "../finance/visit-payment-choice";
import { PatientName } from "../patients/patient-name";
import type { Row } from "../shared/api";
import type { ReactNode } from "react";
import { useApp } from "../shared/ui";
import { useReceptionListReorder } from "./reception-list-reorder";
import { ReceptionVisitRestore } from "./reception-visit-restore";
import { ReceptionEventTimeBadge } from "./reception-event-time";
import { displayLocale, westernDigits } from "../shared/i18n";
import {
  Ruler,
  FlaskConical,
  CalendarX2,
  Pencil,
  Undo2,
  Clock3,
  CalendarClock,
  UserCheck,
  UserX,
  DoorOpen,
  LogOut,
  CreditCard,
  Folder,
  UserRound,
  Stethoscope,
  Building2,
  Phone,
} from "lucide-react";
import {
  ReceptionActionMenu,
  ReceptionBadgeStrip,
  ReceptionFact,
  ReceptionPill,
  ReceptionVisitNotes,
  type ReceptionPresentation,
} from "./reception-record";
import {
  registrationPolicyBlock,
  useRegistrationPolicy,
} from "../registration/registration-policy-access";
const visitActions = [
  {
    action: "measurements",
    ar: "الشكوى والقياسات",
    en: "Complaint and Measurements",
    Icon: Ruler,
  },
  {
    action: "results",
    ar: "نتائج الفحوصات",
    en: "Test Results",
    Icon: FlaskConical,
  },
  { action: "edit", ar: "تعديل الزيارة", en: "Edit Visit", Icon: Pencil },
  { action: "refund", ar: "استرداد", en: "Refund", Icon: Undo2 },
  {
    action: "unarrive",
    ar: "إلغاء تسجيل الحضور",
    en: "Undo Attendance",
    Icon: UserX,
  },
  {
    action: "cancel",
    ar: "إلغاء الزيارة",
    en: "Cancel Visit",
    Icon: CalendarX2,
  },
] as const;
const labels: Record<string, [string, string]> = {
  name: ["المريض", "Patient"],
  status: ["الحالة", "Status"],
  slot: ["وقت التسجيل / الحضور", "Registration / Arrival Time"],
  roomEntry: ["وقت دخول الغرفة", "Room Entry Time"],
  roomExit: ["وقت الخروج من الغرفة", "Room Exit Time"],
  visitType: ["نوع الزيارة", "Visit Type"],
  source: ["المصدر", "Source"],
  queueOrder: ["الدور", "Queue"],
  age: ["العمر", "Age"],
  identity: ["رقم الملف", "File Number"],
  gender: ["النوع", "Gender"],
  phone: ["رقم الهاتف", "Phone Number"],
  payment: ["طريقة الدفع", "Payment Method"],
  cancellation: ["وقت إلغاء الزيارة", "Visit Cancellation Time"],
};
export function QueuePanel({
  day,
  filters = {},
  clinic,
  onAction,
  columns = ["name", "status", "slot", "visitType"],
  density = "comfortable",
  reorderSort = "queue",
  reorderScope = "",
  reorderFetching = false,
  reorderError,
  onReordered,
  presentation = "compact",
  tableNavigationTarget,
}: {
  day: ReceptionDay;
  filters?: ReceptionFilters;
  clinic?: Row;
  onAction?: (row: ReceptionRow, action: ReceptionVisitAction) => void;
  columns?: string[];
  density?: string;
  reorderSort?: string;
  reorderScope?: string;
  reorderFetching?: boolean;
  reorderError?: string;
  onReordered?: () => void;
  presentation?: ReceptionPresentation;
  tableNavigationTarget?: HTMLElement | null;
}) {
  const { actor, lang, t, receptionAccessPending } = useApp();
  const sourceSettings = useRegistrationSources();
  const policy = useRegistrationPolicy();
  const cancelBlocked = registrationPolicyBlock(
    policy,
    "cancel",
    lang === "ar",
  );
  const editBlocked = registrationPolicyBlock(
    policy,
    "registrationEdit",
    lang === "ar",
  );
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
          row.lifecycle !== "closed" &&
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
    const calendarDate =
      at && Number.isFinite(Date.parse(at)) ? fileDate(at, lang) : null;
    const label = direct
      ? lang === "ar"
        ? "وقت التسجيل"
        : "Registration Time"
      : lang === "ar"
        ? "وقت الحضور"
        : "Arrival Time";
    const fullTime =
      at && Number.isFinite(Date.parse(at))
        ? formatDateTime(new Date(at), displayLocale(lang))
        : lang === "ar"
          ? "غير مسجل"
          : "Not Recorded";
    return (
      <ReceptionFact
        className={`reception-visit-time-badge reception-visit-time-${direct ? "direct" : "arrival"}`}
        Icon={direct ? CalendarClock : UserCheck}
        title={`${label}: ${fullTime}`}
      >
        {calendarDate && (
          <>
            <bdi dir="ltr">{calendarDate}</bdi>
            {DATE_TIME_SEPARATOR}
          </>
        )}
        <bdi>{time(at)}</bdi>
      </ReceptionFact>
    );
  };
  const paymentBadge = (row: ReceptionRow) => (
    <ReceptionPill
      className="reception-payment-method"
      Icon={CreditCard}
      tone={isPaidVisitChoice(row) ? "teal" : "danger"}
      label={visitPaymentLabel(row, lang)}
    >
      {visitPaymentLabel(row, lang)}
    </ReceptionPill>
  );
  const rank = (row: ReceptionRow) => (
    <span
      className="reception-rank"
      aria-label={lang === "ar" ? "الدور" : "Queue Position"}
    >
      {row.kind === "visit" && row.status === "waiting"
        ? row.queueOrder || "—"
        : "—"}
    </span>
  );
  const heading = (row: ReceptionRow) => (
    <div className="reception-child-heading">
      {reorder.grip(row.visitId || "")}
      <span
        className="reception-child"
        data-tooltip={row.patientName}
        aria-description={row.patientName}
      >
        <PatientName>{row.patientName}</PatientName>
      </span>
    </div>
  );
  const identity = (row: ReceptionRow) => (
    <small className="reception-row-identity">
      <ReceptionFact Icon={UserRound}>
        {receptionAge(row.dob, requestBookingDay(day.serverNow), lang)}
      </ReceptionFact>
    </small>
  );
  const fileBadge = (row: ReceptionRow) => (
    <ReceptionFact
      className="reception-patient-reference"
      Icon={Folder}
      title={lang === "ar" ? "الملف" : "File Number"}
    >
      <bdi dir="ltr">{receptionPatientReference(row)}</bdi>
    </ReceptionFact>
  );
  const genderBadge = (row: ReceptionRow) => (
    <ReceptionFact
      className="reception-patient-gender"
      Icon={UserRound}
      title={t("gender")}
    >
      {row.gender === "male" || row.gender === "female"
        ? t(row.gender)
        : lang === "ar"
          ? "غير محدد"
          : "Unspecified"}
    </ReceptionFact>
  );
  const phoneBadge = (row: ReceptionRow) => (
    <ReceptionFact
      className="reception-patient-phone"
      Icon={Phone}
      title={t("phone")}
    >
      {row.phone?.trim() ? (
        <bdi dir="ltr">{westernDigits(row.phone).trim()}</bdi>
      ) : lang === "ar" ? (
        "غير مسجل"
      ) : (
        "Not Recorded"
      )}
    </ReceptionFact>
  );
  const showRoomExitColumn =
    presentation === "ledger" && filters.status === "post_consultation";
  // The cancelled filter gives the cancellation time its own column instead
  // of stacking it under the registration / arrival time.
  const showCancellationColumn =
    presentation === "ledger" && filters.status === "cancelled";
  const value = (row: ReceptionRow, column: string) =>
    column === "name" ? (
      <div className="reception-row-primary">{heading(row)}</div>
    ) : column === "gender" ? (
      genderBadge(row)
    ) : column === "phone" ? (
      phoneBadge(row)
    ) : column === "payment" ? (
      paymentBadge(row) || "—"
    ) : column === "slot" ? (
      <span className="reception-time-badges">
        {visitTimeBadge(row) || "—"}
        {!showRoomExitColumn && (
          <ReceptionEventTimeBadge
            row={row}
            lang={lang}
            hideEntry
            hideCancellation={showCancellationColumn}
          />
        )}
      </span>
    ) : column === "roomEntry" ? (
      row.roomEnteredAt ? (
        <ReceptionEventTimeBadge row={row} lang={lang} eventType="entry" />
      ) : (
        "—"
      )
    ) : column === "roomExit" ? (
      <ReceptionEventTimeBadge row={row} lang={lang} eventType="exit" />
    ) : column === "cancellation" ? (
      row.status === "cancelled" ? (
        <ReceptionEventTimeBadge
          row={row}
          lang={lang}
          eventType="cancellation"
        />
      ) : (
        "—"
      )
    ) : column === "status" ? (
      ["waiting", "in_room", "post_consultation", "cancelled"].includes(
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
              : "Not Yet Arrived"
            : receptionLabel(row.status, lang)}
        </ReceptionPill>
      )
    ) : column === "identity" ? (
      fileBadge(row)
    ) : column === "age" ? (
      identity(row)
    ) : column === "source" ? (
      <ReceptionFact Icon={Building2}>
        {sourceSettings.label(row.source)}
      </ReceptionFact>
    ) : column === "visitType" ? (
      <ReceptionFact Icon={Stethoscope}>
        {row[lang === "ar" ? "visitTypeNameAr" : "visitTypeNameEn"] ||
          (clinic?.visitTypes || []).find(
            (type: Row) => type.id === row.visitType,
          )?.[lang === "ar" ? "nameAr" : "nameEn"] ||
          row[lang === "ar" ? "visitTypeNameEn" : "visitTypeNameAr"] ||
          row.visitType}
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
        "roomEntry",
        "roomExit",
        "identity",
        "age",
        "gender",
        "phone",
        "queueOrder",
        "payment",
        "cancellation",
      ].includes(column),
  );
  const ledgerColumns =
    presentation === "ledger"
      ? [
          "name",
          "identity",
          "age",
          "gender",
          "phone",
          "payment",
          "slot",
          "roomEntry",
          ...(showRoomExitColumn ? ["roomExit"] : []),
          ...(showCancellationColumn ? ["cancellation"] : []),
          ...["visitType", "source"].filter((column) =>
            visible.includes(column),
          ),
        ]
      : [...visible];
  if (
    !ledgerColumns.includes("payment") &&
    day.rows.some((row) => row.kind === "visit" && row.readiness?.paymentStatus)
  )
    ledgerColumns.push("payment");
  const actions = (row: ReceptionRow) => {
    const canAct =
      !!onAction &&
      row.kind === "visit" &&
      row.lifecycle !== "closed" &&
      !!row.visitId &&
      ["waiting", "in_room", "post_consultation", "cancelled"].includes(
        row.status,
      );
    const inRoom = row.status === "in_room";
    const roomAction = inRoom ? "exit" : "entry";
    const roomLabel = inRoom
      ? lang === "ar"
        ? "خروج من الغرفة"
        : "Exit Room"
      : lang === "ar"
        ? "دخول الغرفة"
        : "Enter Room";
    const actionButton = (item: (typeof visitActions)[number]) => {
      const { action, ar, en, Icon } = item;
      const label = lang === "ar" ? ar : en;
      const blocked =
        action === "cancel"
          ? cancelBlocked
          : action === "edit"
            ? editBlocked
            : "";
      const props = {
        type: "button" as const,
        className: `reception-menu-action${action === "cancel" ? " reception-icon-action-danger" : ""}`,
        "aria-label": label,
        "aria-description": blocked || undefined,
        "data-tooltip": blocked || label,
        disabled:
          !!blocked ||
          receptionAccessPending ||
          (row.status === "cancelled" &&
            action !== "edit" &&
            action !== "refund") ||
          (action === "refund" && !receptionRefundPaid(row)) ||
          (row.status === "post_consultation" && action === "measurements") ||
          (action === "cancel" && row.status !== "waiting") ||
          (action === "unarrive" && row.status !== "waiting"),
        onClick: () => onAction?.(row, action),
      };
      return action === "edit" || action === "cancel" ? (
        <ActionButton key={action} action={action} {...props}>
          <span>{label}</span>
        </ActionButton>
      ) : (
        <button key={action} {...props}>
          <Icon size={18} aria-hidden="true" />
          <span>{label}</span>
        </button>
      );
    };
    // Only booking attendance can be undone; the booking returns to its list.
    const extra = canAct
      ? visitActions.filter(
          ({ action }) =>
            actionPermissions[action] &&
            (action !== "unarrive" ||
              (row.status === "waiting" &&
                row.registrationOrigin === "booking" &&
                !!row.appointmentId)),
        )
      : [];
    return (
      <div className="reception-row-actions">
        {row.status === "cancelled" &&
          row.lifecycle !== "closed" &&
          row.visitId &&
          capabilities.queueManage && (
            <ReceptionVisitRestore
              row={row}
              disabled={reorderFetching || !!reorderError}
              onSaved={onReordered}
            />
          )}
        {canAct &&
          row.status !== "cancelled" &&
          actionPermissions[roomAction] && (
            <button
              type="button"
              className={`reception-icon-action reception-room-action${inRoom ? " reception-room-exit-action" : ""}`}
              aria-label={roomLabel}
              disabled={
                receptionAccessPending ||
                (!inRoom &&
                  // The combined workflow records intake in the room.
                  !canRegisterIntoRoom(actor) &&
                  !(
                    row.readiness?.canEnterRoom ??
                    (row.readiness?.preparationStatus == null ||
                      row.readiness.preparationStatus === "complete")
                  ))
              }
              data-tooltip={roomLabel}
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
        {extra.length > 0 && (
          <ReceptionActionMenu
            label={lang === "ar" ? "مزيد من الإجراءات" : "More Actions"}
          >
            {extra.map(actionButton)}
          </ReceptionActionMenu>
        )}
      </div>
    );
  };
  const table = (rows: ReceptionRow[]) => (
    <ReceptionTableScroll
      lang={lang}
      label={lang === "ar" ? "أعمدة قائمة الانتظار" : "Waiting List Columns"}
      navigationTarget={tableNavigationTarget}
    >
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
                        {fileBadge(row)}
                        {identity(row)}
                        {genderBadge(row)}
                        {phoneBadge(row)}
                        {paymentBadge(row)}
                        {visitTimeBadge(row)}
                        {["in_room", "post_consultation", "cancelled"].includes(
                          row.status,
                        ) && <ReceptionEventTimeBadge row={row} lang={lang} />}
                        {secondaryColumns.map((column) => (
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
                            ? row.cancellationReason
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
                      data-label={labels[column][lang === "ar" ? 0 : 1]}
                      className={
                        column === "name"
                          ? "reception-patient-cell"
                          : column === "slot" || column === "cancellation"
                            ? "reception-time-cell"
                            : ["status", "payment"].includes(column)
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
                                ? row.cancellationReason
                                : undefined
                            }
                          />
                        </>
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
    </ReceptionTableScroll>
  );
  const visits = day.rows.filter((row) => row.kind === "visit");
  return (
    <>
      {reorder.feedback}
      {visits.length ? (
        table(visits)
      ) : (
        <p data-empty-state="true" className="reception-empty">
          {emptyDataText(
            lang === "ar",
            Object.entries(filters).some(
              ([key, value]) =>
                !["status", "sort", "day"].includes(key) &&
                !!value.trim() &&
                value !== "all",
            )
              ? "receptionQueueMatches"
              : filters.status === "waiting"
                ? "receptionWaitingPatients"
                : filters.status === "in_room"
                  ? "receptionRoomPatients"
                  : filters.status === "post_consultation"
                    ? "receptionConsultedVisits"
                    : filters.status === "cancelled"
                      ? "receptionCancelledVisits"
                      : "receptionWorkdayVisits",
          )}
        </p>
      )}
    </>
  );
}

export function QueueCounts({
  day,
  selectedStatus,
  onStatusChange,
  children,
}: {
  day: ReceptionDay | null;
  selectedStatus: string;
  onStatusChange: (status: string) => void;
  children?: ReactNode;
}) {
  const { lang } = useApp();
  return (
    <div
      className="reception-counts reception-queue-counts"
      role="group"
      aria-label={lang === "ar" ? "حالة الانتظار" : "Queue Counts"}
      aria-busy={!day}
    >
      {children}
      {[
        {
          status: "waiting",
          count: day?.counts.waiting,
          label: lang === "ar" ? "منتظر" : "Waiting",
        },
        {
          status: "in_room",
          count: day?.counts.inRoom,
          label: lang === "ar" ? "بالغرفة" : "In Room",
        },
        {
          status: "post_consultation",
          count: day?.counts.postConsultation,
          label: lang === "ar" ? "تم الكشف" : "Consulted",
        },
        {
          status: "cancelled",
          count: day ? (day.counts.cancelled ?? 0) : undefined,
          label: lang === "ar" ? "ملغى" : "Cancelled",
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
