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
    closedItem?: boolean;
    failure?: number;
    empty?: boolean;
    select?: boolean;
    extraTypes?: number;
  } = {},
) {
  const lang = options.lang || "en";
  const schedule: any = {
    weeklyHours: [{ day: 0, opens: "09:00", closes: "17:00" }],
    retained: { imported: true },
    visitTypes: options.empty
      ? []
      : [
          {
            id: "consult",
            nameAr: "كشف",
            nameEn: "Consultation",
            durationMinutes: 15,
            urgentDurationMinutes: 15,
            priceMinor: 20000,
            urgentPriceMinor: 35000,
            enabled: true,
            doctorFollowup: false,
            requiredFields: ["weight"],
            extra: { keep: true },
          },
          {
            id: "review",
            nameAr: "متابعة",
            nameEn: "Review",
            durationMinutes: 10,
            urgentDurationMinutes: 10,
            priceMinor: 7500,
            urgentPriceMinor: 0,
            enabled: true,
            doctorFollowup: true,
          },
          {
            id: "retired",
            nameAr: "قديم",
            nameEn: "Retired",
            durationMinutes: 20,
            priceMinor: 5000,
            enabled: false,
          },
        ],
    dailyLimits: [
      {
        day: 0,
        normal: 12,
        urgent: 4,
        retained: true,
        visitTypes: [
          { visitType: "consult", normal: 5 },
          { visitType: "review", urgent: 2 },
        ],
      },
    ],
    portalLimits: {
      daily: 8,
      total: 20,
      visitTypes: [
        { visitType: "consult", daily: 3 },
        { visitType: "review", daily: 1 },
      ],
    },
  };
  schedule.visitTypes.push(
    ...Array.from({ length: options.extraTypes ?? 0 }, (_, index) => ({
      id: `type-${index}`,
      nameAr: `زيارة ${index}`,
      nameEn: `Visit ${index}`,
      durationMinutes: 15,
      priceMinor: 20000,
      enabled: true,
    })),
  );
  const settings = { schedule, _versions: { schedule: 7 } };
  const writes: any[] = [];
  let failure = options.failure || 0;
  let readFailure = false;
  let sendEvent: ((event: string) => void) | undefined;
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    lang,
  );
  await page.routeWebSocket("**/api/v1/staff/events", (socket) => {
    sendEvent = (event) => socket.send(event);
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname;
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
          applicationLevels: { "visit-types": options.level ?? 5 },
        },
        csrf: "fixture",
      };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/data-access"))
      data = {
        closed: !!options.closedItem && !!url.searchParams.get("itemKey"),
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
          settings.schedule.visitTypes[0].priceMinor = 22222;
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
  await page.goto("/staff/admin/visit-types");
  if (!options.empty && options.select !== false)
    await page.locator(".visit-type-select").first().click();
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
  test(`${lang} the visit-type list uses compact pages and keeps the details heading fixed`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 900 });
    await page.addInitScript(
      (theme) => localStorage.setItem("praxisrx-theme", theme),
      ar ? "light" : "dark",
    );
    await fixture(page, { lang, select: false, extraTypes: 20 });
    const sidebar = page.locator(".visit-type-sidebar");
    const details = page.locator(".visit-type-details");
    const header = details.locator(".card-title");
    const prompt = details.getByRole("status");
    const promptHeading = prompt.getByRole("heading", {
      name: ar ? "اختر نوع زيارة" : "Select a Visit Type",
    });
    await expect(promptHeading).toBeVisible();
    await expectSelectionPromptCentered(prompt);
    await expect(promptHeading).toHaveCSS("font-weight", "700");
    await expect(prompt.locator("p")).toHaveCSS("font-weight", "400");
    await expect(prompt).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    expect(await prompt.locator("svg").innerHTML()).toBe(
      await page
        .locator(".administration-app-title .page-heading-icon svg")
        .innerHTML(),
    );
    await expect(sidebar).toHaveCSS("padding", "8px");
    const add = sidebar.getByRole("button", {
      name: ar ? "إضافة نوع زيارة" : "Add Visit Type",
      exact: true,
    });
    const tableRegion = sidebar.getByRole("region", {
      name: ar ? "أنواع الزيارات" : "Visit Types",
      exact: true,
    });
    await expect(add).toBeVisible();
    const addBounds = (await add.boundingBox())!;
    const tableBounds = (await tableRegion.boundingBox())!;
    expect(addBounds.y + addBounds.height).toBeLessThanOrEqual(tableBounds.y);
    expect(addBounds.x).toBeCloseTo(tableBounds.x);
    expect(addBounds.width).toBeCloseTo(tableBounds.width);
    const rows = sidebar.locator("tbody tr");
    const next = sidebar.getByRole("button", {
      name: ar ? "الصفحة التالية" : "Next Page",
    });
    const previous = sidebar.getByRole("button", {
      name: ar ? "الصفحة السابقة" : "Previous Page",
    });
    await expect(rows).toHaveCount(10);
    await expect(previous).toBeDisabled();
    await next.click();
    await expect(rows).toHaveCount(10);
    const type = sidebar.getByRole("button", {
      name: ar ? "زيارة 7" : "Visit 7",
      exact: true,
    });
    const headerPosition = () =>
      header.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return [
          bounds.left + scrollX,
          bounds.top + scrollY,
          bounds.width,
          bounds.height,
        ];
      });
    const before = await headerPosition();
    await type.click();
    expect(await headerPosition()).toEqual(before);
    await expect(type).toHaveAttribute("aria-pressed", "true");
    await expect(prompt).toHaveCount(0);
    await next.click();
    await expect(rows).toHaveCount(3);
    await expect(next).toBeDisabled();
    await previous.click();
    await expect(type).toHaveAttribute("aria-pressed", "true");
    await sidebar.getByRole("searchbox").fill("Visit 1");
    await expect(rows).toHaveCount(10);
    await expect(previous).toBeDisabled();
    await next.click();
    await expect(rows).toHaveCount(1);
    await sidebar.getByRole("combobox").selectOption("disabled");
    await expect(rows).toHaveCount(0);
    await expect(next).toHaveCount(0);
    const edit = details.getByRole("button", { name: ar ? "تعديل" : "Edit" });
    await expect(edit).toBeEnabled();
    const primaryColors = await edit.evaluate((button) => {
      const style = getComputedStyle(button);
      return {
        "background-color": style.backgroundColor,
        "border-top-color": style.borderTopColor,
        color: style.color,
      };
    });
    for (const [property, value] of Object.entries(primaryColors)) {
      await expect(add).toHaveCSS(property, value);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

  test(`${lang} visit types search and independent saves preserve prices and linked settings`, async ({
    page,
  }) => {
    await page.setViewportSize({
      width: lang === "ar" ? 390 : 1440,
      height: 1000,
    });
    const f = await fixture(page, { lang });
    const initial = structuredClone(f.settings.schedule);
    const search = page.getByRole("searchbox", {
      name: lang === "ar" ? "البحث في أنواع الزيارات" : "Search Visit Types",
    });
    await search.fill("Review");
    await expect(page.locator(".visit-type-select")).toHaveCount(1);
    await page.locator(".visit-type-select").click();
    await page
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    expect(f.writes).toHaveLength(0);
    await page
      .getByLabel(lang === "ar" ? "أجر الزيارة (بالجنيه)" : "Visit Fee (EGP)", {
        exact: true,
      })
      .fill("80.55");
    await page
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].version).toBe(7);
    expect(f.writes[0].value).toEqual({
      ...initial,
      visitTypes: initial.visitTypes.map((type: any) =>
        type.id === "review" ? { ...type, priceMinor: 8055 } : type,
      ),
    });
    await expect(
      page.getByLabel(
        lang === "ar"
          ? "أجر الزيارة العاجلة (بالجنيه)"
          : "Urgent Visit Fee (EGP)",
        { exact: true },
      ),
    ).toHaveValue("0.00");
    await expect(page.locator(".visit-type-select")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await search.clear();
    await expect(page.locator(".visit-type-select")).toHaveCount(3);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
    ).toBe(false);
    await page
      .locator(".visit-type-settings")
      .screenshot({ path: test.info().outputPath(`visit-types-${lang}.png`) });
  });
}

test("creating and cancelling visit types keep existing types and capacity settings", async ({
  page,
}) => {
  const f = await fixture(page, { level: 2 });
  const initial = structuredClone(f.settings.schedule);
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Add Visit Type", exact: true })
    .click();
  await page
    .getByLabel("Visit Type Name in Arabic", { exact: true })
    .fill("تطعيم");
  await page
    .getByLabel("Visit Type Name in English", { exact: true })
    .fill("Vaccination");
  await page
    .getByLabel("Normal and Urgent Visit Duration (Minutes)", { exact: true })
    .fill("20");
  await page.getByLabel("Visit Fee (EGP)", { exact: true }).fill("0");
  await page
    .getByLabel("Urgent Visit Fee (EGP)", { exact: true })
    .fill("25.50");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].value.visitTypes.slice(0, 3)).toEqual(initial.visitTypes);
  expect(f.writes[0].value.visitTypes[3]).toMatchObject({
    nameEn: "Vaccination",
    priceMinor: 0,
    urgentPriceMinor: 2550,
    durationMinutes: 20,
    urgentDurationMinutes: 20,
  });
  expect(f.writes[0].value.dailyLimits).toEqual(initial.dailyLimits);
  expect(f.writes[0].value.portalLimits).toEqual(initial.portalLimits);
  await page
    .getByRole("button", { name: "Add Visit Type", exact: true })
    .click();
  await page
    .getByLabel("Visit Type Name in English", { exact: true })
    .fill("Discarded");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    page.getByLabel("Visit Type Name in English", { exact: true }),
  ).toHaveValue("Vaccination");
  expect(f.writes).toHaveLength(1);
});

test("cancelling an edit restores activation, follow-up and fees without a write", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Visit Fee (EGP)", { exact: true }).fill("999");
  await page.getByRole("checkbox", { name: "Enabled", exact: true }).uncheck();
  await page
    .getByRole("checkbox", {
      name: "Available for Doctor Follow-Up",
      exact: true,
    })
    .check();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByLabel("Visit Fee (EGP)", { exact: true })).toHaveValue(
    "200.00",
  );
  await expect(
    page.getByRole("checkbox", { name: "Enabled", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("checkbox", {
      name: "Available for Doctor Follow-Up",
      exact: true,
    }),
  ).not.toBeChecked();
  expect(f.writes).toEqual([]);
});

test("confirmed deletion removes only the chosen type's booking-limit references", async ({
  page,
}) => {
  const f = await fixture(page);
  const initial = structuredClone(f.settings.schedule);
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  expect(f.writes).toEqual([]);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].value).toEqual({
    ...initial,
    visitTypes: [initial.visitTypes[0], initial.visitTypes[2]],
    dailyLimits: [
      {
        ...initial.dailyLimits[0],
        visitTypes: [initial.dailyLimits[0].visitTypes[0]],
      },
    ],
    portalLimits: {
      ...initial.portalLimits,
      visitTypes: [initial.portalLimits.visitTypes[0]],
    },
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const failure of [503])
  test(`save failure ${failure} preserves the active visit-type draft`, async ({
    page,
  }) => {
    const f = await fixture(page, { failure });
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const price = page.getByLabel("Visit Fee (EGP)", { exact: true });
    await price.fill("321.25");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => f.writes.length).toBe(1);
    await expect(page.locator(".toast")).toContainText("Save failed");
    await expect(price).toHaveValue("321.25");
    expect(f.settings.schedule.visitTypes[0].priceMinor).toBe(20000);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(f.writes[1].value.visitTypes[0].priceMinor).toBe(32125);
  });

test("a 409 reloads the latest schedule while keeping the draft until explicitly discarded", async ({
  page,
}) => {
  const f = await fixture(page, { failure: 409 });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const price = page.getByLabel("Visit Fee (EGP)", { exact: true });
  await price.fill("333.33");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(
    page.getByRole("button", {
      name: "Load Latest and Discard Edits",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(price).toHaveValue("333.33");
  await page
    .getByRole("button", { name: "Load Latest and Discard Edits", exact: true })
    .click();
  await expect(price).toHaveValue("222.22");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await price.fill("333.33");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes[1].version).toBe(8);
  expect(f.writes[1].value.weeklyHours[0].opens).toBe("08:45");
  expect(f.writes[1].value.visitTypes[0].priceMinor).toBe(33333);
});

for (const options of [{ level: 1 }, { closedItem: true }])
  test(`visit-type writes respect ${JSON.stringify(options)}`, async ({
    page,
  }) => {
    const f = await fixture(page, options);
    await expect(
      page.getByRole("button", { name: "Edit", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByLabel("Visit Fee (EGP)", { exact: true }),
    ).toBeDisabled();
    expect(f.writes).toEqual([]);
  });

test("a newer schedule does not discard the active draft or allow a stale overwrite", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const price = page.getByLabel("Visit Fee (EGP)", { exact: true });
  await price.fill("333.33");
  f.settings.schedule.visitTypes[0].priceMinor = 44444;
  f.settings._versions.schedule++;
  await expect.poll(f.connected).toBe(true);
  f.publish();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(price).toHaveValue("333.33");
  await page
    .getByRole("button", { name: "Load Latest and Discard Edits", exact: true })
    .click();
  await expect(price).toHaveValue("444.44");
  await expect(price).toBeDisabled();
  expect(f.writes).toEqual([]);
});

test("a failed settings refresh preserves an active draft through retry", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const price = page.getByLabel("Visit Fee (EGP)", { exact: true });
  await price.fill("333.33");
  await expect.poll(f.connected).toBe(true);
  f.failReads();
  f.publish();
  await expect(
    page.getByRole("button", { name: "Retry", exact: true }),
  ).toBeVisible();
  await expect(price).toHaveValue("333.33");
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  f.recoverReads();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await expect(price).toHaveValue("333.33");
  expect(f.writes).toEqual([]);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].value.visitTypes[0].priceMinor).toBe(33333);
});

test("an unreachable clinic server blocks saving without losing the visit-type draft", async ({
  page,
}) => {
  await page.clock.install();
  const f = await fixture(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const price = page.getByLabel("Visit Fee (EGP)", { exact: true });
  await price.fill("123.45");
  await page.context().setOffline(true);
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
  expect(f.writes).toEqual([]);
  await page.unroute("**/api/v1/setup");
  await page.context().setOffline(false);
  await page.clock.fastForward(15_001);
  await expect(price).toHaveValue("123.45");
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
});

test("the empty visit-type catalog offers creation without inventing duration or fees", async ({
  page,
}) => {
  const f = await fixture(page, { empty: true });
  await expect(page.locator(".visit-type-select")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Add Visit Type", exact: true })
    .click();
  await expect(page.getByLabel("Visit Fee (EGP)", { exact: true })).toHaveValue(
    "",
  );
  await expect(
    page.getByLabel("Normal and Urgent Visit Duration (Minutes)", {
      exact: true,
    }),
  ).toHaveValue("");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(f.writes).toEqual([]);
});
