import { useState } from "react";
import { NumericDateInput } from "../shared/numeric-date-input";
import { ResourceLoadingText } from "../shared/resource-loading-boundary";
import {
  displayLocale,
  emptyDataText,
  loadingDataText,
} from "../shared/i18n";
import { clinicDateTimeInputValue } from "../shared/date-time";
import { Card, time, useApp, useResource } from "../shared/ui";
import { AdministrationSection } from "../administration/administration-design";
import type { NotificationKind } from "./notification-settings";

type HistoryItem = {
  id: string;
  eventId: string;
  kind: string;
  titleAr: string;
  titleEn: string;
  recipientName: string;
  recipientPortal: "staff" | "guardian";
  createdAt: string;
  read: boolean;
};
type HistoryPage = {
  items: HistoryItem[];
  hasMore: boolean;
  nextBefore: string;
};

function clinicDay(value: string) {
  return clinicDateTimeInputValue(value).slice(0, 10);
}

function dayHeading(day: string, ar: boolean) {
  const [year, month, date] = day.split("-").map(Number);
  if (!year) return "—";
  return new Intl.DateTimeFormat(displayLocale(ar ? "ar" : "en"), {
    dateStyle: "full",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, date)));
}

/** What reached whose bell, and whether they read it. Turned-off and routine
 * notifications are never recorded, so they never appear here. */
export function NotificationHistory({ kinds }: { kinds: NotificationKind[] }) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const [kind, setKind] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [before, setBefore] = useState(""),
    [previous, setPrevious] = useState<string[]>([]);
  const params = new URLSearchParams({ limit: "30" });
  if (kind) params.set("kind", kind);
  // The server reads date-only bounds in Cairo time, including all of "to".
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (before) params.set("before", before);
  const resource = useResource<HistoryPage>(
    `/staff/notification-settings/history?${params}`,
  );
  const resetPage = () => {
    setBefore("");
    setPrevious([]);
  };
  const groups: { day: string; items: HistoryItem[] }[] = [];
  for (const item of resource.data?.items || []) {
    const day = clinicDay(item.createdAt);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }
  const filtered = !!(kind || from || to || before);
  const portalName = (portal: string) =>
    portal === "guardian"
      ? ar
        ? "ولي أمر"
        : "Guardian"
      : ar
        ? "فريق العيادة"
        : "Clinic Team";
  return (
    <Card className="notification-settings notification-history">
      <AdministrationSection
        className="notification-history-filters"
        description={
          ar
            ? "يعرض الإشعارات التي وصلت فعلًا إلى الجرس، ولمن وصلت، وهل قُرئت."
            : "Shows the notifications that actually reached a bell, who received them and whether they were read."
        }
      >
        <div className="notification-history-fields">
          <label className="field">
            <span>{ar ? "نوع الإشعار" : "Notification Type"}</span>
            <select
              aria-label={ar ? "نوع الإشعار" : "Notification Type"}
              value={kind}
              onChange={(event) => {
                setKind(event.target.value);
                resetPage();
              }}
            >
              <option value="">{ar ? "كل الأنواع" : "All Types"}</option>
              {(["staff", "guardian"] as const).map((portal) => (
                <optgroup key={portal} label={portalName(portal)}>
                  {kinds
                    .filter((item) => item.portal === portal)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {ar ? item.titleAr : item.titleEn}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{ar ? "من تاريخ" : "From Date"}</span>
            <NumericDateInput
              aria-label={ar ? "من تاريخ" : "From Date"}
              value={from}
              onValue={(value) => {
                setFrom(value);
                resetPage();
              }}
            />
          </label>
          <label className="field">
            <span>{ar ? "إلى تاريخ" : "To Date"}</span>
            <NumericDateInput
              aria-label={ar ? "إلى تاريخ" : "To Date"}
              value={to}
              onValue={(value) => {
                setTo(value);
                resetPage();
              }}
            />
          </label>
        </div>
      </AdministrationSection>
      {resource.error && (
        <p className="callout" role="alert">
          {resource.error}{" "}
          <button type="button" onClick={resource.reload}>
            {ar ? "إعادة المحاولة" : "Retry"}
          </button>
        </p>
      )}
      {resource.loading && (
        <ResourceLoadingText>{loadingDataText(ar)}</ResourceLoadingText>
      )}
      {resource.data && !resource.data.items.length && (
        <p data-empty-state="true">
          {emptyDataText(
            ar,
            filtered ? "notificationHistoryMatches" : "notificationHistory",
          )}
        </p>
      )}
      {groups.map((group) => (
        <section key={group.day} className="notification-history-day">
          <h3>{dayHeading(group.day, ar)}</h3>
          <ul>
            {group.items.map((item) => (
              <li key={item.id} className="notification-history-row">
                <time dateTime={item.createdAt}>
                  {time(item.createdAt, ar ? "ar" : "en")}
                </time>
                <strong>{ar ? item.titleAr : item.titleEn}</strong>
                <span className="notification-history-recipient">
                  {item.recipientName}
                  <span
                    className="notification-history-portal"
                    data-portal={item.recipientPortal}
                  >
                    {portalName(item.recipientPortal)}
                  </span>
                </span>
                <span
                  className="notification-history-read"
                  data-read={item.read}
                >
                  {item.read
                    ? ar
                      ? "مقروء"
                      : "Read"
                    : ar
                      ? "غير مقروء"
                      : "Unread"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {(previous.length > 0 || resource.data?.hasMore) && (
        <div className="notification-history-pages">
          <button
            type="button"
            disabled={!previous.length || resource.fetching}
            onClick={() => {
              setBefore(previous[previous.length - 1]);
              setPrevious(previous.slice(0, -1));
            }}
          >
            {ar ? "الأحدث" : "Newer"}
          </button>
          <button
            type="button"
            disabled={
              !resource.data?.hasMore ||
              !resource.data?.nextBefore ||
              resource.fetching
            }
            onClick={() => {
              if (!resource.data?.nextBefore) return;
              setPrevious([...previous, before]);
              setBefore(resource.data.nextBefore);
            }}
          >
            {ar ? "الأقدم" : "Older"}
          </button>
        </div>
      )}
    </Card>
  );
}
