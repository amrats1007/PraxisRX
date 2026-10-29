import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

const customReference = {
  id: "custom-clinic",
  nameAr: "مرجع العيادة",
  nameEn: "Clinic reference",
  source: "Synthetic reference for software tests",
  edition: "Test edition",
  enabled: true,
  tables: [
    {
      id: "clinic-weight-boys",
      metric: "weight",
      sex: "male",
      posture: "",
      rows: [
        {
          id: "clinic-birth",
          age: 0,
          p3: 2,
          p10: 2.5,
          p50: 3,
          p90: 3.5,
          p97: 4,
        },
        { id: "clinic-24", age: 24, p3: 8, p10: 9, p50: 12, p90: 14, p97: 16 },
      ],
    },
  ],
};

async function fixture(
  page: Page,
  {
    lang = "en",
    permissions = [
      "settings.read",
      "settings.manage",
      "settings.create",
      "settings.delete",
    ],
    closed = false,
    initialVersion = 7,
  }: {
    lang?: string;
    permissions?: string[];
    closed?: boolean;
    initialVersion?: number;
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (value) => localStorage.setItem("praxisrx-language", value),
    lang,
  );
  let value = {
    defaultReference: "who",
    defaultMetric: "weight",
    references: initialVersion ? [structuredClone(customReference)] : [],
  };
  let version = initialVersion;
  let reject = false;
  let writeFailure = false;
  let readFailure = false;
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  const writes: any[] = [];
  const requests: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    requests.push(request.method() + " " + path);
    let data: any = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Synthetic clinic" },
        policies: [],
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "admin",
          name: "Synthetic admin",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "test",
      };
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions).map((state) =>
        state.id === "growth-standards" ? { ...state, closed } : state,
      );
    else if (path.endsWith("/staff/settings") && readFailure)
      return route.fulfill({
        status: 500,
        json: {
          error: {
            code: "unavailable",
            message: "Synthetic settings refresh failed",
          },
        },
      });
    else if (path.endsWith("/staff/settings"))
      data = {
        growthStandards: value,
        clinic: { retained: "keep" },
        _versions: { growthStandards: version, clinic: 3 },
      };
    else if (path.endsWith("/staff/growth-standards"))
      data = { value, version };
    else if (
      path.endsWith("/staff/settings/growthStandards") &&
      request.method() === "PUT"
    ) {
      const body = request.postDataJSON();
      writes.push(body);
      if (writeFailure)
        return route.fulfill({
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Save outcome could not be confirmed",
            },
          },
        });
      if (reject)
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "conflict",
              message: "Settings changed on another device",
            },
          },
        });
      if (body.version !== version)
        throw new Error("Unexpected edited version");
      value = body.value;
      version++;
      data = { value, version };
    }
    return route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/growth-standards");
  const panel = page.locator(".growth-standards-settings");
  await expect(panel).toBeVisible();
  return {
    panel,
    writes,
    requests,
    value: () => value,
    conflict: () => {
      reject = true;
    },
    failSave: () => {
      writeFailure = true;
    },
    remoteChange: () => {
      value = structuredClone(value);
      value.references[0].tables[0].rows[1].p50 = 13;
      version++;
      socket?.send(
        JSON.stringify({
          action: "settings.update",
          resource: "growthStandards",
        }),
      );
    },
    refresh: (fail: boolean) => {
      if (!socket)
        throw new Error("Synthetic live-update socket is not connected");
      readFailure = fail;
      socket.send(
        JSON.stringify({
          action: "settings.update",
          resource: "growthStandards",
        }),
      );
    },
  };
}

for (const lang of ["ar", "en"]) {
  test(`${lang} official reference is read-only and copying saves an independent custom reference`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await fixture(page, { lang });
    await expect(f.panel.locator('[data-reference-id="who"]')).toBeVisible();
    const row = f.panel.locator(".growth-standards-rows tbody tr").first();
    await expect(row.locator("input").nth(3)).toBeDisabled();
    await f.panel
      .getByRole("button", {
        name: ar ? "نسخ كمرجع خاص" : "Copy as custom reference",
        exact: true,
      })
      .click();
    await f.panel
      .getByLabel(ar ? "اسم المرجع بالعربية" : "Arabic reference name")
      .fill("مرجعي الخاص");
    await f.panel
      .getByLabel(ar ? "اسم المرجع بالإنجليزية" : "English reference name")
      .fill("My custom reference");
    const copied = f.panel.locator(".growth-standards-rows tbody tr").first();
    // The first copied table is neonatal height; keep P50 between P10 and P90.
    await copied.locator("input").nth(3).fill("50.5");
    await f.panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].version).toBe(7);
    expect(Object.keys(f.writes[0].value).sort()).toEqual([
      "defaultMetric",
      "defaultReference",
      "references",
    ]);
    const saved = f.writes[0].value.references.find(
      (r: any) => r.nameEn === "My custom reference",
    );
    expect(saved.id).toMatch(/^custom-/);
    expect(saved.tables[0].rows[0].p50).toBe(50.5);
    expect(saved.tables.length).toBeGreaterThan(1);
    expect(f.value().references[0]).toEqual(customReference);
    await f.panel.locator('[data-reference-id="who"]').click();
    await expect(
      f.panel
        .locator(".growth-standards-rows tbody tr")
        .first()
        .locator("input")
        .nth(3),
    ).not.toHaveValue("50.5");
    expect(f.requests.filter((r) => r.startsWith("PUT "))).toEqual([
      "PUT /api/v1/staff/settings/growthStandards",
    ]);
  });
}

test("custom table edits and display defaults survive reload without changing observations", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.panel.locator('[data-reference-id="custom-clinic"]').click();
  await f.panel.getByRole("button", { name: "Edit", exact: true }).click();
  await f.panel
    .locator(".growth-standards-rows tbody tr")
    .last()
    .locator("input")
    .nth(3)
    .fill("12.5");
  await f.panel
    .getByRole("combobox", { name: "Default reference", exact: true })
    .selectOption("custom-clinic");
  await f.panel
    .getByRole("combobox", { name: "Default measurement", exact: true })
    .selectOption("height");
  await f.panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toMatchObject({
    version: 7,
    value: { defaultReference: "custom-clinic", defaultMetric: "height" },
  });
  expect(f.writes[0].value.references[0].tables[0].rows[1]).toEqual({
    ...customReference.tables[0].rows[1],
    p50: 12.5,
  });
  await page.reload();
  await expect(
    f.panel.getByRole("combobox", { name: "Default reference", exact: true }),
  ).toHaveValue("custom-clinic");
  await f.panel.locator('[data-reference-id="custom-clinic"]').click();
  await expect(
    f.panel
      .locator(".growth-standards-rows tbody tr")
      .last()
      .locator("input")
      .nth(3),
  ).toHaveValue("12.5");
  await expect(
    f.panel
      .locator(".growth-standards-rows tbody tr")
      .last()
      .locator("input")
      .nth(3),
  ).toBeDisabled();
  expect(f.requests.some((r) => r.startsWith("POST "))).toBe(false);
});

test("create-only settings can add a reference from entered rows without editing existing references", async ({
  page,
}) => {
  const f = await fixture(page, { permissions: ["settings.create"] });
  await f.panel
    .getByRole("button", { name: "Add reference", exact: true })
    .click();
  await f.panel.getByLabel("English reference name").fill("Entered reference");
  await expect(
    f.panel.getByRole("combobox", { name: "Default reference", exact: true }),
  ).toBeDisabled();
  const rows = f.panel.locator(".growth-standards-rows tbody tr");
  const values = [
    [0, 2, 2.5, 3, 3.5, 4],
    [24, 8, 9, 12, 14, 16],
  ];
  for (let row = 0; row < 2; row++)
    for (let column = 0; column < 6; column++)
      await rows
        .nth(row)
        .locator("input")
        .nth(column)
        .fill(String(values[row][column]));
  await f.panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].value.references[0]).toEqual(customReference);
  expect(f.writes[0].value.references[1]).toMatchObject({
    nameEn: "Entered reference",
    tables: [
      {
        metric: "weight",
        sex: "male",
        posture: "",
        rows: [
          { age: 0, p50: 3 },
          { age: 24, p50: 12 },
        ],
      },
    ],
  });
  expect(f.writes[0].value.defaultReference).toBe("who");
});

test("crossing centiles cannot be saved and cancel restores the stored table", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.panel.locator('[data-reference-id="custom-clinic"]').click();
  await f.panel.getByRole("button", { name: "Edit", exact: true }).click();
  const cell = f.panel
    .locator(".growth-standards-rows tbody tr")
    .first()
    .locator("input")
    .nth(3);
  await cell.fill("99");
  await f.panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(f.panel.getByRole("alert")).toContainText(/percentile|centile/i);
  expect(f.writes).toEqual([]);
  await f.panel.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(cell).toHaveValue("3");
  await expect(cell).toBeDisabled();
});

test("edit-only access does not offer first-time settings creation", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["settings.manage"],
    initialVersion: 0,
  });
  await expect(
    f.panel.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await expect(
    f.panel.getByRole("combobox", { name: "Default reference", exact: true }),
  ).toBeDisabled();
  expect(f.writes).toEqual([]);
});

test("delete-only access removes a custom reference while preserving defaults", async ({
  page,
}) => {
  const f = await fixture(page, { permissions: ["settings.delete"] });
  await f.panel.locator('[data-reference-id="custom-clinic"]').click();
  await f.panel.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(f.panel.getByLabel("English reference name")).toBeDisabled();
  await f.panel
    .getByRole("button", { name: "Delete reference", exact: true })
    .click();
  await f.panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].value).toEqual({
    defaultReference: "who",
    defaultMetric: "weight",
    references: [],
  });
});

test("a concurrent saved configuration retains the draft until an explicit current-settings reload", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.panel.locator('[data-reference-id="custom-clinic"]').click();
  await f.panel.getByRole("button", { name: "Edit", exact: true }).click();
  const cell = f.panel
    .locator(".growth-standards-rows tbody tr")
    .last()
    .locator("input")
    .nth(3);
  await cell.fill("12.4");
  f.remoteChange();
  await expect(f.panel.getByRole("alert")).toContainText("Settings changed");
  await expect(cell).toHaveValue("12.4");
  await expect(
    f.panel.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await f.panel
    .getByRole("button", { name: "Reload current settings", exact: true })
    .click();
  await expect(cell).toHaveValue("13");
  await expect(cell).toBeDisabled();
  expect(f.writes).toEqual([]);
});

test("an unconfirmed save retains the entered table and requires review before retry", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.panel.locator('[data-reference-id="custom-clinic"]').click();
  await f.panel.getByRole("button", { name: "Edit", exact: true }).click();
  const cell = f.panel
    .locator(".growth-standards-rows tbody tr")
    .last()
    .locator("input")
    .nth(3);
  await cell.fill("12.2");
  f.failSave();
  await f.panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("could not be confirmed");
  await expect(f.panel.getByRole("alert")).toHaveCount(0);
  await expect(
    f.panel.getByRole("button", {
      name: "Reload current settings",
      exact: true,
    }),
  ).toBeEnabled();
  await expect(cell).toHaveValue("12.2");
  await expect(
    f.panel.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  expect(f.writes).toHaveLength(1);
});

test("create-only users insert an intermediate age without rewriting existing rows", async ({
  page,
}) => {
  const f = await fixture(page, { permissions: ["settings.create"] });
  await f.panel.locator('[data-reference-id="custom-clinic"]').click();
  // Adding is its own operation and opens the draft even for a create-only account.
  await f.panel.getByRole("button", { name: "Edit", exact: true }).click();
  await f.panel.getByRole("button", { name: "Add row", exact: true }).click();
  const entered = [12, 5, 6, 8, 10, 12];
  for (let index = 0; index < 6; index++)
    await f.panel
      .locator(".growth-standards-rows tbody tr")
      .last()
      .locator("input")
      .nth(index)
      .fill(String(entered[index]));
  await f.panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  const rows = f.writes[0].value.references[0].tables[0].rows;
  expect(rows.map((row: any) => row.age)).toEqual([0, 12, 24]);
  expect(rows[0]).toEqual(customReference.tables[0].rows[0]);
  expect(rows[2]).toEqual(customReference.tables[0].rows[1]);
});

test("an unsuccessful background read retains unsaved table values and recovers without discarding them", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.panel.locator('[data-reference-id="custom-clinic"]').click();
  await f.panel.getByRole("button", { name: "Edit", exact: true }).click();
  const cell = f.panel
    .locator(".growth-standards-rows tbody tr")
    .last()
    .locator("input")
    .nth(3);
  await cell.fill("12.6");
  f.refresh(true);
  await expect(page.getByRole("alert")).toContainText(
    "Synthetic settings refresh failed",
  );
  await expect(cell).toHaveValue("12.6");
  await expect(
    f.panel.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  f.refresh(false);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(cell).toHaveValue("12.6");
  await f.panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].value.references[0].tables[0].rows[1].p50).toBe(12.6);
});

test("read-only settings and a closed application keep custom tables inspectable without writes", async ({
  page,
}) => {
  for (const options of [
    { permissions: ["settings.read"] },
    { closed: true },
  ]) {
    const f = await fixture(page, options);
    await f.panel.locator('[data-reference-id="custom-clinic"]').click();
    await expect(
      f.panel
        .locator(".growth-standards-rows tbody tr")
        .first()
        .locator("input")
        .nth(3),
    ).toHaveValue("3");
    await expect(
      f.panel
        .locator(".growth-standards-rows tbody tr")
        .first()
        .locator("input")
        .nth(3),
    ).toBeDisabled();
    await expect(
      f.panel.getByRole("button", { name: "Save", exact: true }),
    ).toHaveCount(0);
    expect(f.writes).toEqual([]);
    await page.unroute("**/api/v1/**");
  }
});

test("edit-only settings can correct a row without gaining reference or row creation and deletion", async ({
  page,
}) => {
  const f = await fixture(page, { permissions: ["settings.manage"] });
  await f.panel.locator('[data-reference-id="custom-clinic"]').click();
  await f.panel.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    f.panel.getByRole("button", { name: "Add reference", exact: true }),
  ).toHaveCount(0);
  await expect(
    f.panel.getByRole("button", { name: "Add row", exact: true }),
  ).toHaveCount(0);
  await expect(
    f.panel.getByRole("button", { name: "Delete row", exact: true }),
  ).toHaveCount(0);
  await f.panel
    .locator(".growth-standards-rows tbody tr")
    .last()
    .locator("input")
    .nth(3)
    .fill("12.25");
  await f.panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].value.references[0].tables[0].rows[1].id).toBe(
    "clinic-24",
  );
  expect(f.writes[0].value.references[0].tables[0].rows[1].p50).toBe(12.25);
});

test("a version rejection retains edited values and blocks blind resubmission", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.panel.locator('[data-reference-id="custom-clinic"]').click();
  await f.panel.getByRole("button", { name: "Edit", exact: true }).click();
  const cell = f.panel
    .locator(".growth-standards-rows tbody tr")
    .last()
    .locator("input")
    .nth(3);
  await cell.fill("12.75");
  f.conflict();
  await f.panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(f.panel.getByRole("alert")).toContainText("Settings changed");
  await expect(cell).toHaveValue("12.75");
  await expect(
    f.panel.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  expect(f.writes).toHaveLength(1);
  expect(f.writes[0].version).toBe(7);
});

for (const width of [390, 768, 1440])
  test(`Arabic growth standards table stays within the page at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const f = await fixture(page, { lang: "ar" });
    await f.panel.locator('[data-reference-id="custom-clinic"]').click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await f.panel.screenshot({
      path: test.info().outputPath(`growth-standards-${width}.png`),
    });
  });
