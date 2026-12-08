import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    level?: number;
    closed?: boolean;
    dataClosed?: boolean;
    paginated?: boolean;
    initialRules?: any[];
    roleNameEn?: string;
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
    enabled: true,
    portals: { staff: true, guardian: true },
    defaults: { bell: true, popup: false, sound: false, includeOwn: true },
    quiet: { enabled: false, start: "22:00", end: "08:00" },
    mute: { until: "", allChannels: false },
    presentation: { durationSeconds: 6, volume: 0.35 },
    rules: structuredClone(options.initialRules || []) as any[],
  };
  const writes: any[] = [],
    previews: any[] = [],
    historyRequests: string[] = [],
    recipientRequests: string[] = [],
    settingsReads: string[] = [],
    unexpected: string[] = [];
  const response = () => ({
    version,
    policy,
    serverNow: "2026-10-23T11:00:00Z",
    catalog: [
      {
        id: "patient.create",
        category: "patients",
        titleAr: "تسجيل مريض",
        titleEn: "Patient registration",
        descriptionAr: "إنشاء ملف مريض",
        descriptionEn: "Create a patient file",
      },
      {
        id: "visit.finish",
        category: "visits",
        titleAr: "اكتمال الكشف",
        titleEn: "Consultation completed",
      },
    ],
    categories: [
      { id: "patients", titleAr: "المرضى", titleEn: "Patients" },
      { id: "visits", titleAr: "الزيارات", titleEn: "Visits" },
    ],
    roles: [
      {
        id: "custom-desk",
        nameAr: "دور الاستقبال",
        nameEn: options.roleNameEn ?? "Custom reception",
      },
    ],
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
          closed: !!options.closed,
          version: 1,
          canClose: false,
          canOpen: false,
        },
      ];
    else if (path.endsWith("/data-access"))
      data = {
        closed: !!options.dataClosed,
        version: 1,
        canClose: false,
        canOpen: false,
      };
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
    } else if (path.endsWith("/notification-settings/recipients")) {
      recipientRequests.push(req.url());
      data = {
        items: [
          {
            id: "recipient-a",
            name: "Synthetic recipient",
            username: "synthetic",
            portal: "staff",
            workspaceRole: "assistant",
            accessRoleId: "custom-desk",
          },
        ],
        hasMore:
          !!options.paginated &&
          !url.searchParams.has("ids") &&
          url.searchParams.get("offset") !== "30",
      };
      if (options.paginated && url.searchParams.get("offset") === "30")
        data.items = [
          {
            id: "recipient-b",
            name: "Second synthetic recipient",
            username: "synthetic-second",
            portal: "guardian",
            workspaceRole: "guardian",
          },
        ];
    } else if (path.endsWith("/notification-settings/preview")) {
      previews.push(req.postDataJSON());
      data = {
        delivery: { bell: true, popup: false, sound: false },
        reasonAr: "القنوات من المسودة",
        reasonEn: "Channels from the draft",
        serverNow: "2026-10-23T11:00:00Z",
      };
    } else if (path.endsWith("/notification-settings/history")) {
      historyRequests.push(req.url());
      data = {
        items: [
          {
            id: "decision-1",
            eventId: "safe-event",
            action: "patient.create",
            titleAr: "تسجيل مريض",
            titleEn: "Patient registration",
            recipientName: "Synthetic recipient",
            createdAt: "2026-10-23T10:50:00Z",
            decision: "suppressed",
            reasonAr: "استثناء الحساب",
            reasonEn: "Account exception",
            read: false,
            bell: false,
            policyVersion: 1,
            presentationStatus: "quiet",
          },
        ],
        hasMore: false,
        nextBefore: "",
      };
      if (options.paginated) {
        data.hasMore = !url.searchParams.get("before");
        data.nextBefore = data.hasMore ? "page-two" : "";
        if (url.searchParams.get("before"))
          data.items = [
            {
              ...data.items[0],
              id: "decision-2",
              reasonEn: "Second-page policy decision",
            },
          ];
      }
    } else if (req.method() !== "GET") unexpected.push(path);
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/notifications");
  return {
    writes,
    previews,
    historyRequests,
    recipientRequests,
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

for (const lang of ["ar", "en"] as const) {
  test(`opening notification history preserves the scroll position in ${lang}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 1100 });
    await fixture(page, { lang });
    let releaseHistory!: () => void;
    const historyReady = new Promise<void>((resolve) => {
      releaseHistory = resolve;
    });
    await page.route(
      "**/api/v1/staff/notification-settings/history?**",
      async (route) => {
        await historyReady;
        await route.fallback();
      },
    );

    const tabs = page.locator(".notification-settings-tabs");
    const general = tabs.locator("#notification-tab-general");
    const history = tabs.getByRole("tab", {
      name: lang === "ar" ? "سجل الإشعارات" : "Notification History",
    });
    await general.focus();
    const before = await tabs.evaluate((nav) => {
      window.scrollBy(0, nav.getBoundingClientRect().top - 80);
      return window.scrollY;
    });
    expect(before).toBeGreaterThan(0);

    if (lang === "ar") await history.click();
    else await general.press("End");
    await expect(history).toHaveAttribute("aria-selected", "true");
    const whileLoading = await page.evaluate(() => window.scrollY);
    releaseHistory();
    await expect(page.locator(".notification-settings-decision")).toBeVisible();

    expect(whileLoading).toBe(before);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });
}

test("English notification settings preserve access roles with no English name", async ({
  page,
}) => {
  await fixture(page, {
    roleNameEn: "",
    initialRules: [
      {
        id: "arabic-role-rule",
        scope: "all",
        recipient: "accessRole",
        recipientId: "custom-desk",
        sound: false,
      },
    ],
  });
  const editor = page.locator(".notification-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor
    .getByRole("tab", { name: "Recipients & Exceptions", exact: true })
    .click();
  const roleHeading = editor
    .locator(".notification-settings-rule-heading strong")
    .filter({ hasText: "دور الاستقبال · All events" });
  await expect(roleHeading).toHaveCount(1);
  await editor
    .getByLabel("Recipient Type", { exact: true })
    .selectOption("accessRole");
  await expect(
    editor
      .getByLabel("Role", { exact: true })
      .locator('option[value="custom-desk"]'),
  ).toHaveText("دور الاستقبال");
  await expect(roleHeading).toHaveCount(1);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} notification draft saves independently and remains responsive`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await fixture(page, { lang }),
      editor = page.locator(".notification-settings");
    await expect(editor).toBeVisible();
    await expect(
      editor.getByLabel(
        ar ? "الإشعارات التلقائية" : "Automatic Notifications",
        { exact: true },
      ),
    ).toBeDisabled();
    await editor
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await editor
      .getByLabel(ar ? "تنبيه على الشاشة" : "On-Screen Alert", { exact: true })
      .check();
    await editor
      .getByRole("tab", {
        name: ar ? "أنواع الإشعارات" : "Event Rules",
        exact: true,
      })
      .click();
    await expect(editor).toContainText(
      ar ? "تسجيل مريض" : "Patient registration",
    );
    await editor
      .getByRole("tab", {
        name: ar ? "الإعدادات العامة" : "General Settings",
        exact: true,
      })
      .click();
    await expect(
      editor.getByLabel(ar ? "تنبيه على الشاشة" : "On-Screen Alert", {
        exact: true,
      }),
    ).toBeChecked();
    await editor
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.policy().defaults.popup).toBe(true);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.screenshot({
        path: test
          .info()
          .outputPath(`notifications-${lang}-${theme}-desktop.png`),
        fullPage: true,
      });
      await page.setViewportSize({ width: 390, height: 844 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: test
          .info()
          .outputPath(`notifications-${lang}-${theme}-mobile.png`),
        fullPage: true,
      });
    }
  });

test("notification conflict and remote refresh preserve the unsaved draft", async ({
  page,
}) => {
  const f = await fixture(page),
    editor = page.locator(".notification-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor.getByLabel("On-Screen Alert", { exact: true }).check();
  f.reject(409);
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  f.remote();
  await expect(
    editor.getByRole("button", { name: "Load Latest Version", exact: true }),
  ).toBeVisible();
  await expect(
    editor.getByLabel("On-Screen Alert", { exact: true }),
  ).toBeChecked();
  await expect(
    editor.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await editor
    .getByRole("button", { name: "Load Latest Version", exact: true })
    .click();
  await expect(
    editor.getByLabel("On-Screen Alert", { exact: true }),
  ).not.toBeChecked();
});

test("draft simulation and local popup preview never send a test notification", async ({
  page,
}) => {
  const f = await fixture(page),
    editor = page.locator(".notification-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor.getByLabel("On-Screen Alert", { exact: true }).check();
  await editor
    .getByRole("tab", { name: "Preview & Testing", exact: true })
    .click();
  await editor
    .getByLabel("Preview Event", { exact: true })
    .selectOption("patient.create");
  await editor
    .getByLabel("Select Account", { exact: true })
    .selectOption("recipient-a");
  await editor
    .getByRole("button", { name: "Evaluate Draft", exact: true })
    .click();
  await expect.poll(() => f.previews.length).toBe(1);
  expect(f.previews[0]).toMatchObject({
    action: "patient.create",
    recipientId: "recipient-a",
    policy: { defaults: { popup: true } },
  });
  await expect(editor).toContainText(
    "If this account is entitled to see the event",
  );
  await editor
    .getByRole("button", { name: "Preview on This Screen", exact: true })
    .click();
  await expect(
    page.locator(".notification-settings-local-preview"),
  ).toBeVisible();
  expect(f.writes).toHaveLength(0);
  expect(f.unexpected).toEqual([]);
});

test("bulk event edits and role/account exceptions save independent inherited fields", async ({
  page,
}) => {
  const f = await fixture(page),
    editor = page.locator(".notification-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor.getByRole("tab", { name: "Event Rules", exact: true }).click();
  await editor
    .getByLabel("Search Event Types", { exact: true })
    .fill("Patient");
  await editor
    .getByRole("button", { name: "Select Search Results", exact: true })
    .click();
  await editor.getByLabel("Bulk Field", { exact: true }).selectOption("popup");
  await editor.getByLabel("Bulk Value", { exact: true }).selectOption("on");
  await editor
    .getByRole("button", { name: "Apply to Selected", exact: true })
    .click();
  await editor
    .getByRole("tab", { name: "Recipients & Exceptions", exact: true })
    .click();
  await editor.getByLabel("Role", { exact: true }).selectOption("assistant");
  await editor
    .getByLabel("Reception · All Events — Notification Center", { exact: true })
    .selectOption("off");
  await editor
    .getByLabel("Recipient Type", { exact: true })
    .selectOption("accessRole");
  await editor
    .getByLabel("Custom reception · All Events — Sound", { exact: true })
    .selectOption("on");
  await editor
    .getByLabel("Recipient Type", { exact: true })
    .selectOption("account");
  await editor
    .getByLabel("Select Account", { exact: true })
    .selectOption("recipient-a");
  await editor
    .getByLabel(
      "Synthetic recipient · synthetic · All Events — Recipient's Own Actions",
      { exact: true },
    )
    .selectOption("off");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.policy().rules).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        scope: "event",
        target: "patient.create",
        recipient: "everyone",
        popup: true,
      }),
      expect.objectContaining({
        scope: "all",
        recipient: "workspaceRole",
        recipientId: "assistant",
        bell: false,
      }),
      expect.objectContaining({
        scope: "all",
        recipient: "accessRole",
        recipientId: "custom-desk",
        sound: true,
      }),
      expect.objectContaining({
        scope: "all",
        recipient: "account",
        recipientId: "recipient-a",
        includeOwn: false,
      }),
    ]),
  );
  expect(f.policy().rules).toHaveLength(4);
  await expect(editor).not.toContainText("recipient-a");
  await expect(editor).not.toContainText("custom-desk");
});

test("decision filters reach server with Cairo date bounds and structured presentation/read status", async ({
  page,
}) => {
  const f = await fixture(page),
    editor = page.locator(".notification-settings");
  await editor
    .getByRole("tab", { name: "Notification History", exact: true })
    .click();
  await editor
    .getByLabel("History Event", { exact: true })
    .selectOption("patient.create");
  await editor
    .getByLabel("Decision", { exact: true })
    .selectOption("suppressed");
  await editor
    .getByLabel("Read Status", { exact: true })
    .selectOption("unread");
  await editor
    .getByLabel("Presentation Status", { exact: true })
    .selectOption("quiet");
  await editor
    .getByLabel("From Date — Cairo", { exact: true })
    .fill("20/10/2026");
  await editor
    .getByLabel("To Date — Cairo", { exact: true })
    .fill("23/10/2026");
  await expect
    .poll(() => {
      const query = new URL(f.historyRequests.at(-1)!).searchParams;
      return Object.fromEntries(query);
    })
    .toMatchObject({
      action: "patient.create",
      decision: "suppressed",
      read: "unread",
      presentation: "quiet",
      from: "2026-10-20",
      to: "2026-10-23",
    });
  await expect(editor).toContainText("Account exception");
  await expect(
    editor.locator(".notification-settings-decision small"),
  ).toContainText("Not in Notification Center");
  await expect(
    editor.locator(".notification-settings-decision small"),
  ).not.toContainText("Unread");
  expect(f.writes).toHaveLength(0);
});

test("installation all-events override is explained in General Settings and can be removed", async ({
  page,
}) => {
  const f = await fixture(page, {
      initialRules: [
        {
          id: "default-all-event-types",
          scope: "all",
          recipient: "everyone",
          enabled: false,
          bell: false,
          popup: false,
          sound: false,
          includeOwn: false,
        },
      ],
    }),
    editor = page.locator(".notification-settings");
  const callout = editor.locator(".notification-settings-baseline-override");
  await expect(callout).toContainText("Event Enabled, Notification Center");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await callout
    .getByRole("button", { name: "Remove All Event Types Override" })
    .click();
  await expect(callout).toHaveCount(0);
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.policy().rules).toEqual([]);
});

test("equal quiet-hour bounds are explained before anything is saved", async ({
  page,
}) => {
  const f = await fixture(page),
    editor = page.locator(".notification-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor.getByLabel("Enable Quiet Hours", { exact: true }).check();
  await editor.getByLabel("Quiet Hours End", { exact: true }).fill("22:00");
  await editor.getByRole("tab", { name: "Event Rules", exact: true }).click();
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page
      .getByText("Quiet hours must start and end at different times.")
      .first(),
  ).toBeVisible();
  await expect(
    editor.getByRole("tab", { name: "General Settings", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  expect(f.writes).toHaveLength(0);
});

test("only the bell-only and all-off presets are offered", async ({ page }) => {
  await fixture(page);
  const presets = page.locator(".notification-settings");
  await expect(
    presets.getByRole("button", { name: "Current Behavior", exact: true }),
  ).toHaveCount(0);
  await expect(
    presets.getByRole("button", { name: "Bell Only", exact: true }),
  ).toHaveCount(1);
});

test("account event inherited label retains the broad account exception over an exact workspace event", async ({
  page,
}) => {
  await fixture(page, {
    initialRules: [
      {
        id: "account-all",
        scope: "all",
        recipient: "account",
        recipientId: "recipient-a",
        bell: false,
      },
      {
        id: "workspace-event",
        scope: "event",
        target: "visit.finish",
        recipient: "workspaceRole",
        recipientId: "assistant",
        bell: true,
      },
    ],
  });
  const editor = page.locator(".notification-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor
    .getByRole("tab", { name: "Recipients & Exceptions", exact: true })
    .click();
  await editor
    .getByLabel("Recipient Type", { exact: true })
    .selectOption("account");
  await editor
    .getByLabel("Select Account", { exact: true })
    .selectOption("recipient-a");
  await editor
    .getByLabel("Exception Scope", { exact: true })
    .selectOption("event");
  await editor
    .getByLabel("Event or Category", { exact: true })
    .selectOption("visit.finish");
  const field = editor.getByLabel(
    "Synthetic recipient · synthetic · Consultation completed — Notification Center",
    { exact: true },
  );
  await expect(field).toHaveValue("inherit");
  await expect(field.locator("..")).toContainText("Inherited: Disabled");
});

for (const count of [31, 101])
  test(`${count} account exceptions hydrate every safe account label within recipient lookup limits`, async ({
    page,
  }) => {
    const rules = Array.from({ length: count }, (_, index) => ({
      id: `rule-${index + 1}`,
      scope: "all",
      recipient: "account",
      recipientId: `account-${index + 1}`,
      bell: false,
    }));
    await fixture(page, { initialRules: rules });
    const requests: { ids: string[]; limit: number }[] = [];
    await page.route(
      "**/api/v1/staff/notification-settings/recipients?**",
      async (route) => {
        const params = new URL(route.request().url()).searchParams;
        if (!params.has("ids")) return route.fallback();
        const ids = params.get("ids")!.split(","),
          limit = Number(params.get("limit") || 30);
        requests.push({ ids, limit });
        if (ids.length > 100)
          return route.fulfill({
            status: 400,
            json: {
              error: {
                code: "invalid_request",
                message: "At most 100 selected accounts",
              },
            },
          });
        await route.fulfill({
          json: {
            data: {
              items: ids.slice(0, limit).map((id) => ({
                id,
                name: `Synthetic person ${id.slice(8)}`,
                username: `safe-user-${id.slice(8)}`,
                portal: "staff",
                workspaceRole: "assistant",
              })),
              hasMore: ids.length > limit,
            },
          },
        });
      },
    );
    const editor = page.locator(".notification-settings");
    await editor
      .getByRole("tab", { name: "Recipients & Exceptions", exact: true })
      .click();
    await expect(editor).toContainText(
      `Synthetic person ${count} · safe-user-${count}`,
    );
    expect(requests.length).toBe(Math.ceil(count / 100));
    expect(
      requests.every(
        (request) => request.ids.length <= 100 && request.limit === 100,
      ),
    ).toBe(true);
    await expect(editor).not.toContainText("Unavailable Account");
    await expect(editor).not.toContainText(`account-${count}`);
  });

test("cancel discards draft and ends edit mode, and rejected saves retain draft", async ({
  page,
}) => {
  const f = await fixture(page),
    editor = page.locator(".notification-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor.getByLabel("On-Screen Alert", { exact: true }).check();
  f.reject(500);
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(
    editor.getByLabel("On-Screen Alert", { exact: true }),
  ).toBeChecked();
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    editor.getByLabel("On-Screen Alert", { exact: true }),
  ).not.toBeChecked();
  await expect(
    editor.getByLabel("On-Screen Alert", { exact: true }),
  ).toBeDisabled();
});

test("account picker and decision history paginate through their dedicated safe APIs", async ({
  page,
}) => {
  const f = await fixture(page, { paginated: true }),
    editor = page.locator(".notification-settings");
  await editor
    .getByRole("tab", { name: "Preview & Testing", exact: true })
    .click();
  const picker = editor.locator(".notification-settings-account");
  await picker.getByRole("button", { name: "Next", exact: true }).click();
  await expect(
    picker.getByLabel("Select Account", { exact: true }),
  ).toContainText("Second synthetic recipient");
  expect(new URL(f.recipientRequests.at(-1)!).searchParams.get("offset")).toBe(
    "30",
  );
  await picker
    .getByLabel("Select Account", { exact: true })
    .selectOption("recipient-b");
  await picker.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(
    picker.getByLabel("Select Account", { exact: true }),
  ).toHaveValue("recipient-b");
  await editor
    .getByRole("tab", { name: "Notification History", exact: true })
    .click();
  const history = editor.locator(".notification-settings-history");
  await history
    .locator(":scope > .notification-settings-presets")
    .getByRole("button", { name: "Next", exact: true })
    .click();
  await expect(history).toContainText("Second-page policy decision");
  expect(new URL(f.historyRequests.at(-1)!).searchParams.get("before")).toBe(
    "page-two",
  );
  await history
    .locator(":scope > .notification-settings-presets")
    .getByRole("button", { name: "Previous", exact: true })
    .click();
  await expect(history).toContainText("Account exception");
  expect(f.writes).toHaveLength(0);
});

test("browser audio denial explains local playback failure without sending or saving", async ({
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
  const f = await fixture(page),
    editor = page.locator(".notification-settings");
  await editor
    .getByRole("button", { name: "Preview Sound on This Device", exact: true })
    .click();
  await expect(page.locator(".toast")).toContainText(
    "The browser did not allow sound",
  );
  await expect(editor).not.toContainText("The browser did not allow sound");
  expect(f.writes).toHaveLength(0);
  expect(f.previews).toHaveLength(0);
  expect(f.unexpected).toEqual([]);
});

test("all-off preset stays a draft until Save and retains the next-event boundary wording", async ({
  page,
}) => {
  const f = await fixture(page),
    editor = page.locator(".notification-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor.getByRole("button", { name: "All Off", exact: true }).click();
  await expect(
    editor.getByLabel("Automatic Notifications", { exact: true }),
  ).not.toBeChecked();
  expect(f.writes).toHaveLength(0);
  await editor
    .getByRole("tab", { name: "Preview & Testing", exact: true })
    .click();
  await expect(editor).toContainText("Saving applies it to future events");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.policy().enabled).toBe(false);
});

test("missing notification application access neither mounts editor nor fetches its policy", async ({
  page,
}) => {
  const f = await fixture(page, { level: 0 });
  await expect(page.locator(".notification-settings")).toHaveCount(0);
  expect(f.settingsReads).toHaveLength(0);
});

for (const options of [{ level: 1 }])
  test(`notification policy respects access ${JSON.stringify(options)}`, async ({
    page,
  }) => {
    const f = await fixture(page, options),
      editor = page.locator(".notification-settings");
    const edit = editor.getByRole("button", { name: "Edit", exact: true });
    if (options.closed || options.dataClosed) await expect(edit).toHaveCount(0);
    else await expect(edit).toBeDisabled();
    await editor
      .getByRole("tab", { name: "Notification History", exact: true })
      .click();
    await expect(editor).toContainText("Account exception");
    expect(f.writes).toHaveLength(0);
  });
