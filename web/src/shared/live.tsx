import { useEffect, useRef, useState } from "react";
import {
  backgroundRead,
  waitForSessionRotation,
  type Actor,
  type Row,
} from "./api";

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
    let coalesce: ReturnType<typeof setTimeout> | undefined;
    let pendingRoom: string | undefined;
    let roomSequence = 0;
    let sessionSequence = 0;
    let attempt = 0;
    const pending = new Set<string>();
    const room = async (resource?: string) => {
      const sequence = ++roomSequence;
      if (
        !callbacks.current.clinicalEnabled ||
        actor.portal !== "staff" ||
        !actor.permissions.some((p) => p === "*" || p === "clinical.read")
      )
        return;
      try {
        const dashboard = await backgroundRead("/staff/dashboard?view=workday");
        if (
          !stopped &&
          sequence === roomSequence &&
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
      if (stopped) return;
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
        window.dispatchEvent(
          new CustomEvent("praxisrx-live-connected", {
            detail: { userId: actor.id, portal: actor.portal },
          }),
        );
        void room();
        callbacks.current.onEpochs([
          "holiday-availability",
          "notifications",
          "reception",
          "dashboard",
          "visits",
          "appointments",
          "patients",
          "records",
          "tests",
          "external-results",
          "finance",
          "attachments",
          "reports",
          "settings",
          "printing",
          "backup",
          "identity",
          "messages",
          "message-avatars",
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
        if (event.action.startsWith("conversation.")) {
          // Chat views react to typing and receipts without a full refresh.
          window.dispatchEvent(
            new CustomEvent("praxisrx-conversation", { detail: event }),
          );
          if (event.action === "conversation.typing") return;
        }
        const accessChanged = event.action === "session.changed";
        const workflowChanged =
          actor.portal === "staff" && event.action === "workflow.mode.changed";
        if (accessChanged || workflowChanged) {
          if (accessChanged) callbacks.current.onAccessChange();
          const sequence = ++sessionSequence;
          void backgroundRead("/" + actor.portal + "/auth/me")
            .then((result) => {
              if (!stopped && sequence === sessionSequence)
                callbacks.current.onSession(result);
            })
            .catch(() => {});
        }
        if (event.action === "binding.revoke")
          callbacks.current.onAccessChange();
        if (actor.portal === "guardian" && event.action.startsWith("policy.")) {
          callbacks.current.onAccessChange();
          void backgroundRead("/guardian/auth/me")
            .then((result) => {
              if (!stopped) callbacks.current.onSession(result);
            })
            .catch(() => {});
        }
        for (const scope of eventScopes(event.action)) pending.add(scope);
        pending.add("notifications");
        if (event.action === "visit.room_entry") pendingRoom = event.resource;
        if (coalesce === undefined) {
          // WebSocket frames are separate tasks: a microtask does not batch a
          // burst. Flush at a fixed deadline so continuous traffic cannot starve.
          coalesce = setTimeout(() => {
            coalesce = undefined;
            if (stopped) {
              pending.clear();
              return;
            }
            callbacks.current.onEpochs([...pending]);
            pending.clear();
            if (pendingRoom !== undefined) {
              const resource = pendingRoom;
              pendingRoom = undefined;
              void room(resource);
            }
          }, 40);
        }
      };
      socket.onclose = async () => {
        sessionSequence++;
        setLive(false);
        if (stopped) return;
        window.dispatchEvent(
          new CustomEvent("praxisrx-live-disconnected", {
            detail: { userId: actor.id, portal: actor.portal },
          }),
        );
        // Password changes rotate the cookie while an existing socket still
        // carries its old token. Recheck the current HTTP session before
        // deciding whether to sign out, including policy-violation closes.
        await waitForSessionRotation();
        if (stopped) return;
        try {
          const result = await backgroundRead<{
            actor: Actor;
            policiesAcknowledged?: boolean;
          }>("/" + actor.portal + "/auth/me");
          if (!stopped) {
            if (
              result.actor.id !== actor.id ||
              result.actor.mustChangePassword !== actor.mustChangePassword ||
              result.actor.permissions.join("|") !==
                actor.permissions.join("|") ||
              JSON.stringify(result.actor.applicationLevels) !==
                JSON.stringify(actor.applicationLevels) ||
              JSON.stringify(result.actor.applicationScopes) !==
                JSON.stringify(actor.applicationScopes) ||
              result.actor.applicationScopesConfigured !==
                actor.applicationScopesConfigured ||
              JSON.stringify(result.actor.applicationBaseLevels) !==
                JSON.stringify(actor.applicationBaseLevels) ||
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
        if (!stopped)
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
      if (coalesce !== undefined) clearTimeout(coalesce);
      pending.clear();
      socket?.close(1000, "workspace closed");
      setLive(false);
    };
  }, [
    actor?.id,
    actor?.portal,
    actor?.mustChangePassword,
    actor?.permissions.join("|"),
    JSON.stringify(actor?.applicationLevels),
    actor?.workspaceRole,
    online,
  ]);
  return live;
}
export { Notifications } from "../notifications/notification-centre";
