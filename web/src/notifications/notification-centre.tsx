import { useOperationFeedback } from "../shared/operation-feedback";
import { ActionButton } from "../shared/action-button";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  BellOff,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FlaskConical,
  MessageSquare,
  Settings2,
  UsersRound,
  WalletCards,
} from "lucide-react";
import { api } from "../shared/api";
import { Empty, State, useApp, useResource } from "../shared/ui";
import { LocalizedDateTime } from "../shared/localized-date-time";
import { fileDate } from "../patients/patient-file-date";
import {
  normalizeNotificationFeed,
  notificationTitle,
} from "./notification-model";
import { NotificationPresentation } from "./notification-presentation";
import "./notification-centre.css";

const kindIcons: Record<string, typeof Bell> = {
  "staff.booking_requests": CalendarDays,
  "staff.refund_requests": WalletCards,
  "staff.refund_outcomes": WalletCards,
  "staff.guardian_results": FlaskConical,
  "staff.guardian_messages": MessageSquare,
  "guardian.appointments": CalendarDays,
  "guardian.results": FlaskConical,
  "guardian.records": ClipboardList,
  "guardian.refunds": WalletCards,
  "guardian.messages": MessageSquare,
};

function notificationIcon(action: string, kind?: string) {
  if (kind && kindIcons[kind]) return kindIcons[kind];
  if (/^(clinic|settings?|application|holiday|policy)\./.test(action))
    return Settings2;
  if (/^(test|result|external)[._]/.test(action)) return FlaskConical;
  if (/^(patient|child|binding)\./.test(action)) return UsersRound;
  if (/^appointment\./.test(action)) return CalendarDays;
  if (/^(payment|refund|charge|transfer)\./.test(action)) return WalletCards;
  if (/^(visit|record)\./.test(action)) return ClipboardList;
  return Bell;
}

export function Notifications() {
  const { actor, accessRevision } = useApp();
  return actor ? (
    <NotificationCentre key={`${actor.portal}:${actor.id}:${accessRevision}`} />
  ) : null;
}

function NotificationCentre() {
  const { actor, lang, online } = useApp();
  const ar = lang === "ar";
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [cursors, setCursors] = useState([""]);
  const [busy, setBusy] = useState("");
  const [error, setError, reportError, inlineError] = useOperationFeedback();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const path = `/${actor!.portal}/notifications`;
  const latest = useResource<unknown>(`${path}?limit=40`);
  const before = cursors[cursors.length - 1];
  const older = useResource<unknown>(
    open
      ? `${path}?limit=40&channel=bell${before ? `&before=${encodeURIComponent(before)}` : ""}`
      : null,
  );
  const head = useMemo(
    () => normalizeNotificationFeed(latest.error ? null : latest.data),
    [latest.data, latest.error],
  );
  const oldPage = useMemo(
    () => normalizeNotificationFeed(older.data),
    [older.data],
  );
  const feed = oldPage;
  const resource = older;
  const visible = open && ready;
  useLayoutEffect(() => {
    // Commit the heading and first page together, including empty/error states.
    // Once open, background refreshes and pagination keep the panel mounted.
    if (open && !older.loading && !older.fetching && !latest.loading)
      setReady(true);
  }, [open, older.loading, older.fetching, latest.loading]);
  const events = feed.items.filter((event) => event.delivery.bell);
  const today = fileDate(feed.serverNow || new Date().toISOString(), lang);
  const groups = new Map<string, typeof events>();
  for (const event of events) {
    const day = fileDate(event.createdAt, lang);
    const items = groups.get(day) || [];
    items.push(event);
    groups.set(day, items);
  }
  const PreviousIcon = ar ? ChevronRight : ChevronLeft;
  const NextIcon = ar ? ChevronLeft : ChevronRight;
  const close = () => {
    setOpen(false);
    setReady(false);
    setCursors([""]);
    setError("");
  };

  useLayoutEffect(() => {
    if (visible) closeButton.current?.focus({ preventScroll: true });
  }, [visible]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (container.current?.contains(event.target as Node)) return;
      // Shared tooltips are portaled into the body. Their associated controls
      // still belong to this nonmodal panel when the hint receives focus/input.
      const tooltip =
        event.target instanceof Element
          ? event.target.closest('[role="tooltip"]')
          : null;
      if (
        tooltip?.id &&
        Array.from(
          container.current?.querySelectorAll("[aria-describedby]") || [],
        ).some((anchor) =>
          anchor
            .getAttribute("aria-describedby")
            ?.split(/\s+/)
            .includes(tooltip.id),
        )
      )
        return;
      close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, visible]);
  useEffect(() => {
    list.current?.scrollTo({ top: 0 });
  }, [before, visible]);

  const markRead = async (id?: string) => {
    if (busy || !online) return;
    setBusy(id || "all");
    setError("");
    try {
      await api(
        id ? `${path}/${encodeURIComponent(id)}/read` : `${path}/read-all`,
        "POST",
        {},
      );
      latest.reload();
      older.reload();
    } catch (failure) {
      reportError(failure);
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <div className="notifications" ref={container}>
        <button
          type="button"
          ref={trigger}
          aria-label={ar ? "الإشعارات" : "Notifications"}
          aria-expanded={visible}
          aria-busy={(open && !ready) || undefined}
          aria-haspopup="dialog"
          aria-controls="notification-panel"
          onClick={() => (open ? close() : setOpen(true))}
        >
          <Bell size={18} aria-hidden="true" />
          {head.unread > 0 && (
            <span className="notification-count">
              {head.unread > 999 ? "999+" : head.unread}
            </span>
          )}
        </button>
        {visible && (
          <section
            className="notification-panel"
            id="notification-panel"
            role="dialog"
            aria-modal="false"
            aria-labelledby="notification-panel-title"
          >
            <div className="notification-panel-heading">
              <span className="notification-heading-icon">
                <Bell size={22} aria-hidden="true" />
              </span>
              <h2 id="notification-panel-title">
                {ar ? "الإشعارات" : "Notifications"}
              </h2>
              <ActionButton
                action="close"
                iconOnly
                type="button"
                ref={closeButton}
                className="notification-close"
                onClick={() => {
                  close();
                  trigger.current?.focus();
                }}
                aria-label={ar ? "إغلاق الإشعارات" : "Close Notifications"}
              ></ActionButton>
            </div>
            <div className="notification-panel-actions">
              <span className="notification-unread-total" aria-live="polite">
                <b>{head.unread}</b>
                {ar ? "غير مقروءة" : "unread"}
              </span>
              <ActionButton
                action="confirm"
                icon={<CheckCheck size={16} aria-hidden="true" />}
                busy={busy === "all"}
                className="notification-read-all"
                type="button"
                disabled={!head.unread || !!busy || !online}
                onClick={() => void markRead()}
              >
                {ar ? "قراءة الكل" : "Mark All as Read"}
              </ActionButton>
            </div>
            {inlineError && (
              <p className="notification-inline-error" role="alert">
                {inlineError}
              </p>
            )}
            <div
              className="notification-list-viewport"
              ref={list}
              role="region"
              tabIndex={0}
              aria-label={ar ? "قائمة الإشعارات" : "Notification List"}
            >
              <State
                resource={{
                  loading: resource.loading,
                  error: resource.error,
                  errorCode: resource.errorCode,
                  reload: resource.reload,
                }}
              >
                {events.length ? (
                  [...groups].map(([day, items]) => (
                    <section
                      className="notification-date-group"
                      key={day}
                      aria-label={day}
                    >
                      <h3 className="notification-date-heading">
                        {day === today ? (
                          ar ? (
                            "اليوم"
                          ) : (
                            "Today"
                          )
                        ) : (
                          <bdi dir="ltr">{day}</bdi>
                        )}
                      </h3>
                      {items.map((event) => {
                        const title = notificationTitle(event, lang);
                        const Icon = notificationIcon(event.action, event.kind);
                        const readLabel = `${ar ? "تحديد كمقروء" : "Mark as Read"}: ${title}`;
                        return (
                          <article
                            key={event.id}
                            className="notification-item"
                            data-read={event.read}
                            aria-label={title}
                          >
                            <span className="notification-item-icon">
                              <Icon size={18} aria-hidden="true" />
                            </span>
                            <div className="notification-item-content">
                              <strong>{title}</strong>
                              <div className="notification-item-meta">
                                <LocalizedDateTime
                                  value={event.createdAt}
                                  lang={lang}
                                />
                                <span className="notification-read-state">
                                  {event.read ? (
                                    <CheckCheck size={12} aria-hidden="true" />
                                  ) : (
                                    <span
                                      className="notification-unread-dot"
                                      aria-hidden="true"
                                    />
                                  )}
                                  {event.read
                                    ? ar
                                      ? "مقروء"
                                      : "Read"
                                    : ar
                                      ? "جديد"
                                      : "New"}
                                </span>
                              </div>
                            </div>
                            {!event.read && (
                              <ActionButton
                                action="confirm"
                                iconOnly
                                icon={<Check size={16} aria-hidden="true" />}
                                type="button"
                                className="notification-mark-read"
                                aria-label={readLabel}
                                data-tooltip={readLabel}
                                busy={busy === event.id}
                                disabled={!!busy || !online}
                                onClick={() => void markRead(event.id)}
                              />
                            )}
                          </article>
                        );
                      })}
                    </section>
                  ))
                ) : (
                  <div className="notification-empty">
                    <BellOff size={30} aria-hidden="true" />
                    <Empty context="notificationFeed" />
                  </div>
                )}
              </State>
            </div>
            {(cursors.length > 1 || feed.hasMore) && (
              <nav
                className="notification-pagination"
                aria-label={ar ? "صفحات الإشعارات" : "Notification Pages"}
              >
                <button
                  type="button"
                  disabled={cursors.length < 2 || resource.fetching || !online}
                  onClick={() => setCursors((values) => values.slice(0, -1))}
                >
                  <PreviousIcon size={15} aria-hidden="true" />
                  {ar ? "الأحدث" : "Newer"}
                </button>
                <span>
                  {ar ? "صفحة" : "Page"} {cursors.length}
                </span>
                <button
                  type="button"
                  disabled={
                    !feed.hasMore ||
                    !feed.nextBefore ||
                    resource.fetching ||
                    !online
                  }
                  onClick={() =>
                    setCursors((values) => [...values, feed.nextBefore])
                  }
                >
                  {ar ? "الأقدم" : "Older"}
                  <NextIcon size={15} aria-hidden="true" />
                </button>
              </nav>
            )}
          </section>
        )}
      </div>
      <NotificationPresentation
        feed={head}
        ready={latest.data !== null && !latest.fetching && !latest.error}
      />
    </>
  );
}
