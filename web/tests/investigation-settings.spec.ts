import { expect, test, type Locator, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

const names = {
  ar: "صورة الدم الكاملة مع العد التفريقي",
  en: "Complete blood count with differential",
};

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    level?: number;
    legacy?: boolean;
    permissions?: string[];
    empty?: boolean;
    absent?: boolean;
    failure?: number;
    nullWrite?: boolean;
    closedItem?: boolean;
    closedApplication?: boolean;
    startUnselected?: boolean;
  } = {},
) {
  const permissions = options.permissions || ["*"];
  const settings: any = {
    clinicalMasterData: {
      investigations: options.empty
        ? []
        : [
            {
              id: "cbc/legacy",
              nameAr: names.ar,
              nameEn: names.en,
              category: "laboratory",
              code: "CBC-RETAINED",
              doses: [
                {
                  id: "imported",
                  nameAr: "بيانات مستوردة",
                  nameEn: "Imported preset",
                  enabled: false,
                },
              ],
              enabled: true,
            },
            {
              id: "chest",
              nameAr: "الأشعة السينية على الصدر",
              nameEn: "Chest X-ray",
              category: "imaging",
              enabled: true,
            },
            {
              id: "archive",
              nameAr: "فحص محفوظ دون تصنيف",
              nameEn: "Archived uncategorized investigation",
              enabled: false,
            },
            {
              id: "respiratory",
              nameAr: "فحص تنفسي محفوظ",
              nameEn: "Retained respiratory investigation",
              category: "Respiratory",
              enabled: true,
            },
          ],
      investigationCategories: ["Respiratory", "Cardiology"],
      diagnoses: [
        {
          id: "retained-diagnosis",
          nameAr: "تشخيص محفوظ",
          nameEn: "Retained diagnosis",
          enabled: true,
        },
      ],
      medications: [
        {
          id: "retained-medication",
          nameAr: "دواء محفوظ",
          nameEn: "Retained medication",
          code: "RX-RETAINED",
          enabled: true,
        },
      ],
      examinationFields: [
        {
          id: "retained-examination",
          nameAr: "بيان فحص محفوظ",
          nameEn: "Retained examination field",
          type: "text",
          enabled: true,
        },
      ],
      medicalHistoryFields: [],
      vaccinationHistoryFields: [],
      vaccinationAdministrationFields: [],
      vaccinationRecommendationFields: [],
    },
    _versions: { clinicalMasterData: 7 },
  };
  if (options.absent) {
    delete settings.clinicalMasterData;
    delete settings._versions.clinicalMasterData;
  }
  const writes: any[] = [];
  const accessRequests: string[] = [];
  let failure = options.failure || 0;
  let readFailure = false;
  let malformedRead: "" | "null" | "catalog" = "";
  let nullWrite = !!options.nullWrite;
  let reads = 0;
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
      url = new URL(request.url()),
      path = url.pathname;
    let data: any = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Fixture clinic" },
        policies: [],
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "investigation-fixture",
          name: "Synthetic investigation settings",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
          ...(options.legacy
            ? {}
            : { applicationLevels: { investigations: options.level ?? 5 } }),
        },
        csrf: "fixture",
      };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions).map((state) =>
        state.id === "investigations" && options.closedApplication
          ? { ...state, closed: true, version: 1, canOpen: false }
          : state,
      );
    else if (path.endsWith("/data-access")) {
      const itemKey = url.searchParams.get("itemKey") || "";
      accessRequests.push(itemKey);
      data = {
        closed:
          !!options.closedItem && itemKey === "investigations/cbc%2Flegacy",
        version: 0,
        canClose: false,
        canOpen: false,
      };
    } else if (path.endsWith("/staff/settings")) {
      reads++;
      if (readFailure)
        return route.fulfill({
          status: 503,
          json: {
            error: { code: "unavailable", message: "Refresh unavailable" },
          },
        });
      data =
        malformedRead === "null"
          ? null
          : malformedRead === "catalog"
            ? {
                ...settings,
                clinicalMasterData: { investigations: "invalid catalog" },
              }
            : settings;
    } else if (
      path.endsWith("/settings/clinicalMasterData") &&
      request.method() === "PUT"
    ) {
      const body = request.postDataJSON();
      writes.push(body);
      if (failure) {
        const status = failure;
        failure = 0;
        if (status === 409) {
          settings._versions.clinicalMasterData++;
          settings.clinicalMasterData.investigations[0].nameEn =
            "Latest blood count label";
          settings.clinicalMasterData.diagnoses[0].nameEn =
            "Concurrent diagnosis change";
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
      if (body.version !== (settings._versions.clinicalMasterData ?? 0))
        return route.fulfill({
          status: 409,
          json: { error: { code: "conflict", message: "Stale version" } },
        });
      settings.clinicalMasterData = structuredClone(body.value);
      settings._versions.clinicalMasterData =
        (settings._versions.clinicalMasterData ?? 0) + 1;
      data = {
        value: settings.clinicalMasterData,
        version: settings._versions.clinicalMasterData,
      };
      if (nullWrite) {
        nullWrite = false;
        data = null;
      }
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/investigations");
  await expect(page.locator(".investigation-settings")).toBeVisible({
    timeout: 20000,
  });
  if (!options.absent && !options.empty && !options.startUnselected) {
    await page.locator(".investigation-select").first().click();
  }
  return {
    settings,
    writes,
    accessRequests,
    reads: () => reads,
    connected: () => !!sendEvent,
    failReads: () => {
      readFailure = true;
    },
    recoverReads: () => {
      readFailure = false;
      malformedRead = "";
    },
    malformReads: (kind: "null" | "catalog") => {
      malformedRead = kind;
    },
    publish: () =>
      sendEvent?.(
        JSON.stringify({
          action: "settings.update",
          resource: "clinicalMasterData",
        }),
      ),
  };
}

const editor = (page: Page) => page.locator(".investigation-settings");
const action = (page: Page, name: string) =>
  editor(page).getByRole("button", { name, exact: true });
const englishName = (page: Page) =>
  editor(page).getByLabel("English Investigation Name", { exact: true });

async function unavailable(control: Locator) {
  await expect
    .poll(
      async () => (await control.count()) === 0 || !(await control.isEnabled()),
    )
    .toBe(true);
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} searches both languages, filters categories and status, and independently saves one investigation`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    const f = await fixture(page, { lang, startUnselected: true });
    const initial = structuredClone(f.settings.clinicalMasterData);
    const rows = editor(page).locator(
      ".investigation-list .investigation-select",
    );
    const search = page.getByRole("searchbox", {
      name: ar ? "البحث في الفحوصات" : "Search Investigations",
    });
    const categoryFilter = page.getByLabel(
      ar ? "تصفية بالفئة" : "Filter by Category",
      { exact: true },
    );
    const status = page.getByLabel(ar ? "تصفية بالحالة" : "Filter by Status", {
      exact: true,
    });
    await expect(
      editor(page).getByRole("heading", {
        name: ar ? "اختر فحصًا من القائمة" : "Select an Investigation",
      }),
    ).toBeVisible();
    await expect(rows).toHaveCount(4);
    await search.fill(ar ? "Chest" : "الأشعة");
    await expect(rows).toHaveCount(1);
    await expect(rows).toHaveAttribute(
      "aria-label",
      ar ? "الأشعة السينية على الصدر" : "Chest X-ray",
    );
    await search.clear();
    await categoryFilter.selectOption("category:laboratory");
    await expect(rows).toHaveCount(1);
    await categoryFilter.selectOption("uncategorized");
    await expect(rows).toHaveCount(1);
    await expect(rows).toHaveAttribute(
      "aria-label",
      ar ? "فحص محفوظ دون تصنيف" : "Archived uncategorized investigation",
    );
    await status.selectOption("enabled");
    await expect(rows).toHaveCount(0);
    await categoryFilter.selectOption("all");
    await expect(rows).toHaveCount(3);
    await status.selectOption("disabled");
    await expect(rows).toHaveCount(1);
    await status.selectOption("all");
    await search.fill(ar ? "تحليل" : "Laboratory");
    await expect(rows).toHaveCount(1);
    await rows.click();
    await expect(
      page.getByRole("form", {
        name: ar ? "بيانات الفحص" : "Investigation Details",
      }),
    ).toBeVisible();
    await action(page, ar ? "تعديل" : "Edit").click();
    const en = page.getByLabel(
      ar ? "اسم الفحص بالإنجليزية" : "English Investigation Name",
      { exact: true },
    );
    await en.fill("Complete blood count — retained clinic label");
    await page
      .getByRole("checkbox", { name: ar ? "فعّال" : "Enabled", exact: true })
      .uncheck();
    expect(f.writes).toEqual([]);
    await action(page, ar ? "حفظ" : "Save").click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0]).toEqual({
      version: 7,
      value: {
        ...initial,
        investigations: initial.investigations.map((item: any) =>
          item.id === "cbc/legacy"
            ? {
                ...item,
                nameEn: "Complete blood count — retained clinic label",
                enabled: false,
              }
            : item,
        ),
      },
    });
    await search.clear();
    await expect(rows).toHaveCount(4);
    await expect(en).toBeDisabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
    ).toBe(false);
    await editor(page).screenshot({
      path: test.info().outputPath(`investigations-${lang}.png`),
    });
  });

test("320px native keyboard selection and cancelling an edit restore the saved record", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  const f = await fixture(page);
  const row = editor(page).getByRole("button", {
    name: "Chest X-ray",
    exact: true,
  });
  await row.focus();
  await row.press("Enter");
  await expect(row).toHaveAttribute("aria-pressed", "true");
  await action(page, "Edit").click();
  await englishName(page).fill("Unsaved clinic label");
  await page.getByLabel("Category", { exact: true }).selectOption("laboratory");
  await page.getByRole("checkbox", { name: "Enabled", exact: true }).uncheck();
  await action(page, "Cancel").focus();
  await action(page, "Cancel").press("Enter");
  await expect(englishName(page)).toHaveValue("Chest X-ray");
  await expect(page.getByLabel("Category", { exact: true })).toHaveValue(
    "imaging",
  );
  await expect(
    page.getByRole("checkbox", { name: "Enabled", exact: true }),
  ).toBeChecked();
  expect(f.writes).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  await editor(page).screenshot({
    path: test.info().outputPath("investigations-320-keyboard.png"),
  });
});

test("adding a category stays pending until the new investigation is saved, and cancelling discards both", async ({
  page,
}) => {
  const f = await fixture(page);
  const initial = structuredClone(f.settings.clinicalMasterData);
  await action(page, "Add Investigation").click();
  await expect(englishName(page)).toHaveValue("");
  await page
    .getByLabel("Arabic Investigation Name", { exact: true })
    .fill("اسم فحص محفوظ");
  await englishName(page).fill("New retained investigation");
  await action(page, "Add Category").click();
  const dialog = page.getByRole("dialog", {
    name: "Add Category",
    exact: true,
  });
  await dialog
    .getByLabel("Category Name", { exact: true })
    .fill("Clinic category");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Category", { exact: true })).toHaveValue(
    "Clinic category",
  );
  expect(f.writes).toEqual([]);
  await action(page, "Save").click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].value.investigationCategories).toEqual([
    ...initial.investigationCategories,
    "Clinic category",
  ]);
  expect(f.writes[0].value.investigations.slice(0, 4)).toEqual(
    initial.investigations,
  );
  expect(f.writes[0].value.investigations[4]).toMatchObject({
    nameAr: "اسم فحص محفوظ",
    nameEn: "New retained investigation",
    category: "Clinic category",
    enabled: true,
  });
  await expect(englishName(page)).toBeDisabled();
  await action(page, "Add Investigation").click();
  await englishName(page).fill("Discarded investigation");
  await action(page, "Add Category").click();
  await dialog
    .getByLabel("Category Name", { exact: true })
    .fill("Discarded category");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await action(page, "Cancel").click();
  await expect(englishName(page)).toHaveValue("New retained investigation");
  expect(f.writes).toHaveLength(1);
  expect(f.settings.clinicalMasterData.investigationCategories).not.toContain(
    "Discarded category",
  );
});

test("Other supports a custom category name and cancellation without changing sibling rows", async ({
  page,
}) => {
  const f = await fixture(page);
  const initial = structuredClone(f.settings.clinicalMasterData);
  const category = page.getByLabel("Category", { exact: true });
  await action(page, "Edit").click();
  await category.selectOption("other");
  await page
    .getByLabel("Category Name", { exact: true })
    .fill("Unsaved category");
  await action(page, "Cancel").click();
  await expect(category).toHaveValue("laboratory");
  expect(f.writes).toEqual([]);
  await action(page, "Edit").click();
  await category.selectOption("other");
  await page
    .getByLabel("Category Name", { exact: true })
    .fill("Clinic custom category");
  await action(page, "Save").click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].value.investigations[0]).toEqual({
    ...initial.investigations[0],
    category: "Clinic custom category",
  });
  expect(f.writes[0].value.investigations.slice(1)).toEqual(
    initial.investigations.slice(1),
  );
  await expect(category).toHaveValue("Clinic custom category");
});

test("deletion requires confirmation and preserves all other catalog data", async ({
  page,
}) => {
  const f = await fixture(page);
  const initial = structuredClone(f.settings.clinicalMasterData);
  await editor(page)
    .getByRole("button", { name: "Chest X-ray", exact: true })
    .click();
  await action(page, "Delete").click();
  const dialog = page.getByRole("dialog", {
    name: "Delete Investigation",
    exact: true,
  });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(f.writes).toEqual([]);
  await action(page, "Delete").click();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].value).toEqual({
    ...initial,
    investigations: initial.investigations.filter(
      (item: any) => item.id !== "chest",
    ),
  });
  await expect(dialog).toHaveCount(0);
  await expect(editor(page).locator(".investigation-select")).toHaveCount(3);
});

test("a failed write keeps the active draft and a retry saves the entered values", async ({
  page,
}) => {
  const f = await fixture(page, { failure: 503 });
  await action(page, "Edit").click();
  await englishName(page).fill("Retained unsaved label");
  await action(page, "Save").click();
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(page.locator(".toast")).toContainText("Save failed");
  await expect(englishName(page)).toHaveValue("Retained unsaved label");
  expect(f.settings.clinicalMasterData.investigations[0].nameEn).toBe(names.en);
  await action(page, "Save").click();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes[1].version).toBe(7);
  expect(f.writes[1].value.investigations[0].nameEn).toBe(
    "Retained unsaved label",
  );
});

test("an HTTP 200 response without a confirmed save result retains the draft and blocks retry until latest is loaded", async ({
  page,
}) => {
  const f = await fixture(page, { nullWrite: true });
  await action(page, "Edit").click();
  await englishName(page).fill("Draft with an uncertain save result");
  await action(page, "Save").click();
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(action(page, "Load Latest Version")).toBeVisible();
  await expect(action(page, "Save")).toBeDisabled();
  await expect(englishName(page)).toHaveValue(
    "Draft with an uncertain save result",
  );
  await action(page, "Load Latest Version").click();
  await expect(englishName(page)).toBeDisabled();
  await expect(englishName(page)).toHaveValue(
    "Draft with an uncertain save result",
  );
  await action(page, "Edit").click();
  await englishName(page).fill("Verified follow-up label");
  await action(page, "Save").click();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes[1].version).toBe(8);
});

test("malformed latest responses never discard an entered draft", async ({
  page,
}) => {
  const f = await fixture(page);
  await action(page, "Edit").click();
  await englishName(page).fill("Retained while latest is malformed");
  f.settings._versions.clinicalMasterData++;
  await expect.poll(f.connected).toBe(true);
  f.publish();
  await expect(action(page, "Load Latest Version")).toBeVisible();
  for (const kind of ["null", "catalog"] as const) {
    f.malformReads(kind);
    const response = page.waitForResponse((candidate) =>
      candidate.url().endsWith("/api/v1/staff/settings"),
    );
    await action(page, "Load Latest Version").click();
    await response;
    await expect(action(page, "Load Latest Version")).toBeEnabled();
    await expect(englishName(page)).toHaveValue(
      "Retained while latest is malformed",
    );
    await expect(action(page, "Save")).toBeDisabled();
    expect(f.writes).toEqual([]);
  }
  f.recoverReads();
  await action(page, "Load Latest Version").click();
  await expect(englishName(page)).toHaveValue(names.en);
  await expect(englishName(page)).toBeDisabled();
});

test("an absent unsaved catalog can recover from a failed read and create its first document at version zero", async ({
  page,
}) => {
  const f = await fixture(page, { absent: true });
  await action(page, "Add Investigation").click();
  await page
    .getByLabel("Arabic Investigation Name", { exact: true })
    .fill("مسودة أول فحص");
  await englishName(page).fill("Unsaved first investigation");
  await expect.poll(f.connected).toBe(true);
  f.failReads();
  f.publish();
  await expect(action(page, "Load Latest Version")).toBeVisible();
  await expect(englishName(page)).toHaveValue("Unsaved first investigation");
  f.recoverReads();
  await action(page, "Load Latest Version").click();
  await expect(englishName(page)).toHaveCount(0);
  await expect(editor(page).locator(".investigation-select")).toHaveCount(0);
  expect(f.writes).toEqual([]);
  await action(page, "Add Investigation").click();
  await page
    .getByLabel("Arabic Investigation Name", { exact: true })
    .fill("أول فحص محفوظ");
  await englishName(page).fill("First saved investigation");
  await action(page, "Save").click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].version).toBe(0);
  expect(f.writes[0].value.investigations).toHaveLength(1);
  expect(f.writes[0].value.investigations[0]).toMatchObject({
    nameAr: "أول فحص محفوظ",
    nameEn: "First saved investigation",
  });
});

test("a 409 blocks stale saving and only a successful explicit latest read discards the draft", async ({
  page,
}) => {
  const f = await fixture(page, { failure: 409 });
  await action(page, "Edit").click();
  await englishName(page).fill("Retained conflict draft");
  await action(page, "Save").click();
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(action(page, "Load Latest Version")).toBeVisible();
  await expect(action(page, "Save")).toBeDisabled();
  await expect(englishName(page)).toHaveValue("Retained conflict draft");
  f.failReads();
  await action(page, "Load Latest Version").click();
  await expect(page.locator(".toast")).toContainText("Refresh unavailable");
  await expect(englishName(page)).toHaveValue("Retained conflict draft");
  await expect(action(page, "Save")).toBeDisabled();
  f.recoverReads();
  await action(page, "Load Latest Version").click();
  await expect(englishName(page)).toHaveValue("Latest blood count label");
  await expect(englishName(page)).toBeDisabled();
  await action(page, "Edit").click();
  await englishName(page).fill("Saved after loading latest");
  await action(page, "Save").click();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes[1].version).toBe(8);
  expect(f.writes[1].value.diagnoses[0].nameEn).toBe(
    "Concurrent diagnosis change",
  );
});

test("a background catalog update retains the existing draft and blocks stale overwrites", async ({
  page,
}) => {
  const f = await fixture(page);
  await action(page, "Edit").click();
  await englishName(page).fill("Retained live draft");
  f.settings.clinicalMasterData.investigations[0].nameEn =
    "Background catalog label";
  f.settings._versions.clinicalMasterData++;
  await expect.poll(f.connected).toBe(true);
  f.publish();
  await expect(action(page, "Save")).toBeDisabled();
  await expect(englishName(page)).toHaveValue("Retained live draft");
  await action(page, "Load Latest Version").click();
  await expect(englishName(page)).toHaveValue("Background catalog label");
  expect(f.writes).toEqual([]);
});

test("a background catalog update preserves a new investigation and its pending category", async ({
  page,
}) => {
  const f = await fixture(page);
  await action(page, "Add Investigation").click();
  await page
    .getByLabel("Arabic Investigation Name", { exact: true })
    .fill("مسودة فحص محفوظة");
  await englishName(page).fill("Retained new investigation draft");
  await action(page, "Add Category").click();
  const dialog = page.getByRole("dialog", {
    name: "Add Category",
    exact: true,
  });
  await dialog
    .getByLabel("Category Name", { exact: true })
    .fill("Pending category");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  const before = f.reads();
  f.settings._versions.clinicalMasterData++;
  await expect.poll(f.connected).toBe(true);
  f.publish();
  await expect.poll(f.reads).toBeGreaterThan(before);
  await expect(englishName(page)).toHaveValue(
    "Retained new investigation draft",
  );
  await expect(
    page.getByLabel("Arabic Investigation Name", { exact: true }),
  ).toHaveValue("مسودة فحص محفوظة");
  await expect(page.getByLabel("Category", { exact: true })).toHaveValue(
    "Pending category",
  );
  expect(f.writes).toEqual([]);
});

test("a failed background read retains the draft until an explicit successful reload", async ({
  page,
}) => {
  const f = await fixture(page);
  await action(page, "Edit").click();
  await englishName(page).fill("Retained during read failure");
  await expect.poll(f.connected).toBe(true);
  f.failReads();
  f.publish();
  await expect(action(page, "Load Latest Version")).toBeVisible();
  await expect(englishName(page)).toHaveValue("Retained during read failure");
  await expect(action(page, "Save")).toBeDisabled();
  f.recoverReads();
  await action(page, "Load Latest Version").click();
  await expect(englishName(page)).toHaveValue(names.en);
  await expect(englishName(page)).toBeDisabled();
  expect(f.writes).toEqual([]);
});

for (const empty of [false, true])
  test(`create-only authority can add to an ${empty ? "empty" : "existing"} catalog without editing saved investigations`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      empty,
      level: 2,
      permissions: ["settings.read", "settings.create"],
    });
    await unavailable(action(page, "Edit"));
    await unavailable(action(page, "Delete"));
    await action(page, "Add Investigation").click();
    await page
      .getByLabel("Arabic Investigation Name", { exact: true })
      .fill("فحص جديد محفوظ");
    await englishName(page).fill("Created investigation");
    await action(page, "Save").click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].value.investigations).toHaveLength(empty ? 1 : 5);
    await expect(englishName(page)).toBeDisabled();
    await unavailable(action(page, "Edit"));
    await unavailable(action(page, "Delete"));
  });

test("read-only authority keeps search and details available without mutation controls", async ({
  page,
}) => {
  const f = await fixture(page, { level: 1, permissions: ["settings.read"] });
  await expect(englishName(page)).toHaveValue(names.en);
  await expect(englishName(page)).toBeDisabled();
  await unavailable(action(page, "Edit"));
  await unavailable(action(page, "Delete"));
  await unavailable(action(page, "Add Investigation"));
  await page
    .getByRole("searchbox", { name: "Search Investigations" })
    .fill("Chest");
  await editor(page)
    .getByRole("button", { name: "Chest X-ray", exact: true })
    .click();
  await expect(englishName(page)).toHaveValue("Chest X-ray");
  expect(f.writes).toEqual([]);
});

test("separate delete-only authority can confirm removal without create or edit authority", async ({
  page,
}) => {
  const f = await fixture(page, {
    legacy: true,
    permissions: ["settings.read", "settings.delete"],
  });
  await unavailable(action(page, "Edit"));
  await unavailable(action(page, "Add Investigation"));
  await expect(englishName(page)).toBeDisabled();
  await action(page, "Delete").click();
  await page
    .getByRole("dialog", { name: "Delete Investigation", exact: true })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(
    f.writes[0].value.investigations.some(
      (item: any) => item.id === "cbc/legacy",
    ),
  ).toBe(false);
});

test("a closed investigation item blocks its edit and delete while allowing other records", async ({
  page,
}) => {
  const f = await fixture(page, { closedItem: true });
  await expect
    .poll(() => f.accessRequests.includes("investigations/cbc%2Flegacy"))
    .toBe(true);
  await unavailable(action(page, "Edit"));
  await unavailable(action(page, "Delete"));
  await expect(englishName(page)).toBeDisabled();
  await editor(page)
    .getByRole("button", { name: "Chest X-ray", exact: true })
    .click();
  await expect(action(page, "Edit")).toBeEnabled();
  expect(f.writes).toEqual([]);
});

test("a closed investigation application keeps the catalog visible and blocks all writes", async ({
  page,
}) => {
  const f = await fixture(page, { closedApplication: true });
  await expect(editor(page).locator(".investigation-select")).toHaveCount(4);
  await unavailable(action(page, "Edit"));
  await unavailable(action(page, "Delete"));
  await unavailable(action(page, "Add Investigation"));
  await expect(englishName(page)).toBeDisabled();
  expect(f.writes).toEqual([]);
});

test("offline state blocks saving while retaining the investigation draft", async ({
  page,
}) => {
  const f = await fixture(page);
  await action(page, "Edit").click();
  await englishName(page).fill("Retained offline draft");
  await page.context().setOffline(true);
  await expect(action(page, "Save")).toBeDisabled();
  await expect(englishName(page)).toHaveValue("Retained offline draft");
  expect(f.writes).toEqual([]);
  await page.context().setOffline(false);
  await expect(action(page, "Save")).toBeEnabled();
  await expect(englishName(page)).toHaveValue("Retained offline draft");
});
