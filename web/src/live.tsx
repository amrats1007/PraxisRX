import { useEffect, useRef, useState } from "react";
import { Bell, Check, X } from "lucide-react";
import { api, waitForSessionRotation, type Actor, type Row, list } from "./api";
import { Action, date, Empty, State, useApp, useResource } from "./ui";

import { eventScopes } from "./event-scopes";
export function useLive(
  actor: Actor | null,
  online: boolean,
  onEpochs: (scopes: string[]) => void,
  onClinical: (context: Row) => void,
  onUnauthorized: () => void,
  onSession: (result: Row) => void,
  onAccessChange: () => void,
  clinicalEnabled = true,
) {
  const [live, setLive] = useState(false);
  const callbacks = useRef({
    onEpochs,
    onClinical,
    onUnauthorized,
    onSession,
    onAccessChange,
    clinicalEnabled,
  });
  callbacks.current = {
    onEpochs,
    onClinical,
    onUnauthorized,
    onSession,
    onAccessChange,
    clinicalEnabled,
  };
  useEffect(() => {
    if (!actor || actor.mustChangePassword || !online) {
      setLive(false);
      return;
    }
    let stopped = false;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let coalesce = false;
    let attempt = 0;
    const pending = new Set<string>();
    const room = async (resource?: string) => {
      if (
        !callbacks.current.clinicalEnabled ||
        actor.portal !== "staff" ||
        !actor.permissions.some((p) => p === "*" || p === "clinical.read")
      )
        return;
      try {
        const dashboard = await api("/staff/dashboard");
        if (
          !stopped &&
          callbacks.current.clinicalEnabled &&
          dashboard.room?.visitId &&
          (!resource || dashboard.room.visitId === resource)
        )
          callbacks.current.onClinical({
            patientId: dashboard.room.patientId,
            visitId: dashboard.room.visitId,
            patientName: dashboard.room.patientName,
            newEntry: !!resource,
          });
      } catch {}
    };
    const connect = () => {
      if (stopped || !navigator.onLine) return;
      socket = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/api/v1/" +
          actor.portal +
          "/events",
      );
      socket.onopen = () => {
        if (stopped) return;
        attempt = 0;
        setLive(true);
        void room();
        callbacks.current.onEpochs([
          "notifications",
          "reception",
          "dashboard",
          "visits",
          "appointments",
          "patients",
          "records",
          "tests",
          "tasks",
          "stock",
          "finance",
          "chat",
          "attachments",
          "reports",
          "settings",
          "printing",
          "backup",
          "identity",
        ]);
      };
      socket.onmessage = (message) => {
        let event: Row;
        try {
          event = JSON.parse(message.data);
        } catch {
          return;
        }
        if (
          typeof event.action !== "string" ||
          typeof event.resource !== "string"
        )
          return;
        if (event.action === "session.changed") {
          callbacks.current.onAccessChange();
          void api("/" + actor.portal + "/auth/me")
            .then((result) => {
              if (!stopped) callbacks.current.onSession(result);
            })
            .catch(() => {});
        }
        if (event.action === "binding.revoke")
          callbacks.current.onAccessChange();
        if (actor.portal === "guardian" && event.action.startsWith("policy.")) {
          callbacks.current.onAccessChange();
          void api("/guardian/auth/me")
            .then((result) => {
              if (!stopped) callbacks.current.onSession(result);
            })
            .catch(() => {});
        }
        for (const scope of eventScopes(event.action)) pending.add(scope);
        pending.add("notifications");
        if (event.action === "visit.room_entry") void room(event.resource);
        if (!coalesce) {
          coalesce = true;
          queueMicrotask(() => {
            coalesce = false;
            if (stopped) {
              pending.clear();
              return;
            }
            callbacks.current.onEpochs([...pending]);
            pending.clear();
          });
        }
      };
      socket.onclose = async () => {
        setLive(false);
        if (stopped) return;
        // Password changes rotate the cookie while an existing socket still
        // carries its old token. Recheck the current HTTP session before
        // deciding whether to sign out, including policy-violation closes.
        await waitForSessionRotation();
        if (stopped) return;
        try {
          const result = await api<{
            actor: Actor;
            policiesAcknowledged?: boolean;
          }>("/" + actor.portal + "/auth/me");
          if (!stopped) {
            if (
              result.actor.id !== actor.id ||
              result.actor.mustChangePassword !== actor.mustChangePassword ||
              result.actor.permissions.join("|") !==
                actor.permissions.join("|") ||
              result.actor.workspaceRole !== actor.workspaceRole ||
              (actor.portal === "guardian" &&
                result.policiesAcknowledged === false)
            )
              callbacks.current.onAccessChange();
            callbacks.current.onSession(result);
          }
        } catch (error) {
          if ((error as any).code === "unauthorized") {
            callbacks.current.onUnauthorized();
            return;
          }
        }
        if (!stopped && navigator.onLine)
          retry = setTimeout(
            connect,
            Math.min(30000, 1000 * 2 ** Math.min(attempt++, 5)),
          );
      };
      socket.onerror = () => setLive(false);
    };
    connect();
    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      pending.clear();
      socket?.close(1000, "workspace closed");
      setLive(false);
    };
  }, [
    actor?.id,
    actor?.portal,
    actor?.mustChangePassword,
    actor?.permissions.join("|"),
    actor?.workspaceRole,
    online,
  ]);
  return live;
}
export function Notifications() {
  const { actor, lang } = useApp();
  const [open, setOpen] = useState(false);
  const allowed = !!actor;
  const r = useResource<Row[]>(
    allowed ? "/" + actor!.portal + "/notifications" : null,
  );
  if (!allowed) return null;
  const events = list(r.data).slice().reverse();
  const unread = events.filter((event) => !event.read).length;
  return (
    <div className="notifications">
      <button
        aria-label={lang === "ar" ? "الإشعارات" : "Notifications"}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Bell size={18} />
        {unread > 0 && <span className="notification-count">{unread}</span>}
      </button>
      {open && (
        <section className="notification-panel">
          <div className="card-title">
            <h2>{lang === "ar" ? "الإشعارات" : "Notifications"}</h2>
            <button
              onClick={() => setOpen(false)}
              aria-label={
                lang === "ar" ? "إغلاق الإشعارات" : "Close notifications"
              }
            >
              <X size={15} />
            </button>
          </div>
          <State resource={r}>
            {events.length ? (
              events.map((event) => (
                <article key={event.id} className={event.read ? "read" : ""}>
                  <div>
                    <strong>{eventTitle(event.action, lang)}</strong>
                    <small>{date(event.createdAt, lang)}</small>
                  </div>
                  {!event.read && (
                    <Action
                      path={
                        "/" +
                        actor!.portal +
                        "/notifications/" +
                        event.id +
                        "/read"
                      }
                    >
                      <Check size={15} />
                      {lang === "ar" ? "تمت القراءة" : "Mark read"}
                    </Action>
                  )}
                </article>
              ))
            ) : (
              <Empty />
            )}
          </State>
        </section>
      )}
    </div>
  );
}
function eventTitle(action: string, lang: string) {
  const specific: Row = {
    "application.close": ["غلق تطبيق", "Application closed"],
    "application.open": ["فتح تطبيق", "Application opened"],
    "visit.room_entry": [
      "دخول طفل إلى الغرفة",
      "Child entered the consultation room",
    ],
    "visit.room_exit": [
      "خروج طفل من الغرفة",
      "Child left the consultation room",
    ],
    "visit.arrive": ["تسجيل حضور طفل", "Child attendance registered"],
    "visit.finalize": ["انتهت الزيارة سريرياً", "Visit clinically finalized"],
    "task.complete": ["تحديث مهمة المساعد", "Assistant task updated"],
    "record.sign": ["توقيع سجل طبي", "Medical record signed"],
    "test.review": ["مراجعة نتيجة فحص", "Test result reviewed"],
    "payment.cash": ["تسجيل إيصال نقدي", "Cash receipt recorded"],
    "refund.execute": ["تنفيذ استرداد", "Refund executed"],
  };
  if (specific[action]) return specific[action][lang === "ar" ? 0 : 1];
  const family = action.split(".")[0];
  const names: Row = {
    visit: ["تحديث زيارة", "Visit updated"],
    appointment: ["تحديث موعد", "Appointment updated"],
    record: ["تحديث سجل طبي", "Medical record updated"],
    test: ["تحديث فحص", "Test updated"],
    task: ["تحديث مهمة", "Task updated"],
    chat: ["رسالة أو محادثة جديدة", "New conversation activity"],
    message: ["رسالة جديدة", "New message"],
    payment: ["تحديث دفع", "Payment updated"],
    transfer: ["تحديث تحويل", "Transfer updated"],
    refund: ["تحديث استرداد", "Refund updated"],
    patient: ["تحديث ملف طفل", "Patient updated"],
    child: ["طلب تسجيل طفل", "Child registration request"],
    binding: ["تحديث ربط ولي الأمر", "Guardian binding updated"],
    stock: ["تحديث المخزون", "Inventory updated"],
    backup: ["تحديث النسخ الاحتياطي", "Backup updated"],
  };
  return (
    names[family]?.[lang === "ar" ? 0 : 1] ||
    (lang === "ar" ? "تحديث في العيادة" : "Clinic update")
  );
}
