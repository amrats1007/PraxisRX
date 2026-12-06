import { expect, test } from "@playwright/test";
import {
  inheritedNotificationValues,
  type NotificationPolicy,
  type NotificationRule,
} from "../src/notifications/notification-settings-model";

const catalog = [
  {
    id: "visit.finish",
    category: "visits",
    titleAr: "اكتمال الكشف",
    titleEn: "Consultation completed",
  },
];
const recipient = {
  id: "account-a",
  name: "Synthetic recipient",
  username: "synthetic",
  portal: "staff",
  workspaceRole: "assistant",
  accessRoleId: "custom-desk",
};
const policy = (rules: NotificationRule[]): NotificationPolicy => ({
  enabled: true,
  portals: { staff: true, guardian: true },
  defaults: { bell: true, popup: false, sound: false, includeOwn: true },
  quiet: { enabled: false, start: "22:00", end: "08:00" },
  mute: { until: "", allChannels: false },
  presentation: { durationSeconds: 6, volume: 0.35 },
  rules,
});

test("account inheritance gives broad account and access-role exceptions precedence over exact workspace events", () => {
  const rules: NotificationRule[] = [
    {
      id: "account-all",
      scope: "all",
      recipient: "account",
      recipientId: recipient.id,
      bell: false,
    },
    {
      id: "workspace-event",
      scope: "event",
      target: "visit.finish",
      recipient: "workspaceRole",
      recipientId: "assistant",
      bell: true,
      sound: true,
    },
    {
      id: "access-all",
      scope: "all",
      recipient: "accessRole",
      recipientId: "custom-desk",
      sound: false,
    },
  ];
  for (const ordered of [rules, [...rules].reverse()]) {
    const inherited = inheritedNotificationValues(
      policy(ordered),
      {
        scope: "event",
        target: "visit.finish",
        recipient: "account",
        recipientId: recipient.id,
      },
      catalog,
      recipient,
    );
    expect(inherited.bell).toBe(false);
    expect(inherited.sound).toBe(false);
  }
});

test("specific scopes still override broad rules within the same recipient layer", () => {
  const inherited = inheritedNotificationValues(
    policy([
      {
        id: "account-category",
        scope: "category",
        target: "visits",
        recipient: "account",
        recipientId: recipient.id,
        bell: true,
      },
      {
        id: "account-all",
        scope: "all",
        recipient: "account",
        recipientId: recipient.id,
        bell: false,
        popup: true,
      },
    ]),
    {
      scope: "event",
      target: "visit.finish",
      recipient: "account",
      recipientId: recipient.id,
    },
    catalog,
    recipient,
  );
  expect(inherited).toMatchObject({ bell: true, popup: true });
});
