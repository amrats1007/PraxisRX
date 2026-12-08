import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

const kinds = [
  {
    id: "staff.booking_requests",
    portal: "staff",
    titleAr: "طلبات الحجز من أولياء الأمور",
    titleEn: "Booking Requests from Guardians",
    descriptionAr: "طلب جديد أو تعديله أو إلغاؤه",
    descriptionEn: "A new, changed or cancelled request",
    default: true,
  },
  {
    id: "staff.guardian_messages",
    portal: "staff",
    titleAr: "رسائل أولياء الأمور",
    titleEn: "Messages from Guardians",
    descriptionAr: "رسالة جديدة من ولي أمر",
    descriptionEn: "A new message from a guardian",
    default: true,
  },
  {
    id: "guardian.results",
    portal: "guardian",
    titleAr: "نتائج الفحوص",
    titleEn: "Test Results",
    descriptionAr: "نتيجة فحص جديدة متاحة",
    descriptionEn: "A new test result is available",
    default: true,
  },
];

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    level?: number;
    section?: "settings" | "history";
    paginated?: boolean;
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    options.lang || "en",
  );
  let version = 1,
    reject = 0,
    socket: WebSocketRoute | undefined;
  let policy = {
    schema: 2,
    enabled: true,
    portals: { staff: true, guardian: true },
    popup: true,
    sound: false,
    quiet: { enabled: false, start: "22:00", end: "08:00" },
    kinds: Object.fromEntries(kinds.map((kind) => [kind.id, true])),
  };
  const writes: any[] = [],
    historyRequests: string[] = [],
    settingsReads: string[] = [],
    unexpected: string[] = [];
  const response = () => ({
    version,
    policy,
    kinds,
    serverNow: "2026-10-23T11:00:00Z",
  });
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.replace("/api/v1", "");
    let data: any = [];
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/staff/auth/me")
      data = {
        actor: {
          id: "notification-admin",
          name: "Synthetic administrator",
          portal: "staff",
          workspaceRole: "admin",
          permissions: ["*"],
          applicationLevels: { notifications: options.level ?? 3 },
          mustChangePassword: false,
        },
        csrf: "fixture",
      };
    else if (path === "/public/clinic")
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Synthetic clinic" },
        policies: [],
      };
    else if (path.endsWith("/application-access"))
      data = [
        ...openApplicationStates(["*"]).filter((s) => s.id !== "notifications"),
        {
          id: "notifications",
          closed: false,
          version: 1,
          canClose: false,
          canOpen: false,
        },
      ];
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 1, canClose: false, canOpen: false };
    else if (path === "/staff/notification-settings") {
      if (req.method() === "GET") settingsReads.push(req.url());
      if (req.method() === "PUT") {
        writes.push(req.postDataJSON());
        if (reject)
          return route.fulfill({
            status: reject,
            json: {
              error: {
                code: reject === 409 ? "conflict" : "request_failed",
                message: "Synthetic save rejected",
              },
            },
          });
        expect(req.postDataJSON().version).toBe(version);
        policy = structuredClone(req.postDataJSON().policy);
        version++;
      }
      data = response();
    } else if (path.endsWith("/notification-settings/history")) {
      historyRequests.push(req.url());
      data = {
        items: [
          {
            id: "booking:reviewer",
            eventId: "booking",
            kind: "staff.booking_requests",
            titleAr: "طلب حجز جديد",
            titleEn: "New Booking Request",
            recipientName: "Synthetic reviewer",
            recipientPortal: "staff",
            createdAt: "2026-10-23T10:50:00Z",
            read: false,
          },
          {
            id: "result:guardian",
            eventId: "result",
            kind: "guardian.results",
            titleAr: "نتيجة فحص جديدة",
            titleEn: "New Test Result",
            recipientName: "Synthetic guardian",
            recipientPortal: "guardian",
            createdAt: "2026-10-22T09:00:00Z",
            read: true,
          },
        ],
        hasMore: false,
        nextBefore: "",
      };
      if (options.paginated) {
        data.hasMore = !url.searchParams.get("before");
        data.nextBefore = data.hasMore ? "7:reviewer" : "";
        if (url.searchParams.get("before"))
          data.items = [
            {
              ...data.items[0],
              id: "older:reviewer",
              titleEn: "Booking Request Cancelled",
            },
          ];
      }
    } else if (req.method() !== "GET") unexpected.push(path);
    await route.fulfill({ json: { data } });
  });
  await page.goto(
    `/staff/admin/notifications?section=${options.section || "settings"}`,
  );
  return {
    writes,
    historyRequests,
    settingsReads,
    unexpected,
    policy: () => policy,
    reject: (status: number) => {
      reject = status;
    },
    remote: () => {
      version++;
      socket?.send(
        JSON.stringify({
          action: "notification.policy.update",
          resource: "notifications",
        }),
      );
    },
  };
}

test("the notifications application offers settings and the log as two sections", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await fixture(page);
  await page.goto("/staff/admin/notifications");
  const sections = page.locator(".administration-sections-grid");
  await expect(sections.getByRole("button")).toHaveText([
    /Notification Settings/,
    /Notification Log/,
  ]);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} settings are four plain sections of switches`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang });
    const editor = page.locator(".notification-settings");
    const ar = lang === "ar";
    await expect(editor.locator(".admin-section h3")).toHaveText(
      ar
        ? [
            "تشغيل الإشعارات",
            "طريقة التنبيه",
            "إشعارات فريق العيادة",
            "إشعارات أولياء الأمور",
          ]
        : [
            "Turn Notifications On",
            "How People Are Alerted",
            "Clinic Team Notifications",
            "Guardian Notifications",
          ],
    );
    await expect(editor.getByRole("switch")).toHaveCount(6 + kinds.length);
    await expect(editor).toContainText(
      ar
        ? "تخضع لإتاحة الخدمة في بوابة أولياء الأمور"
        : "Subject to the service being available in the guardian portal",
    );
    for (const gone of ar
      ? ["المستلمون", "معاينة", "الكتم", "مدة التنبيه", "مستوى الصوت"]
      : ["Recipients", "Preview", "Mute", "Duration", "Volume"])
      await expect(editor).not.toContainText(gone);
    await expect(page.locator("html")).toHaveAttribute(
      "dir",
      ar ? "rtl" : "ltr",
    );
    expect(f.unexpected).toEqual([]);
  });

test("a save sends the whole simple policy and turning a kind off stays a draft until saved", async ({
  page,
}) => {
  const f = await fixture(page),
    editor = page.locator(".notification-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor
    .getByRole("switch", { name: "Booking Requests from Guardians" })
    .uncheck();
  await editor.getByRole("switch", { name: "Play a Sound" }).check();
  expect(f.writes).toHaveLength(0);
  await expect(editor).toContainText("Unsaved changes");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toEqual({
    version: 1,
    policy: {
      schema: 2,
      enabled: true,
      portals: { staff: true, guardian: true },
      popup: true,
      sound: true,
      quiet: { enabled: false, start: "22:00", end: "08:00" },
      kinds: {
        "staff.booking_requests": false,
        "staff.guardian_messages": true,
        "guardian.results": true,
      },
    },
  });
});

test("turning notifications or a portal off disables the kinds it covers", async ({
  page,
}) => {
  await fixture(page);
  const editor = page.locator(".notification-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor.getByRole("switch", { name: "Guardians", exact: true }).uncheck();
  await expect(
    editor.getByRole("switch", { name: "Test Results" }),
  ).toBeDisabled();
  await expect(
    editor.getByRole("switch", { name: "Messages from Guardians" }),
  ).toBeEnabled();
  await editor.getByRole("switch", { name: "Notifications", exact: true }).uncheck();
  await expect(
    editor.getByRole("switch", { name: "Messages from Guardians" }),
  ).toBeDisabled();
  await expect(editor.getByRole("switch", { name: "Clinic Team", exact: true })).toBeDisabled();
});

test("quiet hour times appear only when quiet hours are on and must differ", async ({
  page,
}) => {
  const f = await fixture(page),
    editor = page.locator(".notification-settings");
  await expect(editor.getByLabel("From", { exact: true })).toHaveCount(0);
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor.getByRole("switch", { name: "Quiet Hours" }).check();
  await editor.getByLabel("From", { exact: true }).fill("09:00");
  await editor.getByLabel("Until", { exact: true }).fill("09:00");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor).toContainText(
    "Quiet hours must start and end at different times",
  );
  expect(f.writes).toHaveLength(0);
});

test("a conflict keeps the draft until the latest version is loaded", async ({
  page,
}) => {
  const f = await fixture(page),
    editor = page.locator(".notification-settings");
  const sound = editor.getByRole("switch", { name: "Play a Sound" });
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await sound.check();
  f.reject(409);
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  f.remote();
  const latest = editor.getByRole("button", {
    name: "Load Latest Version",
    exact: true,
  });
  await expect(latest).toBeVisible();
  await expect(sound).toBeChecked();
  await expect(
    editor.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await latest.click();
  await expect(sound).not.toBeChecked();
});

test("cancel discards the draft and a rejected save keeps it", async ({
  page,
}) => {
  const f = await fixture(page),
    editor = page.locator(".notification-settings");
  const popup = editor.getByRole("switch", { name: "Show an On-Screen Alert" });
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await popup.uncheck();
  f.reject(500);
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(popup).not.toBeChecked();
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(popup).toBeChecked();
  await expect(popup).toBeDisabled();
});

test("the sound test plays locally and explains a browser refusal", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: class {
        constructor() {
          throw new Error("Synthetic browser audio denial");
        }
      },
    });
  });
  const f = await fixture(page);
  await page
    .locator(".notification-settings")
    .getByRole("button", { name: "Test Sound", exact: true })
    .click();
  await expect(page.locator(".toast")).toContainText(
    "The browser did not allow sound",
  );
  expect(f.writes).toHaveLength(0);
  expect(f.unexpected).toEqual([]);
});

test("the log filters by type and Cairo dates, groups by day and pages", async ({
  page,
}) => {
  const f = await fixture(page, { section: "history", paginated: true });
  const log = page.locator(".notification-history");
  await expect(log.locator(".notification-history-day h3")).toHaveCount(2);
  const first = log.locator(".notification-history-row").first();
  await expect(first).toContainText("New Booking Request");
  await expect(first).toContainText("Synthetic reviewer");
  await expect(first).toContainText("Clinic Team");
  await expect(first).toContainText("Unread");
  await expect(log.locator(".notification-history-row").nth(1)).toContainText(
    "Read",
  );
  await log
    .getByLabel("Notification Type", { exact: true })
    .selectOption("guardian.results");
  await expect
    .poll(() => new URL(f.historyRequests.at(-1)!).searchParams.get("kind"))
    .toBe("guardian.results");
  await log.getByRole("button", { name: "Older", exact: true }).click();
  await expect(log).toContainText("Booking Request Cancelled");
  const last = new URL(f.historyRequests.at(-1)!).searchParams;
  expect(last.get("before")).toBe("7:reviewer");
  expect(last.get("kind")).toBe("guardian.results");
  await log.getByRole("button", { name: "Newer", exact: true }).click();
  await expect(log).toContainText("New Test Result");
  for (const gone of ["Decision", "Suppressed", "Presentation", "Policy Version"])
    await expect(log).not.toContainText(gone);
  expect(f.writes).toHaveLength(0);
});

test("missing notification application access neither mounts the editor nor fetches its policy", async ({
  page,
}) => {
  const f = await fixture(page, { level: 0 });
  await expect(page.locator(".notification-settings")).toHaveCount(0);
  expect(f.settingsReads).toHaveLength(0);
});

test("read-only access shows the settings and the log without editing", async ({
  page,
}) => {
  const f = await fixture(page, { level: 1 });
  await expect(
    page
      .locator(".notification-settings")
      .getByRole("button", { name: "Edit", exact: true }),
  ).toBeDisabled();
  await page.goto("/staff/admin/notifications?section=history");
  await expect(page.locator(".notification-history")).toContainText(
    "Synthetic reviewer",
  );
  expect(f.writes).toHaveLength(0);
});
