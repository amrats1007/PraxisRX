import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { expectSelectionPromptCentered } from "./helpers/administration-layout";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    level?: number;
    closed?: boolean;
    failure?: number;
    empty?: boolean;
    select?: boolean;
    extraTypes?: number;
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
        ...Array.from({ length: options.extraTypes ?? 0 }, (_, index) => ({
          id: `type-${index}`,
          nameAr: `زيارة ${index}`,
          nameEn: `Visit ${index}`,
          enabled: true,
          durationMinutes: 15,
          priceMinor: 20000,
        })),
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
          applicationLevels: { "booking-capacity": options.level ?? 5 },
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
  if (options.select !== false)
    await page.locator(".daily-capacity-day-select").first().click();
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

test("daily capacity starts unselected and preserves edits across pages", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const f = await fixture(page, { select: false, extraTypes: 20 });
  const sidebar = page.locator(".daily-capacity-sidebar");
  const details = page.locator(".daily-capacity-details");
  const header = details.locator(".card-title");
  const prompt = details.getByRole("status");
  await expect(
    prompt.getByRole("heading", { name: "Select a Day" }),
  ).toBeVisible();
  await expect(prompt.locator("svg")).toBeVisible();
  await expectSelectionPromptCentered(prompt);
  await page.setViewportSize({ width: 390, height: 900 });
  await expectSelectionPromptCentered(prompt);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(sidebar.getByRole("row")).toHaveCount(8);
  await expect(sidebar).toHaveCSS("padding", "8px");
  await expect(details.getByRole("button", { name: "Edit" })).toHaveCount(0);
  const titlePosition = await header.boundingBox();
  await sidebar.getByRole("button", { name: "Sunday" }).click();
  expect(await header.boundingBox()).toEqual(titlePosition);
  await expect(prompt).toHaveCount(0);
  const rows = details.locator(".daily-capacity-type-row");
  const consult = details.getByLabel("Sunday normal limit: Consultation", {
    exact: true,
  });
  await expect(consult).toBeDisabled();
  await expect(rows).toHaveCount(10);
  await details.getByRole("button", { name: "Edit" }).click();
  await consult.fill("6");
  await expect(sidebar.getByRole("button", { name: "Tuesday" })).toBeDisabled();
  await sidebar.getByText("Working Day").last().click();
  await expect(consult).toHaveValue("6");
  const next = details.getByRole("button", { name: "Next Page" });
  const previous = details.getByRole("button", { name: "Previous Page" });
  await next.click();
  await expect(rows).toHaveCount(10);
  await details
    .getByLabel("Sunday urgent limit: Visit 8", { exact: true })
    .fill("2");
  await next.click();
  await expect(rows).toHaveCount(2);
  await expect(next).toBeDisabled();
  await previous.click();
  await previous.click();
  await expect(consult).toHaveValue("6");
  await details.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].value.dailyLimits[0].visitTypes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ visitType: "consult", normal: 6 }),
      expect.objectContaining({ visitType: "type-8", urgent: 2 }),
    ]),
  );
  await next.click();
  await details.getByRole("searchbox").fill("Consultation");
  await expect(rows).toHaveCount(1);
  await expect(previous).toHaveCount(0);
});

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
    const workspace = page.locator(".daily-capacity-settings");
    const sidebar = workspace.locator(".daily-capacity-sidebar");
    const details = workspace.locator(".daily-capacity-details");
    await expect(sidebar.getByRole("row").nth(1)).toContainText(
      lang === "ar" ? "عادية 12" : "Normal 12",
    );
    await expect(workspace).not.toHaveClass(/\bcard\b/);
    await expect(sidebar).toHaveClass(/\badmin-panel\b/);
    await expect(details).toHaveClass(/\badmin-panel\b/);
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
    await expect(
      details.getByLabel(lang === "ar" ? "نسخ السعة من" : "Copy Capacity From"),
    ).toBeVisible();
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
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      const [rail, panel] = await workspace.evaluate((element) => {
        window.scrollTo({ top: 0, behavior: "instant" });
        return [".daily-capacity-sidebar", ".daily-capacity-details"].map(
          (selector) =>
            element.querySelector(selector)!.getBoundingClientRect().toJSON(),
        );
      });
      if (width === 390) {
        expect(panel.x).toBeCloseTo(rail.x);
        expect(panel.width).toBeCloseTo(rail.width);
        expect(panel.y).toBeGreaterThan(rail.y + rail.height);
      } else {
        expect(panel.y).toBeCloseTo(rail.y);
        const [left, right] = lang === "ar" ? [panel, rail] : [rail, panel];
        expect(right.x).toBeGreaterThan(left.x + left.width);
      }
      expect(
        await workspace.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBeTruthy();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBeTruthy();
      await page.screenshot({
        path: testInfo.outputPath(`daily-capacity-${lang}-${width}.png`),
        fullPage: true,
      });
    }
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
    .getByLabel("Show Visit Types", { exact: true })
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

test("the working week follows desktop scrolling beside the daily limits", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 760 });
  await fixture(page, { lang: "ar", extraTypes: 20 });
  const sidebar = page.locator(".daily-capacity-sidebar");
  const navigation = page.locator(
    ".daily-capacity-settings .admin-editor-navigation",
  );
  await expect(page.locator(".daily-capacity-type-row")).toHaveCount(10);

  await page.evaluate(() => window.scrollTo({ top: 420, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(420);
  const sidebarTop = () =>
    sidebar.evaluate((element) => element.getBoundingClientRect().top);
  const pinnedTop = await sidebarTop();
  expect(pinnedTop).toBeGreaterThanOrEqual(0);
  await expect(sidebar).toBeInViewport({ ratio: 1 });

  await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
  expect(await sidebarTop()).toBeCloseTo(pinnedTop);

  await page.setViewportSize({ width: 390, height: 850 });
  await expect(navigation).toHaveCSS("position", "static");
});

test("weekday summary shows saved daily totals, including zero and unlimited", async ({
  page,
}) => {
  const f = await fixture(page, { select: false });
  const sidebar = page.locator(".daily-capacity-sidebar");
  const sunday = sidebar.getByRole("row").filter({ hasText: "Sunday" });
  const monday = sidebar.getByRole("row").filter({ hasText: "Monday" });
  const friday = sidebar.getByRole("row").filter({ hasText: "Friday" });
  await expect(sunday).toContainText("Normal 12");
  await expect(sunday).toContainText("Urgent 0");
  await expect(monday).toContainText("Closed");
  await expect(friday).not.toContainText("Normal 4");
  await page.setViewportSize({ width: 320, height: 850 });
  await expect(sunday).toHaveCSS("display", "table-row");
  const { scrollWidth, clientWidth } = await sidebar
    .getByRole("region")
    .evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  await sunday.getByRole("button", { name: "Sunday" }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Sunday daily normal limit", { exact: true }).clear();
  await expect(sunday).toContainText("Normal 12");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(sunday).toContainText("Normal No limit");
  await expect(sunday).toContainText("Urgent 0");
  expect(f.writes).toHaveLength(1);
});

test("mobile capacity shows a plain week heading and keeps edit actions near their headings", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await fixture(page, { select: false });
  const workspace = page.locator(".daily-capacity-settings");
  const weekHeading = workspace.locator(".daily-capacity-sidebar .card-title");
  await expect(
    weekHeading.getByRole("heading", { name: "Working Week" }),
  ).toBeInViewport();
  await expect(weekHeading.locator("svg")).toHaveCount(0);
  await expect(workspace.getByRole("navigation")).toHaveCount(0);
  const portal = page.locator(".booking-capacity-portal");
  await portal.locator(".card-title").scrollIntoViewIfNeeded();
  await expect(
    portal.getByRole("heading", { name: "Patient Portal Booking Limits" }),
  ).toBeInViewport();
  await expect(
    portal
      .locator(".card-title")
      .getByRole("button", { name: "Edit Portal Limits" }),
  ).toBeInViewport();
  await page.getByRole("button", { name: "Sunday", exact: true }).click();
  const dayHeader = page.locator(".daily-capacity-day-header");
  await dayHeader.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    page.getByLabel("Sunday daily normal limit", { exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeInViewport();
});

test("copying a working day updates only the destination draft until saved", async ({
  page,
}) => {
  const f = await fixture(page);
  const initial = structuredClone(f.settings.schedule);
  const edit = page.getByRole("button", { name: "Edit", exact: true });
  const source = page.getByLabel("Copy Capacity From");
  const copy = page.getByRole("button", { name: "Copy to Draft" });
  const consult = page.getByLabel("Sunday normal limit: Consultation");

  await edit.click();
  await expect(source.locator("option")).toHaveText([
    "Choose a working day",
    "Tuesday",
  ]);
  await expect(copy).toBeDisabled();
  await source.selectOption({ label: "Tuesday" });
  await copy.click();
  await expect(consult).toHaveValue("");
  await page.getByLabel("Show Visit Types").selectOption("disabled");
  await expect(page.getByLabel("Sunday normal limit: Retired")).toHaveValue(
    "3",
  );
  expect(f.writes).toHaveLength(0);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByLabel("Show Visit Types").selectOption("enabled");
  await expect(consult).toHaveValue("5");

  await page
    .locator(".daily-capacity-sidebar")
    .getByRole("button", { name: "Tuesday" })
    .click();
  await edit.click();
  await source.selectOption({ label: "Sunday" });
  await copy.click();
  await expect(page.getByLabel("Tuesday daily urgent limit")).toHaveValue("0");
  await expect(
    page.getByLabel("Tuesday normal limit: Consultation"),
  ).toHaveValue("5");
  expect(f.writes).toHaveLength(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toEqual({
    version: 7,
    value: {
      ...initial,
      dailyLimits: [
        initial.dailyLimits[0],
        {
          day: 2,
          normal: 12,
          urgent: 0,
          visitTypes: [{ visitType: "consult", normal: 5, urgent: 1 }],
        },
        initial.dailyLimits[2],
      ],
    },
  });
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
        .getByRole("button", { name: "Load Latest and Discard Edits" })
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

for (const options of [{ level: 1 }, { level: 2 }]) {
  test(`permissions below Edit block changes to existing capacity ${JSON.stringify(options)}`, async ({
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
    .getByRole("button", { name: "Load Latest and Discard Edits" })
    .click();
  await expect(total).toHaveValue("21");
  expect(f.writes).toHaveLength(0);
});

test("an unreachable clinic server retains the limit draft and prevents saving", async ({
  page,
  context,
}) => {
  await page.clock.install();
  const f = await fixture(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByLabel("Sunday daily normal limit", { exact: true })
    .fill("18");
  await context.setOffline(true);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await page.route("**/api/v1/setup", (route) =>
    route.abort("internetdisconnected"),
  );
  await page.clock.fastForward(15_001);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByLabel("Sunday daily normal limit", { exact: true }),
  ).toHaveValue("18");
  await page.unroute("**/api/v1/setup");
  await context.setOffline(false);
  await page.clock.fastForward(15_001);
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
  const search = page.getByRole("searchbox", { name: "Search Visit Types" });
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
