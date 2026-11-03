import { useEffect } from "react";
import { type Row } from "./api";
import { useApp, useResource } from "./ui";

export function ChatUnreadBadge({
  applicationScope,
}: {
  applicationScope: string | null;
}) {
  const { actor, lang } = useApp();
  const summary = useResource<Row>(
    actor ? `/${actor.portal}/chat/summary` : null,
    "append",
    { applicationScope },
  );
  const reload = summary.reload;
  useEffect(() => {
    const read = (event: Event) => {
      const identity = (event as CustomEvent<Row>).detail;
      if (
        (!identity?.userId || identity.userId === actor?.id) &&
        (!identity?.portal || identity.portal === actor?.portal)
      )
        reload();
    };
    window.addEventListener("praxisrx-chat-read", read);
    return () => window.removeEventListener("praxisrx-chat-read", read);
  }, [actor?.id, actor?.portal, reload]);
  const count = Number(summary.data?.unreadCount);
  if (summary.error || !Number.isSafeInteger(count) || count <= 0) return null;
  return (
    <span
      className="chat-unread-badge"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-label={
        lang === "ar" ? `${count} رسالة غير مقروءة` : `${count} unread messages`
      }
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
