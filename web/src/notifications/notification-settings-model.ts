export type NotificationChannels = {
  bell: boolean;
  popup: boolean;
  sound: boolean;
};
export type NotificationRule = {
  id: string;
  scope: "all" | "category" | "event";
  target?: string;
  recipient: "everyone" | "workspaceRole" | "accessRole" | "account";
  recipientId?: string;
  enabled?: boolean;
  bell?: boolean;
  popup?: boolean;
  sound?: boolean;
  includeOwn?: boolean;
};
export type NotificationPolicy = {
  enabled: boolean;
  portals: { staff: boolean; guardian: boolean };
  defaults: NotificationChannels & { includeOwn: boolean };
  quiet: { enabled: boolean; start: string; end: string };
  mute: { until: string; allChannels: boolean };
  presentation: { durationSeconds: number; volume: number };
  rules: NotificationRule[];
};
export type NotificationCatalogEvent = {
  id: string;
  category: string;
  titleAr: string;
  titleEn: string;
  descriptionAr?: string;
  descriptionEn?: string;
};
export type NotificationCategory = {
  id: string;
  titleAr: string;
  titleEn: string;
};
export type NotificationAccessRole = {
  id: string;
  nameAr: string;
  nameEn: string;
};
export type NotificationRecipient = {
  id: string;
  name: string;
  username: string;
  portal: string;
  workspaceRole?: string;
  accessRoleId?: string;
};
export type NotificationSettingsData = {
  version: number;
  policy: NotificationPolicy;
  catalog: NotificationCatalogEvent[];
  categories: NotificationCategory[];
  roles: NotificationAccessRole[];
  serverNow: string;
};
export type NotificationOverrideField =
  "enabled" | "bell" | "popup" | "sound" | "includeOwn";
export const notificationOverrideFields: NotificationOverrideField[] = [
  "enabled",
  "bell",
  "popup",
  "sound",
  "includeOwn",
];
export type NotificationRuleSelector = Pick<
  NotificationRule,
  "scope" | "target" | "recipient" | "recipientId"
>;
export function sameNotificationSelector(
  a: NotificationRuleSelector,
  b: NotificationRuleSelector,
) {
  return (
    a.scope === b.scope &&
    (a.target || "") === (b.target || "") &&
    a.recipient === b.recipient &&
    (a.recipientId || "") === (b.recipientId || "")
  );
}
export function updateNotificationRule(
  policy: NotificationPolicy,
  selector: NotificationRuleSelector,
  changes: Partial<Pick<NotificationRule, NotificationOverrideField>>,
): NotificationPolicy {
  const previous = policy.rules.find((rule) =>
    sameNotificationSelector(rule, selector),
  );
  const rule = {
    ...previous,
    ...selector,
    id: previous?.id || crypto.randomUUID(),
    ...changes,
  };
  for (const key of notificationOverrideFields)
    if (rule[key] === undefined) delete rule[key];
  const rules = policy.rules.filter(
    (item) => !sameNotificationSelector(item, selector),
  );
  if (notificationOverrideFields.some((key) => rule[key] !== undefined))
    rules.push(rule);
  return { ...policy, rules };
}
export function notificationRuleOrder(rule: NotificationRuleSelector) {
  return (
    ["everyone", "workspaceRole", "accessRole", "account"].indexOf(
      rule.recipient,
    ) *
      3 +
    ["all", "category", "event"].indexOf(rule.scope)
  );
}
// A display aid only. The server is the authority for policy evaluation and privacy.
export function inheritedNotificationValues(
  policy: NotificationPolicy,
  selector: NotificationRuleSelector,
  catalog: NotificationCatalogEvent[],
  recipient?: NotificationRecipient,
) {
  const event =
    selector.scope === "event"
      ? catalog.find((item) => item.id === selector.target)
      : undefined;
  const result = { enabled: true, ...policy.defaults };
  const applicable = policy.rules
    .filter((rule) => {
      if (
        sameNotificationSelector(rule, selector) ||
        notificationRuleOrder(rule) >= notificationRuleOrder(selector)
      )
        return false;
      if (
        rule.scope === "event" &&
        (selector.scope !== "event" || rule.target !== selector.target)
      )
        return false;
      if (
        rule.scope === "category" &&
        rule.target !==
          (event?.category ||
            (selector.scope === "category" ? selector.target : undefined))
      )
        return false;
      if (rule.recipient === "everyone") return true;
      if (
        rule.recipient === selector.recipient &&
        rule.recipientId === selector.recipientId
      )
        return true;
      if (selector.recipient !== "account" || !recipient) return false;
      return rule.recipient === "workspaceRole"
        ? rule.recipientId === recipient.workspaceRole ||
            (recipient.portal === "guardian" && rule.recipientId === "guardian")
        : rule.recipient === "accessRole" &&
            rule.recipientId === recipient.accessRoleId;
    })
    .sort((a, b) => notificationRuleOrder(a) - notificationRuleOrder(b));
  for (const rule of applicable)
    for (const key of notificationOverrideFields)
      if (rule[key] !== undefined) result[key] = rule[key];
  return result;
}
export const allEventsEveryone: NotificationRuleSelector = {
  scope: "all",
  recipient: "everyone",
};
/** Fields the "All event types · Everyone" rule sets over the general defaults. */
export function notificationBaselineOverrides(policy: NotificationPolicy) {
  const rule = policy.rules.find((item) =>
    sameNotificationSelector(item, allEventsEveryone),
  );
  return notificationOverrideFields.filter((key) => rule?.[key] !== undefined);
}
/**
 * What every recipient starts from before category, event and recipient
 * exceptions: the general defaults with the all-events everyone rule applied.
 */
export function effectiveNotificationBaseline(policy: NotificationPolicy) {
  const result = { enabled: true, ...policy.defaults };
  const rule = policy.rules.find((item) =>
    sameNotificationSelector(item, allEventsEveryone),
  );
  for (const key of notificationOverrideFields)
    if (rule?.[key] !== undefined) result[key] = rule[key]!;
  return { ...result, enabled: policy.enabled && result.enabled };
}
export function notificationPreset(
  policy: NotificationPolicy,
  preset: "bell" | "off",
): NotificationPolicy {
  return {
    ...policy,
    enabled: preset !== "off",
    portals: { staff: true, guardian: true },
    defaults: { bell: true, popup: false, sound: false, includeOwn: true },
    quiet: { enabled: false, start: "22:00", end: "08:00" },
    mute: { until: "", allChannels: false },
    rules: [],
  };
}
export function cairoNotificationInput(value: string) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (key: string) =>
    parts.find((item) => item.type === key)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}
