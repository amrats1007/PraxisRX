import type { NotificationRecipient } from "./notification-settings-model";

type RecipientPage = { items: NotificationRecipient[]; hasMore?: boolean };

/** Hydrate selected policy accounts without the search endpoint's default page cap. */
export async function loadNotificationRecipientLabels(
  accountIds: string[],
  read: (path: string) => Promise<RecipientPage>,
  signal?: AbortSignal,
) {
  const unique = [...new Set(accountIds.filter(Boolean))];
  const allowed = new Set(unique);
  const labels = new Map<string, NotificationRecipient>();
  const checkAccess = () => {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  };
  for (let offset = 0; offset < unique.length; offset += 100) {
    checkAccess();
    const query = new URLSearchParams({
      ids: unique.slice(offset, offset + 100).join(","),
      offset: "0",
      limit: "100",
    });
    const page = await read(`/staff/notification-settings/recipients?${query}`);
    checkAccess();
    for (const item of page.items)
      if (allowed.has(item.id)) labels.set(item.id, item);
  }
  return [...labels.values()];
}
