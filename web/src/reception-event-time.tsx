import { fileDate } from "./patient-file-date";
import { CalendarX2, DoorOpen, LogOut } from "lucide-react";
import { displayLocale, type Lang } from "./i18n";
import { ReceptionFact } from "./reception-record";

export function ReceptionEventTimeBadge({
  row,
  lang,
  eventType,
  hideEntry = false,
  hideCancellation = false,
}: {
  row: {
    status?: string;
    operatingStatus?: string;
    roomEnteredAt?: string;
    roomExitedAt?: string;
    cancelledAt?: string;
  };
  lang: Lang;
  eventType?: "entry" | "exit" | "cancellation";
  hideEntry?: boolean;
  hideCancellation?: boolean;
}) {
  const ar = lang === "ar";
  const status =
    eventType === "entry"
      ? "in_room"
      : eventType === "exit"
        ? "post_consultation"
        : eventType === "cancellation"
          ? "cancelled"
          : row.operatingStatus || row.status;
  if (hideEntry && status === "in_room") return null;
  if (hideCancellation && status === "cancelled") return null;
  const event =
    status === "in_room"
      ? {
          kind: "entry",
          at: row.roomEnteredAt,
          label: ar ? "وقت دخول الغرفة" : "Room entry time",
          Icon: DoorOpen,
        }
      : status === "post_consultation"
        ? {
            kind: "exit",
            at: row.roomExitedAt,
            label: ar ? "وقت الخروج من الغرفة" : "Room exit time",
            Icon: LogOut,
          }
        : status === "cancelled"
          ? {
              kind: "cancellation",
              at: row.cancelledAt,
              label: ar ? "وقت الالغاء" : "Cancellation time",
              Icon: CalendarX2,
            }
          : null;
  if (!event) return null;
  const valid = !!event.at && Number.isFinite(Date.parse(event.at));
  const timestamp = valid ? new Date(event.at!) : null;
  const fullTime = timestamp
    ? new Intl.DateTimeFormat(displayLocale(lang), {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Africa/Cairo",
      }).format(timestamp)
    : ar
      ? "غير مسجل"
      : "Not recorded";
  return (
    <ReceptionFact
      className={`reception-event-time-badge reception-event-time-${event.kind}`}
      Icon={event.Icon}
      title={`${event.label}: ${fullTime}`}
    >
      {timestamp ? (
        <time dateTime={event.at}>
          <bdi dir="ltr">{fileDate(event.at!, lang)}</bdi>
          {" · "}
          <bdi>
            {new Intl.DateTimeFormat(displayLocale(lang), {
              hour: "2-digit",
              minute: "2-digit",
              timeZone: "Africa/Cairo",
            }).format(timestamp)}
          </bdi>
        </time>
      ) : (
        "—"
      )}
    </ReceptionFact>
  );
}
