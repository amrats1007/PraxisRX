import { useApp, useResource } from "../shared/ui";
import { useWorkspaceShellRole } from "../workspaces/active-workspace";
import { messagesScope } from "./messages-access";
import "./messages-badge.css";

/** Unread guardian-message count shown beside the Messages navigation item. */
export function MessagesNavBadge() {
  const { actor, lang } = useApp();
  const role = useWorkspaceShellRole();
  const guardian = actor?.portal === "guardian";
  const summary = useResource<{ unread: number }>(
    guardian ? "/guardian/messages/summary" : "/staff/messages/summary",
    "append",
    {
      applicationScope:
        !guardian && actor?.applicationScopesConfigured
          ? messagesScope(role)
          : null,
    },
  );
  const count = summary.data?.unread || 0;
  if (!count) return null;
  return (
    <span
      className="nav-message-badge"
      aria-label={
        lang === "ar"
          ? `${count} ${guardian ? "رسائل غير مقروءة" : "محادثات غير مقروءة"}`
          : `${count} unread`
      }
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
