export type NotificationChannels = {
  bell: boolean;
  popup: boolean;
  sound: boolean;
};
export type NotificationItem = {
  id: string;
  seq: number;
  action: string;
  resource: string;
  createdAt: string;
  read: boolean;
  titleAr?: string;
  titleEn?: string;
  delivery: NotificationChannels;
  policyVersion?: number;
};
export type NotificationFeed = {
  items: NotificationItem[];
  hasMore: boolean;
  nextBefore: string;
  unread: number;
  latestSeq: number;
  serverNow: string;
  presentation: {
    durationSeconds: number;
    volume: number;
    quiet: boolean;
    muted: boolean;
  };
};
const object = (value: unknown): Record<string, any> =>
  value && typeof value === "object" ? (value as Record<string, any>) : {};
const finite = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

export function normalizeNotificationFeed(value: unknown): NotificationFeed {
  const raw = object(value);
  const legacy = Array.isArray(value);
  const source = legacy ? value : Array.isArray(raw.items) ? raw.items : [];
  const seen = new Set<string>();
  const items: NotificationItem[] = [];
  for (const row of source) {
    const item = object(row);
    if (
      typeof item.id !== "string" ||
      !item.id ||
      typeof item.action !== "string" ||
      seen.has(item.id)
    )
      continue;
    seen.add(item.id);
    const delivery = object(item.delivery);
    items.push({
      id: item.id,
      seq: Math.max(0, finite(item.seq, 0)),
      action: item.action,
      resource: typeof item.resource === "string" ? item.resource : "",
      createdAt: typeof item.createdAt === "string" ? item.createdAt : "",
      read: item.read === true,
      titleAr: typeof item.titleAr === "string" ? item.titleAr : undefined,
      titleEn: typeof item.titleEn === "string" ? item.titleEn : undefined,
      policyVersion: finite(item.policyVersion, 0),
      delivery: {
        bell: legacy && !item.delivery ? true : delivery.bell === true,
        popup: delivery.popup === true,
        sound: delivery.sound === true,
      },
    });
  }
  items.sort((a, b) => b.seq - a.seq || b.createdAt.localeCompare(a.createdAt));
  const presentation = object(raw.presentation);
  const countedUnread = items.filter(
    (item) => item.delivery.bell && !item.read,
  ).length;
  const unread = finite(raw.unread, countedUnread);
  return {
    items,
    hasMore: raw.hasMore === true,
    nextBefore: raw.nextBefore == null ? "" : String(raw.nextBefore),
    unread: unread >= 0 ? unread : countedUnread,
    latestSeq: Math.max(
      0,
      finite(raw.latestSeq, 0),
      ...items.map((item) => item.seq),
    ),
    serverNow: typeof raw.serverNow === "string" ? raw.serverNow : "",
    presentation: {
      durationSeconds: Math.max(
        3,
        Math.min(30, finite(presentation.durationSeconds, 6)),
      ),
      volume: Math.max(0, Math.min(1, finite(presentation.volume, 0.35))),
      quiet: presentation.quiet === true,
      muted: presentation.muted === true,
    },
  };
}

export function presentationCandidates(
  feed: NotificationFeed,
  previousSeq: number | null,
) {
  if (
    previousSeq === null ||
    feed.presentation.quiet ||
    feed.presentation.muted
  )
    return [];
  const now = Date.parse(feed.serverNow);
  if (!Number.isFinite(now)) return [];
  return feed.items
    .filter((item) => {
      const age = now - Date.parse(item.createdAt);
      return (
        item.seq > previousSeq &&
        !item.read &&
        (item.delivery.popup || item.delivery.sound) &&
        Number.isFinite(age) &&
        age >= 0 &&
        age <= 90_000
      );
    })
    .sort((a, b) => b.seq - a.seq)
    .slice(0, 3)
    .reverse();
}

export function notificationTitle(
  event: Pick<NotificationItem, "action" | "titleAr" | "titleEn">,
  lang: string,
) {
  const supplied = lang === "ar" ? event.titleAr : event.titleEn;
  if (supplied) return supplied;
  // Older responses have no catalog labels. New server responses are authoritative.
  const specific: Record<string, [string, string]> = {
    "holiday.calendar.changed": [
      "تحديث أجازات العيادة",
      "Clinic holidays updated",
    ],
    "application.close": ["غلق تطبيق", "Application closed"],
    "application.open": ["فتح تطبيق", "Application opened"],
    "visit.room_entry": [
      "دخول مريض إلى الغرفة",
      "Patient entered the consultation room",
    ],
    "visit.room_exit": [
      "خروج مريض من الغرفة",
      "Patient left the consultation room",
    ],
    "visit.arrive": ["تسجيل حضور مريض", "Patient attendance registered"],
    "visit.finish": ["انتهى الكشف", "Consultation finished"],
    "payment.cash": ["تسجيل إيصال نقدي", "Cash receipt recorded"],
    "refund.execute": ["تنفيذ استرداد", "Refund executed"],
  };
  const family: Record<string, [string, string]> = {
    visit: ["تحديث زيارة", "Visit updated"],
    appointment: ["تحديث موعد", "Appointment updated"],
    record: ["تحديث سجل طبي", "Medical record updated"],
    test: ["تحديث فحص", "Test updated"],
    chat: ["رسالة أو محادثة جديدة", "New conversation activity"],
    message: ["رسالة جديدة", "New message"],
    payment: ["تحديث دفع", "Payment updated"],
    transfer: ["تحديث تحويل", "Transfer updated"],
    refund: ["تحديث استرداد", "Refund updated"],
    patient: ["تحديث ملف مريض", "Patient updated"],
    child: ["طلب تسجيل مريض", "Patient registration request"],
    binding: ["تحديث ربط ولي الأمر", "Guardian binding updated"],
    stock: ["تحديث المخزون", "Inventory updated"],
    backup: ["تحديث النسخ الاحتياطي", "Backup updated"],
  };
  return (specific[event.action] ||
    family[event.action.split(".")[0]] || [
      "تحديث في العيادة",
      "Clinic update",
    ])[lang === "ar" ? 0 : 1];
}
