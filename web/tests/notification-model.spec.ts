import { expect, test } from "@playwright/test";
import {
  normalizeNotificationFeed,
  notificationTitle,
  presentationCandidates,
} from "../src/notifications/notification-model";

const now = "2026-10-23T12:00:00Z";
const event = (
  seq: number,
  delivery = { bell: true, popup: true, sound: true },
) => ({
  id: `notification-${seq}`,
  seq,
  action: "visit.room_entry",
  resource: "safe-resource",
  createdAt: now,
  read: false,
  delivery,
});
const feed = (items = [event(2)]) =>
  normalizeNotificationFeed({
    items,
    unread: 12,
    latestSeq: 20,
    serverNow: now,
    presentation: {
      durationSeconds: 6,
      volume: 0.35,
      quiet: false,
      muted: false,
    },
  });

test("the notification kind is kept when the server names one", () => {
  const value = normalizeNotificationFeed({
    items: [
      { ...event(2), kind: "staff.booking_requests" },
      { ...event(1), kind: 7 },
    ],
  });
  expect(value.items.map((item) => item.kind)).toEqual([
    "staff.booking_requests",
    undefined,
  ]);
});

test("legacy array feeds stay bell-only and server titles remain authoritative", () => {
  const value = normalizeNotificationFeed([
    { ...event(1), delivery: undefined, titleAr: "عنوان الخادم" },
  ]);
  expect(value.items[0].delivery).toEqual({
    bell: true,
    popup: false,
    sound: false,
  });
  expect(value.unread).toBe(1);
  expect(notificationTitle(value.items[0], "ar")).toBe("عنوان الخادم");
  expect(presentationCandidates(value, 0)).toEqual([]);
});

test("initial feed and muted or quiet updates never create transient alerts", () => {
  expect(presentationCandidates(feed(), null)).toEqual([]);
  for (const property of ["quiet", "muted"] as const) {
    const value = feed();
    value.presentation[property] = true;
    expect(presentationCandidates(value, 1)).toEqual([]);
  }
});

test("new popup-only and sound-only deliveries are independent of bell", () => {
  const value = feed([
    event(4, { bell: false, popup: false, sound: true }),
    event(3, { bell: false, popup: true, sound: false }),
    event(2, { bell: true, popup: false, sound: false }),
    event(1),
  ]);
  expect(presentationCandidates(value, 1).map((item) => item.seq)).toEqual([
    3, 4,
  ]);
});

test("replayed/read/stale/future events do not play and bursts are bounded", () => {
  const value = feed([
    ...[9, 8, 7, 6, 5, 4].map((seq) => event(seq)),
    { ...event(10), read: true },
    { ...event(11), createdAt: "2026-10-23T11:50:00Z" },
    { ...event(12), createdAt: "2026-10-24T12:00:00Z" },
    event(3),
  ]);
  expect(presentationCandidates(value, 3).map((item) => item.seq)).toEqual([
    7, 8, 9,
  ]);
});

test("malformed metadata is normalized safely without inventing transient channels", () => {
  const value = normalizeNotificationFeed({
    items: [null, {}, event(3), { ...event(3), id: "notification-3" }],
    unread: -12,
    latestSeq: "invalid",
    presentation: { durationSeconds: 900, volume: -1 },
  });
  expect(value.items).toHaveLength(1);
  expect(value.latestSeq).toBe(3);
  expect(value.unread).toBe(1);
  expect(value.presentation.durationSeconds).toBe(30);
  expect(value.presentation.volume).toBe(0);
  expect(presentationCandidates(value, 0)).toEqual([]);
});
