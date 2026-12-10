import { useMemo } from "react";
import { displayLocale } from "../shared/i18n";
import { useApp, useResource } from "../shared/ui";
import { useWorkspaceShellRole } from "../workspaces/active-workspace";
import { messagesScope } from "./messages-access";
import "./messages-badge.css";

export type StaffMessagesSummary = {
  unread: number;
  awaiting: number;
};

function normalizeCount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function useStaffMessagesSummary(enabled = true) {
  const { actor } = useApp();
  const role = useWorkspaceShellRole();
  const active = enabled && actor?.portal === "staff";
  const summary = useResource<StaffMessagesSummary>(
    active ? "/staff/messages/summary" : null,
    "append",
    {
      applicationScope:
        active && actor?.applicationScopesConfigured
          ? messagesScope(role)
          : null,
    },
  );
  const ready =
    active &&
    !summary.error &&
    summary.data !== null &&
    typeof summary.data === "object" &&
    !Array.isArray(summary.data);
  return {
    ready,
    unread: ready ? normalizeCount(summary.data?.unread) : null,
    awaiting: ready ? normalizeCount(summary.data?.awaiting) : null,
  };
}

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

/** Unread and awaiting-reply counts rendered inside the home Messages app card. */
export function MessagesCardCounters({ enabled = true }: { enabled?: boolean }) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const { ready, unread, awaiting } = useStaffMessagesSummary(enabled);
  const format = useMemo(
    () => new Intl.NumberFormat(displayLocale(lang)),
    [lang],
  );
  const items = [
    {
      kind: "unread" as const,
      label: ar ? "غير مقروءة" : "Unread",
      count: unread,
    },
    {
      kind: "awaiting" as const,
      label: ar ? "بانتظار الرد" : "Awaiting",
      count: awaiting,
    },
  ];
  return (
    <span className="home-app-card-counters" data-ready={ready || undefined}>
      {items.map((item) => {
        const active = item.count !== null && item.count > 0;
        return (
          <span
            key={item.kind}
            className="home-app-card-counter"
            data-counter={item.kind}
            data-active={active || undefined}
          >
            <span className="home-app-card-counter-label">{item.label}</span>
            <span className="home-app-card-counter-value" dir="ltr">
              {item.count === null ? "—" : format.format(item.count)}
            </span>
          </span>
        );
      })}
    </span>
  );
}
