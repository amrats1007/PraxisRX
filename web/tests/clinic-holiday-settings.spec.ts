import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

const rules = {
  directVisit: false,
  receptionBooking: false,
  attendance: false,
  guardianRequest: false,
  followupBooking: false,
  bookingApproval: false,
  reschedule: false,
};
const schedule = {
  days: [0],
  opens: "09:00",
  closes: "16:00",
  weeklyHours: [{ day: 0, opens: "09:00", closes: "16:00" }],
  workday: { startsAt: "12:00", endsAt: "22:00", endsNextDay: false },
  visitTypes: [
    {
      id: "exam",
      nameAr: "كشف",
      nameEn: "Examination",
      enabled: true,
      durationMinutes: 20,
      priceMinor: 25000,
    },
  ],
  dailyLimits: [{ day: 0, normal: 12, urgent: 2 }],
  portalLimits: { daily: 5, total: 20 },
  retainedExtension: { value: "keep" },
  holidayCalendar: {
    dayBasis: "workday",
    defaults: { ...rules },
    entries: [
      {
        id: "eid",
        name: "أجازة العيد",
        kind: "date",
        startDate: "2027-03-10",
        enabled: true,
        customized: false,
      },
    ],
  },
};

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    permissions?: string[];
    closed?: boolean;
    workday?: boolean;
    calendar?: boolean;
    minimalCalendar?: boolean;
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    options.lang || "en",
  );
  let value: any = structuredClone(schedule),
    version = 11,
    failure = 0;
  if (options.workday === false) delete value.workday;
  if (options.calendar === false) delete value.holidayCalendar;
  if (options.minimalCalendar) value.holidayCalendar = { entries: [] };
  const writes: any[] = [],
    previews: string[] = [];
  let socket: WebSocketRoute | undefined;
  const permissions = options.permissions || ["*"];
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.replace("/api/v1", "");
    let data: any = [];
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/staff/auth/me")
      data = {
        actor: {
          id: "holiday-admin",
          portal: "staff",
          workspaceRole: "admin",
          name: "Synthetic admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "holiday-fixture",
      };
    else if (path === "/public/clinic")
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Synthetic clinic" },
        visitTypes: schedule.visitTypes,
        policies: [],
      };
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions).map((state) =>
        state.id === "hours" ? { ...state, closed: !!options.closed } : state,
      );
    else if (path === "/staff/settings")
      data = { schedule: value, _versions: { schedule: version } };
    else if (
      path === "/staff/settings/schedule" &&
      request.method() === "PUT"
    ) {
      writes.push(request.postDataJSON());
      if (failure)
        return route.fulfill({
          status: failure,
          json: {
            error: {
              code: failure === 409 ? "conflict" : "request_failed",
              message: "Synthetic save rejected",
            },
          },
        });
      expect(request.postDataJSON().version).toBe(version);
      value = structuredClone(request.postDataJSON().value);
      version++;
      data = { value, version };
    } else if (path === "/staff/holidays/availability") {
      previews.push(request.url());
      const date = url.searchParams.get("from");
      data = {
        action: "receptionBooking",
        dayBasis: "workday",
        workdayConfigured: options.workday !== false,
        today: "2027-03-10",
        operatingDay: "2027-03-10",
        days: [
          {
            date,
            holiday: true,
            allowed: false,
            holidayNames: ["أجازة العيد", "إغلاق أسبوعي"],
            actions: { ...rules, attendance: true },
            ...(permissions.includes("*") ||
            permissions.includes("appointments.manage")
              ? {
                  bookingCount: 1,
                  appointments: [
                    {
                      id: "existing",
                      patientName: "Existing Synthetic",
                      bookingDay: date,
                    },
                  ],
                }
              : {}),
          },
        ],
      };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/hours?section=holidays");
  return {
    writes,
    previews,
    value: () => value,
    reject: (status: number) => {
      failure = status;
    },
    remote: () => {
      version++;
      value = { ...value, retainedExtension: { value: "remote" } };
      socket?.send(
        JSON.stringify({ action: "settings.update", resource: "schedule" }),
      );
    },
  };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} holidays keep independent rules and sibling schedule fields`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await fixture(page, { lang });
    const editor = page.locator(".clinic-holiday-settings"),
      entry = editor.locator(".clinic-holiday-entry").first();
    const name = entry.getByLabel(ar ? "اسم الأجازة" : "Holiday Name", {
      exact: true,
    });
    const intro = editor.locator(".holiday-intro");
    const policyNote = editor.locator(".holiday-policy-note");
    await expect(name).toBeDisabled();
    await expect(intro.locator(".admin-status")).toHaveCount(0);
    await expect(policyNote).toHaveCSS("margin-block-start", "24px");
    await editor
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await name.fill("أجازة مخصصة");
    await expect(intro.locator(".admin-status")).toHaveCount(0);
    await editor
      .locator(".holiday-default-rules")
      .getByRole("checkbox", {
        name: ar
          ? "السماح بحجز متابعة الطبيب"
          : "Allow Doctor Follow-Up Booking",
        exact: true,
      })
      .check();
    await entry
      .getByLabel(
        ar ? "تخصيص قواعد هذه الأجازة" : "Customize This Holiday's Rules",
        { exact: true },
      )
      .check();
    await entry
      .getByLabel(ar ? "تسجيل حضور حجز سابق" : "Existing Booking Attendance", {
        exact: true,
      })
      .selectOption("allow");
    await entry
      .getByLabel(
        ar
          ? "التكرار السنوي الميلادي"
          : "Repeat annually on the Gregorian date",
        { exact: true },
      )
      .check();
    await editor
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].version).toBe(11);
    expect(f.value()).toMatchObject({
      ...schedule,
      holidayCalendar: {
        defaults: { ...rules, followupBooking: true },
        entries: [
          {
            id: "eid",
            name: "أجازة مخصصة",
            annual: true,
            customized: true,
            overrides: { attendance: "allow" },
          },
        ],
      },
    });
    await expect(name).toBeDisabled();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({
      path: test.info().outputPath(`holidays-${lang}-desktop-light.png`),
      fullPage: true,
    });
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
    });
    await page.screenshot({
      path: test.info().outputPath(`holidays-${lang}-desktop-dark.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: ar ? 390 : 320, height: 844 });
    const heading = (await intro.boundingBox())!;
    const note = (await policyNote.boundingBox())!;
    expect(note.y - (heading.y + heading.height)).toBeCloseTo(24);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`holidays-${lang}-mobile-dark.png`),
      fullPage: true,
    });
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
    });
    await page.screenshot({
      path: test.info().outputPath(`holidays-${lang}.png`),
      fullPage: true,
    });
  });

test("failed saves and a remote schedule version preserve the holiday draft", async ({
  page,
}) => {
  const f = await fixture(page),
    editor = page.locator(".clinic-holiday-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  const name = editor.getByLabel("Holiday Name", { exact: true });
  await name.fill("Local unsaved holiday");
  f.reject(500);
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(name).toHaveValue("Local unsaved holiday");
  f.reject(409);
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(2);
  f.remote();
  await expect(
    editor.getByRole("button", { name: "Load Latest Version", exact: true }),
  ).toBeVisible();
  await expect(name).toHaveValue("Local unsaved holiday");
  await expect(
    editor.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
});

test("preview shows all effective rules and permitted booking details without changing the draft", async ({
  page,
}) => {
  const f = await fixture(page),
    preview = page.locator(".clinic-holiday-preview");
  await preview.getByLabel("Preview Date", { exact: true }).fill("10/03/2027");
  await expect(preview).toContainText("أجازة العيد");
  await expect(preview).toContainText("إغلاق أسبوعي");
  await expect(preview.locator(".holiday-preview-rule")).toHaveCount(7);
  await expect(preview).toContainText("Existing Synthetic");
  expect(new URL(f.previews.at(-1)!).searchParams.get("action")).toBe(
    "receptionBooking",
  );
  expect(f.writes).toHaveLength(0);
});

test("hours lock prevents holiday changes while preview remains readable", async ({
  page,
}) => {
  const f = await fixture(page, { closed: true });
  await expect(
    page
      .locator(".clinic-holiday-settings")
      .getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await expect(
    page
      .locator(".clinic-holiday-preview")
      .getByLabel("Preview Date", { exact: true }),
  ).toBeEnabled();
  expect(f.writes).toHaveLength(0);
});

test("settings-only preview omits affected patients and explains the workday fallback", async ({
  page,
}) => {
  await fixture(page, {
    permissions: ["settings.manage", "settings.create"],
    workday: false,
  });
  const preview = page.locator(".clinic-holiday-preview");
  await preview.getByLabel("Preview Date", { exact: true }).fill("10/03/2027");
  await expect(preview).toContainText("calendar day");
  await expect(preview).not.toContainText("Existing Synthetic");
  await expect(preview).not.toContainText("Affected Bookings: 1");
});

test("date range and weekly holiday forms retain stable IDs and use independent presets", async ({
  page,
}) => {
  const f = await fixture(page),
    editor = page.locator(".clinic-holiday-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor
    .getByRole("button", { name: "Add Holiday", exact: true })
    .click();
  let added = editor.locator(".clinic-holiday-entry").last();
  await added.getByLabel("Holiday Name", { exact: true }).fill("Range holiday");
  await added.getByLabel("Holiday Type", { exact: true }).selectOption("range");
  await added.getByLabel("Start Date", { exact: true }).fill("11/03/2027");
  await added.getByLabel("End Date", { exact: true }).fill("13/03/2027");
  await added
    .getByLabel("Customize This Holiday's Rules", { exact: true })
    .check();
  await added
    .getByLabel("Holiday Preset", { exact: true })
    .selectOption("attendance");
  await editor
    .getByRole("button", { name: "Add Holiday", exact: true })
    .click();
  added = editor.locator(".clinic-holiday-entry").last();
  await added
    .getByLabel("Holiday Name", { exact: true })
    .fill("Weekly holiday");
  await added
    .getByLabel("Holiday Type", { exact: true })
    .selectOption("weekly");
  await added.getByRole("checkbox", { name: "Friday", exact: true }).check();
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  const entries = f.value().holidayCalendar.entries;
  expect(entries[0].id).toBe("eid");
  expect(entries[1]).toMatchObject({
    kind: "range",
    startDate: "2027-03-11",
    endDate: "2027-03-13",
    customized: true,
    overrides: {
      ...Object.fromEntries(Object.keys(rules).map((key) => [key, "deny"])),
      attendance: "allow",
    },
  });
  expect(entries[2]).toMatchObject({
    kind: "weekly",
    weekdays: [5],
    customized: false,
  });
  expect(entries[1].id).not.toBe(entries[2].id);
});

test("cancel discards a deletion and explicit save removes only the selected holiday", async ({
  page,
}) => {
  const f = await fixture(page);
  let editor = page.locator(".clinic-holiday-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor
    .getByRole("button", { name: "Delete Holiday", exact: true })
    .click();
  await expect(editor.locator(".clinic-holiday-entry")).toHaveCount(0);
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page).toHaveURL(/\/staff\/admin\/hours\?section=holidays$/);
  expect(f.writes).toHaveLength(0);
  await page.goto("/staff/admin/hours?section=holidays");
  editor = page.locator(".clinic-holiday-settings");
  await expect(editor.getByLabel("Holiday Name", { exact: true })).toHaveValue(
    "أجازة العيد",
  );
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor
    .getByRole("button", { name: "Delete Holiday", exact: true })
    .click();
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.value()).toEqual({
    ...schedule,
    holidayCalendar: { ...schedule.holidayCalendar, entries: [] },
  });
});

test("edit authority does not grant adding or deleting holidays", async ({
  page,
}) => {
  await fixture(page, { permissions: ["settings.manage"] });
  const editor = page.locator(".clinic-holiday-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    editor.getByLabel("Holiday Name", { exact: true }),
  ).toBeEnabled();
  await expect(
    editor.getByRole("button", { name: "Add Holiday", exact: true }),
  ).toBeDisabled();
  await expect(
    editor.getByRole("button", { name: "Delete Holiday", exact: true }),
  ).toBeDisabled();
});

test("create-only authority cannot initialize a holiday calendar in a saved schedule", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["settings.create"],
    calendar: false,
  });
  const editor = page.locator(".clinic-holiday-settings");
  await expect(
    editor.getByLabel("Holiday Day Basis", { exact: true }),
  ).toBeDisabled();
  await expect(
    editor.getByRole("button", { name: "Add Holiday", exact: true }),
  ).toBeDisabled();
  await expect(
    editor.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  expect(f.writes).toHaveLength(0);
});

test("create-only authority appends holidays without editing the saved calendar or entries", async ({
  page,
}) => {
  const f = await fixture(page, { permissions: ["settings.create"] });
  const editor = page.locator(".clinic-holiday-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    editor.getByLabel("Holiday Day Basis", { exact: true }),
  ).toBeDisabled();
  await expect(
    editor.getByLabel("Holiday Name", { exact: true }),
  ).toBeDisabled();
  await expect(
    editor.getByRole("button", { name: "Delete Holiday", exact: true }),
  ).toBeDisabled();
  await editor
    .getByRole("button", { name: "Add Holiday", exact: true })
    .click();
  await editor
    .locator(".clinic-holiday-entry")
    .last()
    .getByLabel("Holiday Name", { exact: true })
    .fill("Appended holiday");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.value().holidayCalendar.entries).toHaveLength(2);
  expect(f.value().holidayCalendar.entries[0]).toEqual(
    schedule.holidayCalendar.entries[0],
  );
  expect(f.value().holidayCalendar.defaults).toEqual(rules);
  expect(f.value().holidayCalendar.dayBasis).toBe("workday");
});

test("adding to a calendar with omitted optional rules preserves its parent policy", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["settings.create"],
    minimalCalendar: true,
  });
  const editor = page.locator(".clinic-holiday-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    editor.getByLabel("Holiday Day Basis", { exact: true }),
  ).toHaveValue("workday");
  await expect(
    editor.locator(".holiday-default-rules input:checked"),
  ).toHaveCount(0);
  await editor
    .getByRole("button", { name: "Add Holiday", exact: true })
    .click();
  await editor
    .getByLabel("Holiday Name", { exact: true })
    .fill("Minimal policy append");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.value().holidayCalendar).not.toHaveProperty("defaults");
  expect(f.value().holidayCalendar).not.toHaveProperty("dayBasis");
  expect(f.value().holidayCalendar.entries[0].name).toBe(
    "Minimal policy append",
  );
});
