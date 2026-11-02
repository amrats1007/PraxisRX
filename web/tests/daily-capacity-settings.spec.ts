import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    level?: number;
    closed?: boolean;
    failure?: number;
    empty?: boolean;
  } = {},
) {
  const settings: any = {
    _versions: { schedule: 7 },
    schedule: {
      weeklyHours: options.empty
        ? []
        : [
            { day: 0, opens: "09:00", closes: "17:00" },
            { day: 2, opens: "10:00", closes: "18:00" },
          ],
      retained: { keep: true },
      visitTypes: [
        {
          id: "consult",
          nameAr: "كشف",
          nameEn: "Consultation",
          enabled: true,
          durationMinutes: 15,
          priceMinor: 20000,
        },
        {
          id: "review",
          nameAr: "متابعة",
          nameEn: "Review",
          enabled: true,
          durationMinutes: 10,
          priceMinor: 7500,
        },
        {
          id: "retired",
          nameAr: "قديم",
          nameEn: "Retired",
          enabled: false,
          durationMinutes: 20,
          priceMinor: 10000,
        },
      ],
      dailyLimits: [
        {
          day: 0,
          normal: 12,
          urgent: 0,
          extra: "keep",
          visitTypes: [
            { visitType: "consult", normal: 5, urgent: 1, extra: "keep" },
            { visitType: "retired", normal: 3 },
          ],
        },
        { day: 2, normal: 20, urgent: 3 },
        { day: 5, normal: 4, urgent: 0 },
      ],
      portalLimits: { daily: 8, total: 20 },
    },
  };
  const writes: any[] = [];
  let failure = options.failure || 0;
  let readFailure = false;
  let sendEvent: ((event: string) => void) | undefined;
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    options.lang || "en",
  );
  await page.routeWebSocket("**/api/v1/staff/events", (socket) => {
    sendEvent = (event) => socket.send(event);
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    let data: any = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = { clinic: { nameAr: "عيادة", nameEn: "Clinic" }, policies: [] };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "fixture",
          name: "Fixture",
          portal: "staff",
          workspaceRole: "admin",
          permissions: ["*"],
          applicationLevels: { "daily-capacity": options.level ?? 5 },
        },
        csrf: "fixture",
      };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/data-access"))
      data = {
        closed: !!options.closed,
        version: 0,
        canClose: false,
        canOpen: false,
      };
    else if (path.endsWith("/staff/settings")) {
      if (readFailure)
        return route.fulfill({
          status: 503,
          json: {
            error: { code: "unavailable", message: "Refresh unavailable" },
          },
        });
      data = settings;
    } else if (
      path.endsWith("/settings/schedule") &&
      request.method() === "PUT"
    ) {
      const body = request.postDataJSON();
      writes.push(body);
      if (failure) {
        const status = failure;
        failure = 0;
        if (status === 409) {
          settings._versions.schedule++;
          settings.schedule.weeklyHours[0].opens = "08:45";
        }
        return route.fulfill({
          status,
          json: {
            error: {
              code: status === 409 ? "conflict" : "unavailable",
              message: "Save failed. Reload or retry.",
            },
          },
        });
      }
      if (body.version !== settings._versions.schedule)
        return route.fulfill({
          status: 409,
          json: { error: { code: "conflict", message: "Stale version" } },
        });
      settings.schedule = structuredClone(body.value);
      settings._versions.schedule++;
      data = { value: settings.schedule, version: settings._versions.schedule };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/daily-capacity");
  return {
    settings,
    writes,
    connected: () => !!sendEvent,
    failReads: () => {
      readFailure = true;
    },
    recoverReads: () => {
      readFailure = false;
    },
    publish: () =>
      sendEvent?.(
        JSON.stringify({ action: "settings.update", resource: "schedule" }),
      ),
  };
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} weekday selection and independent saves preserve other days and hidden type limits`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({
      width: lang === "ar" ? 390 : 1440,
      height: 1000,
    });
    const f = await fixture(page, { lang });
    const initial = structuredClone(f.settings.schedule);
    await expect(page.locator(".daily-capacity-day-select")).toHaveCount(7);
    const normal = page.getByLabel(
      lang === "ar"
        ? "الحد اليومي للزيارات العادية يوم الأحد"
        : "Sunday daily normal limit",
      { exact: true },
    );
    await expect(normal).toBeDisabled();
    await page
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    expect(f.writes).toHaveLength(0);
    await normal.fill("14");
    await expect(
      page.locator(".daily-capacity-day-select").nth(2),
    ).toBeDisabled();
    await page.getByRole("searchbox").fill("Review");
    await expect(page.locator(".daily-capacity-type-row")).toHaveCount(1);
    await page
      .getByLabel(
        lang === "ar"
          ? "الحد اليومي للزيارات العاجلة لنوع الزيارة متابعة يوم الأحد"
          : "Sunday urgent limit: Review",
        { exact: true },
      )
      .fill("0");
    await page
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0]).toEqual({
      version: 7,
      value: {
        ...initial,
        dailyLimits: [
          {
            ...initial.dailyLimits[0],
            normal: 14,
            visitTypes: [
              ...initial.dailyLimits[0].visitTypes,
              { visitType: "review", urgent: 0 },
            ],
          },
          initial.dailyLimits[1],
          initial.dailyLimits[2],
        ],
      },
    });
    await expect(
      page.getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      }),
    ).toBeEnabled();
    await page.getByRole("searchbox").clear();
    await page.locator(".daily-capacity-day-select").nth(2).click();
    await expect(
      page.getByLabel(
        lang === "ar"
          ? "الحد اليومي للزيارات العادية يوم الثلاثاء"
          : "Tuesday daily normal limit",
        { exact: true },
      ),
    ).toHaveValue("20");
    await page.locator(".daily-capacity-day-select").nth(5).click();
    await expect(
      page.getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      }),
    ).toBeDisabled();
    await page.locator(".daily-capacity-day-select").first().click();
    expect(
      await page
        .locator(".daily-capacity-settings")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBeTruthy();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: testInfo.outputPath(`daily-capacity-${lang}.png`),
      fullPage: true,
    });
  });
}

test("cancel restores totals and disabled-type limits; blank saves unlimited while zero stays explicit", async ({
  page,
}) => {
  const f = await fixture(page);
  const total = page.getByLabel("Sunday daily normal limit", { exact: true });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await total.clear();
  await page
    .getByLabel("Show visit types", { exact: true })
    .selectOption("disabled");
  await page
    .getByLabel("Sunday normal limit: Retired", { exact: true })
    .fill("0");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(total).toHaveValue("12");
  await expect(
    page.getByLabel("Sunday normal limit: Retired", { exact: true }),
  ).toHaveValue("3");
  expect(f.writes).toHaveLength(0);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await total.clear();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].value.dailyLimits[0]).not.toHaveProperty("normal");
  expect(f.writes[0].value.dailyLimits[0].urgent).toBe(0);
});

for (const failure of [503, 409]) {
  test(`${failure} retains the draft and permits explicit recovery`, async ({
    page,
  }) => {
    const f = await fixture(page, { failure });
    const total = page.getByLabel("Sunday daily normal limit", { exact: true });
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await total.fill("17");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Save failed. Reload or retry.")).toBeVisible();
    await expect(total).toHaveValue("17");
    if (failure === 409) {
      await expect(
        page.getByRole("button", { name: "Save", exact: true }),
      ).toBeDisabled();
      await page
        .getByRole("button", { name: "Load latest and discard edit" })
        .click();
      await expect(total).toHaveValue("12");
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      await total.fill("17");
    }
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => f.writes.length).toBe(2);
    await expect(
      page.getByRole("button", { name: "Edit", exact: true }),
    ).toBeVisible();
    if (failure === 409)
      expect(f.writes[1].value.weeklyHours[0].opens).toBe("08:45");
  });
}

for (const options of [{ level: 1 }, { level: 2 }, { closed: true }]) {
  test(`read-only access and closed settings block edits ${JSON.stringify(options)}`, async ({
    page,
  }) => {
    const f = await fixture(page, options);
    await expect(
      page.getByRole("button", { name: "Edit", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByLabel("Sunday daily normal limit", { exact: true }),
    ).toBeDisabled();
    expect(f.writes).toHaveLength(0);
  });
}

test("failed background reads and newer settings retain the edit until explicit discard", async ({
  page,
}) => {
  const f = await fixture(page);
  await expect.poll(f.connected).toBeTruthy();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const total = page.getByLabel("Sunday daily normal limit", { exact: true });
  await total.fill("16");
  f.failReads();
  f.publish();
  await expect(
    page.getByText("Refresh unavailable", { exact: true }),
  ).toBeVisible();
  await expect(total).toHaveValue("16");
  f.recoverReads();
  f.settings._versions.schedule++;
  f.settings.schedule.dailyLimits[0].normal = 21;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(total).toHaveValue("16");
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Load latest and discard edit" })
    .click();
  await expect(total).toHaveValue("21");
  expect(f.writes).toHaveLength(0);
});

test("offline retains the draft and prevents saving", async ({
  page,
  context,
}) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByLabel("Sunday daily normal limit", { exact: true })
    .fill("18");
  await context.setOffline(true);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByLabel("Sunday daily normal limit", { exact: true }),
  ).toHaveValue("18");
  await context.setOffline(false);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  expect(f.writes).toHaveLength(0);
});

test("Enter in visit-type search filters without saving the day", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByLabel("Sunday daily normal limit", { exact: true })
    .fill("18");
  const search = page.getByRole("searchbox", { name: "Search visit types" });
  const form = page.locator(".daily-capacity-details form");
  await form.evaluate((element) => {
    element.setAttribute("data-submitted", "false");
    element.addEventListener("submit", () =>
      element.setAttribute("data-submitted", "true"),
    );
  });
  await search.fill("Review");
  await search.press("Enter");
  await expect(form).toHaveAttribute("data-submitted", "false");
  await expect(page.locator(".daily-capacity-type-row")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeVisible();
  expect(f.writes).toHaveLength(0);
});

test("no working days explains the next step without changing saved quotas", async ({
  page,
}) => {
  const f = await fixture(page, { empty: true });
  await expect(
    page.getByText(
      "Set working days in Clinic hours before editing booking capacity.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toBeDisabled();
  expect(f.writes).toHaveLength(0);
});
