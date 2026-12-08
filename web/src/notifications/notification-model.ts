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
  kind?: string;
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
      kind: typeof item.kind === "string" && item.kind ? item.kind : undefined,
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
      "Clinic Holidays Updated",
    ],
    "application.close": ["غلق تطبيق", "Application Closed"],
    "application.open": ["فتح تطبيق", "Application Opened"],
    "visit.room_entry": [
      "دخول مريض إلى الغرفة",
      "Patient Entered the Consultation Room",
    ],
    "visit.room_exit": [
      "خروج مريض من الغرفة",
      "Patient Left the Consultation Room",
    ],
    "visit.arrive": ["تسجيل حضور مريض", "Patient Attendance Registered"],
    "visit.unarrive": ["إلغاء تسجيل حضور مريض", "Patient Attendance Undone"],
    "visit.finish": ["انتهى الكشف", "Consultation Finished"],
    "payment.cash": ["تسجيل إيصال نقدي", "Cash Receipt Recorded"],
    "refund.execute": ["تنفيذ استرداد", "Refund Executed"],
  };
  const family: Record<string, [string, string]> = {
    visit: ["تحديث زيارة", "Visit Updated"],
    appointment: ["تحديث موعد", "Appointment Updated"],
    record: ["تحديث سجل طبي", "Medical Record Updated"],
    test: ["تحديث فحص", "Test Updated"],
    payment: ["تحديث دفع", "Payment Updated"],
    transfer: ["تحديث تحويل", "Transfer Updated"],
    refund: ["تحديث استرداد", "Refund Updated"],
    patient: ["تحديث ملف مريض", "Patient Updated"],
    child: ["طلب تسجيل مريض", "Patient Registration Request"],
    binding: ["تحديث ربط ولي الأمر", "Guardian Link Updated"],
    backup: ["تحديث النسخ الاحتياطي", "Backup Updated"],
  };
  return (specific[event.action] ||
    family[event.action.split(".")[0]] || [
      "تحديث في العيادة",
      "Clinic Update",
    ])[lang === "ar" ? 0 : 1];
}
