import { useOperationFeedback } from "./operation-feedback";
import { ActionButton } from "./action-button";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, Check, CheckCheck } from "lucide-react";
import { api } from "./api";
import { date, Empty, State, useApp, useResource } from "./ui";
import {
  normalizeNotificationFeed,
  notificationTitle,
} from "./notification-model";
import { NotificationPresentation } from "./notification-presentation";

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
  const [cursors, setCursors] = useState([""]);
  const [busy, setBusy] = useState("");
  const [error, setError, reportError, inlineError] = useOperationFeedback();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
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
  const events = feed.items.filter((event) => event.delivery.bell);
  const close = () => {
    setOpen(false);
    setCursors([""]);
    setError("");
  };

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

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
          aria-expanded={open}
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
        {open && (
          <section
            className="notification-panel"
            id="notification-panel"
            aria-labelledby="notification-panel-title"
          >
            <div className="card-title">
              <h2 id="notification-panel-title">
                {ar ? "الإشعارات" : "Notifications"}
              </h2>
              <ActionButton
                action="close"
                iconOnly
                type="button"
                onClick={() => {
                  close();
                  trigger.current?.focus();
                }}
                aria-label={ar ? "إغلاق الإشعارات" : "Close notifications"}
              ></ActionButton>
            </div>
            <div className="notification-panel-actions">
              <span>
                {ar ? "غير المقروءة:" : "Unread:"} {head.unread}
              </span>
              <button
                type="button"
                disabled={!head.unread || !!busy || !online}
                onClick={() => void markRead()}
              >
                <CheckCheck size={16} aria-hidden="true" />
                {ar ? "قراءة الكل" : "Mark all read"}
              </button>
            </div>
            {inlineError && (
              <p className="notification-inline-error" role="alert">
                {inlineError}
              </p>
            )}
            <State
              resource={{
                loading: resource.loading,
                error: resource.error,
                reload: resource.reload,
              }}
            >
              {events.length ? (
                events.map((event) => (
                  <article key={event.id} className={event.read ? "read" : ""}>
                    <div>
                      <strong>{notificationTitle(event, lang)}</strong>
                      <small>{date(event.createdAt, lang)}</small>
                    </div>
                    {!event.read && (
                      <button
                        type="button"
                        disabled={!!busy || !online}
                        onClick={() => void markRead(event.id)}
                      >
                        <Check size={15} aria-hidden="true" />
                        {ar ? "تمت القراءة" : "Mark read"}
                      </button>
                    )}
                  </article>
                ))
              ) : (
                <Empty context="notificationFeed" />
              )}
              {(cursors.length > 1 || feed.hasMore) && (
                <div className="notification-pagination">
                  <button
                    type="button"
                    disabled={
                      cursors.length < 2 || resource.fetching || !online
                    }
                    onClick={() => setCursors((values) => values.slice(0, -1))}
                  >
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
                  </button>
                </div>
              )}
            </State>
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
