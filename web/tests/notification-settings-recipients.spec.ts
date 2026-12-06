import { expect, test } from "@playwright/test";
import { loadNotificationRecipientLabels } from "../src/notifications/notification-settings-recipients";

for (const count of [31, 101, 2000])
  test(`selected-account hydration resolves all ${count} safe labels with explicit bounded lookup pages`, async () => {
    const ids = Array.from(
      { length: count },
      (_, index) => `account-${index + 1}`,
    );
    const requests: { ids: string[]; limit: number; offset: number }[] = [];
    const labels = await loadNotificationRecipientLabels(ids, async (path) => {
      const query = new URL(path, "http://clinic").searchParams;
      const selected = query.get("ids")!.split(",");
      const limit = Number(query.get("limit") || 30),
        offset = Number(query.get("offset") || 0);
      requests.push({ ids: selected, limit, offset });
      if (selected.length > 100)
        throw new Error("Too many selected account IDs");
      return {
        items: selected.slice(offset, offset + limit).map((id) => ({
          id,
          name: `Safe display ${id.slice(8)}`,
          username: `safe-${id.slice(8)}`,
          portal: "staff",
        })),
        hasMore: selected.length > offset + limit,
      };
    });
    expect(labels).toHaveLength(count);
    expect(labels.at(-1)).toMatchObject({
      id: `account-${count}`,
      name: `Safe display ${count}`,
      username: `safe-${count}`,
    });
    expect(requests).toHaveLength(Math.ceil(count / 100));
    expect(
      requests.every(
        (request) =>
          request.ids.length <= 100 &&
          request.limit === 100 &&
          request.offset === 0,
      ),
    ).toBe(true);
  });

test("selected-account hydration cannot publish partial labels after an access failure", async () => {
  let requests = 0;
  await expect(
    loadNotificationRecipientLabels(
      Array.from({ length: 101 }, (_, i) => `account-${i + 1}`),
      async () => {
        requests++;
        if (requests === 2) throw new Error("Access revoked");
        return {
          items: [
            {
              id: "account-1",
              name: "Previously authorized",
              username: "safe",
              portal: "staff",
            },
          ],
        };
      },
    ),
  ).rejects.toThrow("Access revoked");
  expect(requests).toBe(2);
});

test("cancelled account hydration rejects completed stale reads and stops remaining batches", async () => {
  const controller = new AbortController();
  let requests = 0;
  await expect(
    loadNotificationRecipientLabels(
      Array.from({ length: 101 }, (_, i) => `account-${i + 1}`),
      async () => {
        requests++;
        controller.abort();
        return {
          items: [
            {
              id: "account-1",
              name: "Stale display",
              username: "safe",
              portal: "staff",
            },
          ],
        };
      },
      controller.signal,
    ),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(requests).toBe(1);
});
