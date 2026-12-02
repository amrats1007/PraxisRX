import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { preparationFixture, row } from "./reception-preparation-fixture";
import { openReceptionFilters } from "./helpers/reception-fixture";

test.use({ serviceWorkers: "block" });

function patientRow(page: Page, name = row.patientName) {
  return page
    .locator(".reception-queue-panel tbody tr")
    .filter({ hasText: name })
    .first();
}

async function openAction(
  page: Page,
  action = "Complaint and Measurements",
  lang = "en",
) {
  await patientRow(page)
    .locator("details.reception-action-menu > summary")
    .click();
  await page
    .getByRole("group", {
      name: lang === "ar" ? "مزيد من الإجراءات" : "More Actions",
      exact: true,
    })
    .getByRole("button", { name: action, exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: action, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function preparationResponse(page: Page, data: () => any) {
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) => route.fulfill({ json: { data: data() } }),
  );
}

async function dayResponse(page: Page, rows: () => any[]) {
  await page.route("**/api/v1/staff/reception/day?*", (route) => {
    const visits = rows();
    return route.fulfill({
      json: {
        data: {
          day: "2030-01-14",
          serverNow: "2030-01-14T10:00:00Z",
          nextDayAt: "2030-01-14T22:00:00Z",
          rows: visits,
          room: null,
          counts: {
            waiting: visits.filter((visit) => visit.status === "waiting")
              .length,
            expected: 0,
            inRoom: visits.filter((visit) => visit.status === "in_room").length,
            postConsultation: 0,
            previous: 0,
          },
          hasMore: false,
        },
      },
    });
  });
  await page.evaluate(() => (window as any).preparationRefresh());
}

function recordCall(
  calls: Awaited<ReturnType<typeof preparationFixture>>,
  route: any,
) {
  const request = route.request();
  calls.push({
    path: new URL(request.url()).pathname,
    method: request.method(),
    body: request.postDataJSON(),
    key: request.headers()["idempotency-key"],
  });
}

test("preparation identifies the selected patient without requiring registry access", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  await expect(
    patientRow(page).locator(".reception-patient-reference bdi"),
  ).toHaveText("2468");
  const dialog = await openAction(page);
  await expect(dialog.locator(".modal-subtitle")).toHaveText(
    "Chief complaint and measurements before the consultation",
  );
  await expect(
    dialog.getByLabel("Chief Complaint", { exact: true }),
  ).toBeVisible();
  expect(calls.some((call) => call.path.includes("/staff/patients"))).toBe(
    false,
  );
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
});

test("an empty complaint and measurements form cannot be saved", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  const dialog = await openAction(page);
  const save = dialog
    .locator(".reception-preparation-footer")
    .getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await expect(save).toHaveAttribute(
    "aria-description",
    "Enter the complaint or at least one measurement before saving",
  );
  // Whitespace is not data.
  const complaint = dialog.getByLabel("Chief Complaint", { exact: true });
  await complaint.fill("   ");
  await expect(save).toBeDisabled();
  await complaint.press("Enter");
  await dialog.getByLabel("Weight · kg", { exact: true }).press("Enter");
  expect(calls.filter((call) => call.path.endsWith("/observations"))).toEqual(
    [],
  );
  await complaint.fill("Synthetic cough");
  await expect(save).toBeEnabled();
  await complaint.fill("");
  await expect(save).toBeDisabled();
  await dialog.getByLabel("Weight · kg", { exact: true }).fill("17.5");
  await expect(save).toBeEnabled();
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(
    calls.filter((call) => call.path.endsWith("/observations")),
  ).toHaveLength(1);
});

test("row measurements allow a partial save then completion before room entry", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  await expect(
    patientRow(page).getByRole("button", { name: "Enter Room", exact: true }),
  ).toBeDisabled();
  let dialog = await openAction(page);
  const save = dialog
    .locator(".reception-preparation-footer")
    .getByRole("button", { name: "Save", exact: true });
  await expect(save).toHaveAttribute("form", "reception-intake-visit-a");
  await dialog.getByLabel("Weight · kg", { exact: true }).fill("17.5");
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(
    patientRow(page).getByRole("button", { name: "Enter Room", exact: true }),
  ).toBeDisabled();
  dialog = await openAction(page);
  await expect(dialog.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "17.5",
  );
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Synthetic cough");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const writes = calls.filter((call) => call.path.endsWith("/observations"));
  expect(writes).toHaveLength(2);
  expect(writes[0].body).toMatchObject({
    version: 3,
    chiefComplaint: "",
    observations: { weight: { value: 17.5, unit: "kg" } },
  });
  expect(writes[1].body).toMatchObject({
    version: 4,
    chiefComplaint: "Synthetic cough",
    observations: { weight: { value: 17.5, unit: "kg" } },
  });
  expect(writes[1].key).not.toBe(writes[0].key);
  await patientRow(page)
    .getByRole("button", { name: "Enter Room", exact: true })
    .click();
  dialog = page.getByRole("dialog", { name: "Enter Room", exact: true });
  await dialog.getByRole("button", { name: "Enter Room", exact: true }).click();
  await expect(
    dialog.getByText("Visit payment is incomplete", { exact: true }),
  ).toBeVisible();
  await expect(dialog).toBeVisible();
  expect(
    calls.some(
      (call) =>
        call.path.includes("/patients") || call.path.includes("/records"),
    ),
  ).toBe(false);
});

test("preparation footer preserves pending-command and revoked-access guards", async ({
  page,
}) => {
  await preparationFixture(page);
  let finish: (() => Promise<void>) | undefined;
  let submissions = 0;
  await page.route("**/api/v1/staff/visits/visit-a/observations", (route) => {
    submissions++;
    finish = () => route.fulfill({ json: { data: { ...row, version: 4 } } });
  });
  let dialog = await openAction(page);
  await dialog
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Owned partial intake");
  const save = dialog
    .locator(".reception-preparation-footer")
    .getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect.poll(() => submissions).toBe(1);
  await expect(save).toBeDisabled();
  await page.evaluate(() =>
    (window as any).preparationPermissions(["queue.read"]),
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await finish!();
  await page.evaluate(() =>
    (window as any).preparationPermissions([
      "queue.read",
      "visits.intake",
      "visits.intake.create",
    ]),
  );
  dialog = page.getByRole("dialog", {
    name: "Complaint and Measurements",
    exact: true,
  });
  if (!(await dialog.count())) dialog = await openAction(page);
  await expect(
    dialog.getByText(
      "Review and adopt an existing record to resolve the previous command. Absence from this page does not prove it failed.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Save", exact: true }),
  ).toHaveCount(0);
  expect(submissions).toBe(1);
});

test("read-only preparation exposes saved intake without a write action", async ({
  page,
}) => {
  const calls = await preparationFixture(page, ["queue.read", "clinical.read"]);
  await preparationResponse(page, () => ({
    visit: row,
    intake: {
      version: 3,
      chiefComplaint: "Reviewed cough",
      observations: {
        weight: { value: 17.5, unit: "kg", measuredAt: "2030-01-14T09:00:00Z" },
      },
      requirements: ["chiefComplaint"],
      fields: [
        { key: "weight", nameEn: "Weight", nameAr: "الوزن", unit: "kg" },
      ],
    },
  }));
  const dialog = await openAction(page);
  await expect(
    dialog.getByText("Reviewed cough", { exact: true }),
  ).toBeVisible();
  await expect(dialog.getByText("17.5 kg", { exact: true })).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: /^(Save|Edit)$/ }),
  ).toHaveCount(0);
  await expect(dialog.locator("input, textarea, select")).toHaveCount(0);
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
});

test("unverified transfer never bypasses the server room-entry payment guard", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  const current = {
    ...row,
    paymentMode: "transfer",
    transferType: "instapay",
    readiness: { ...row.readiness, preparationStatus: "complete" },
  };
  await dayResponse(page, () => [current]);
  await preparationResponse(page, () => ({ visit: current }));
  await expect(
    patientRow(page).getByLabel("InstaPay", { exact: true }),
  ).toBeVisible();
  await patientRow(page)
    .getByRole("button", { name: "Enter Room", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Enter Room", exact: true });
  await dialog.getByRole("button", { name: "Enter Room", exact: true }).click();
  await expect(
    dialog.getByText("Visit payment is incomplete", { exact: true }),
  ).toBeVisible();
  expect(
    calls.filter((call) => call.path.endsWith("/room-entry")),
  ).toHaveLength(1);
  expect(
    calls.filter(
      (call) => call.method === "POST" && /payments|transfers/.test(call.path),
    ),
  ).toEqual([]);
});

test("live intake keeps its edited version and a separate visit-edit draft", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  let dialog = await openAction(page, "Edit Visit");
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("Notes", { exact: true }).fill("Keep visit draft");
  await page.keyboard.press("Escape");
  dialog = await openAction(page);
  await dialog
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Local draft");
  await preparationResponse(page, () => ({
    visit: { ...row, version: 9 },
    intake: {
      version: 9,
      chiefComplaint: "Server update",
      observations: {},
      requirements: ["chiefComplaint"],
      fields: [
        { key: "weight", nameEn: "Weight", nameAr: "الوزن", unit: "kg" },
      ],
    },
  }));
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    dialog.getByRole("alert").filter({ hasText: "Record changed." }),
  ).toBeVisible();
  await expect(
    dialog.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("Local draft");
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(
    calls.find((call) => call.path.endsWith("/observations"))?.body,
  ).toMatchObject({ version: 3, chiefComplaint: "Local draft" });
  dialog = await openAction(page, "Edit Visit");
  await expect(dialog.getByLabel("Notes", { exact: true })).toHaveValue(
    "Keep visit draft",
  );
  expect(calls.filter((call) => call.path.endsWith("/registration"))).toEqual(
    [],
  );
});

test("optional external results never block server room entry after preparation", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  const current = {
    ...row,
    readiness: {
      paymentStatus: "unavailable",
      reason: "consultation_charge_missing",
      hasPendingTransfer: false,
      preparationStatus: "complete",
    },
  };
  await dayResponse(page, () => [current]);
  await preparationResponse(page, () => ({ visit: current }));
  await page.route("**/api/v1/staff/visits/visit-a/room-entry", (route) => {
    recordCall(calls, route);
    return route.fulfill({
      json: { data: { ...current, status: "in_room", version: 4 } },
    });
  });
  await patientRow(page)
    .getByRole("button", { name: "Enter Room", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Enter Room", exact: true });
  await dialog.getByRole("button", { name: "Enter Room", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(
    calls.filter((call) => call.path.endsWith("/room-entry")),
  ).toHaveLength(1);
  expect(calls.find((call) => call.path.endsWith("/room-entry"))?.body).toEqual(
    { version: 3 },
  );
  expect(
    calls.filter(
      (call) =>
        call.method === "POST" &&
        /external|test-orders|attachments/.test(call.path),
    ),
  ).toEqual([]);
});

test("queue urgency and display filters never submit queue mutations", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  const current = [
    {
      ...row,
      id: "first",
      visitId: "first",
      patientName: "First manual",
      queueOrder: 1,
    },
    {
      ...row,
      id: "urgent",
      visitId: "urgent",
      patientName: "Urgent manual",
      priority: "urgent",
      queueOrder: 2,
    },
  ];
  await dayResponse(page, () => current);
  await expect(page.locator("tbody tr").first()).toContainText("First manual");
  await expect(page.locator("tbody tr").nth(1)).toContainText("Urgent");
  current.push({
    ...row,
    id: "later",
    visitId: "later",
    patientName: "Later arrival",
    queueOrder: 3,
  });
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(page.locator("tbody tr").last()).toContainText("Later arrival");
  await openReceptionFilters(page, "queue");
  await page
    .getByRole("combobox", { name: "Visit Priority", exact: true })
    .selectOption("urgent");
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1280])
    test(`${lang} ${width}px modal action footer keeps its height across view edit and cancel`, async ({
      page,
    }) => {
      const calls = await preparationFixture(page);
      await preparationResponse(page, () => ({
        visit: row,
        intake: {
          version: 3,
          chiefComplaint: "Saved complaint",
          observations: { weight: { value: 18, unit: "kg" } },
          requirements: ["chiefComplaint"],
          fields: [
            {
              key: "chiefComplaint",
              nameAr: "الشكوى الرئيسية",
              nameEn: "Chief Complaint",
              required: true,
            },
            ...Array.from({ length: 10 }, (_, index) => ({
              key: "metric" + index,
              nameAr: "قياس " + index,
              nameEn: "Measurement " + index,
              unit: "cm",
            })),
          ],
        },
      }));
      await page.route("**/api/v1/staff/data-access?*", (route) =>
        route.fulfill({
          json: {
            data: { closed: false, version: 1, canClose: true, canOpen: true },
          },
        }),
      );
      const css = readdirSync(resolve("dist/assets")).find((name) =>
        name.endsWith(".css"),
      )!;
      await page.addStyleTag({
        content: readFileSync(resolve("dist/assets", css), "utf8"),
      });
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate((value) => {
        (window as any).preparationLanguage(value);
        document.documentElement.lang = value;
        document.documentElement.dir = value === "ar" ? "rtl" : "ltr";
      }, lang);
      for (const theme of ["light", "dark"]) {
        await page.evaluate(
          (value) => (document.documentElement.dataset.theme = value),
          theme,
        );
        const dialog = await openAction(
          page,
          lang === "ar" ? "الشكوى والقياسات" : "Complaint and Measurements",
          lang,
        );
        const footer = dialog.locator(".reception-preparation-footer");
        const measure = () =>
          footer.evaluate((node) => {
            const box = node.getBoundingClientRect();
            const buttons = [...node.querySelectorAll("button")].map((button) =>
              button.getBoundingClientRect(),
            );
            return {
              height: box.height,
              top: box.top,
              bottom: box.bottom,
              buttonCenters: buttons.map(
                (button) => button.top + button.height / 2,
              ),
            };
          });
        await expect(
          footer.getByRole("button", {
            name: lang === "ar" ? "إغلاق" : "Close",
            exact: true,
          }),
        ).toBeEnabled();
        await page.evaluate(() => document.fonts.ready);
        const before = await measure();
        if (lang === "ar" && theme === "light")
          await dialog.screenshot({
            path: test.info().outputPath("footer-view.png"),
          });
        await footer
          .getByRole("button", {
            name: lang === "ar" ? "تعديل" : "Edit",
            exact: true,
          })
          .click();
        await expect(
          footer.getByRole("button", {
            name: lang === "ar" ? "حفظ" : "Save",
            exact: true,
          }),
        ).toBeEnabled();
        const editing = await measure();
        if (lang === "ar" && theme === "light")
          await dialog.screenshot({
            path: test.info().outputPath("footer-edit.png"),
          });
        await test.info().attach(`footer-geometry-${theme}`, {
          body: JSON.stringify({ lang, width, theme, before, editing }),
          contentType: "application/json",
        });
        expect(
          Math.abs(editing.height - before.height),
          JSON.stringify({ before, editing }),
        ).toBeLessThanOrEqual(1);
        expect(Math.abs(editing.top - before.top)).toBeLessThanOrEqual(1);
        expect(
          Math.max(...before.buttonCenters) - Math.min(...before.buttonCenters),
        ).toBeLessThanOrEqual(1);
        expect(
          Math.max(...editing.buttonCenters) -
            Math.min(...editing.buttonCenters),
        ).toBeLessThanOrEqual(1);
        await footer
          .getByRole("button", {
            name: lang === "ar" ? "إلغاء" : "Cancel",
            exact: true,
          })
          .click();
        await expect(
          footer.getByRole("button", {
            name: lang === "ar" ? "تعديل" : "Edit",
            exact: true,
          }),
        ).toBeEnabled();
        expect(
          Math.abs((await measure()).height - before.height),
        ).toBeLessThanOrEqual(1);
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
      }
      expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
    });

test("mobile measurements retain internal scrolling focus and Escape in both languages and themes", async ({
  page,
}, testInfo) => {
  await preparationFixture(page);
  await preparationResponse(page, () => ({
    visit: row,
    intake: {
      version: 3,
      chiefComplaint: "",
      observations: {},
      requirements: ["chiefComplaint"],
      fields: Array.from({ length: 10 }, (_, index) => ({
        key: "custom" + index,
        nameEn: "Measurement " + (index + 1),
        nameAr: "قياس " + (index + 1),
        unit: "cm",
      })),
    },
  }));
  const css = readdirSync(resolve("dist/assets")).find((name) =>
    name.endsWith(".css"),
  )!;
  await page.addStyleTag({
    content: readFileSync(resolve("dist/assets", css), "utf8"),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const lang of ["en", "ar"]) {
    await page.evaluate((value) => {
      (window as any).preparationLanguage(value);
      document.documentElement.lang = value;
      document.documentElement.dir = value === "ar" ? "rtl" : "ltr";
    }, lang);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      const dialog = await openAction(
        page,
        lang === "ar" ? "الشكوى والقياسات" : "Complaint and Measurements",
        lang,
      );
      await expect
        .poll(() =>
          dialog
            .locator(".modal-content")
            .evaluate((el) => el.scrollHeight > el.clientHeight),
        )
        .toBe(true);
      await page.keyboard.press("Tab");
      expect(
        await dialog.evaluate((el) => el.contains(document.activeElement)),
      ).toBe(true);
      await dialog.locator(".modal-content").evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await expect(
        dialog.getByRole("button", {
          name: lang === "ar" ? "حفظ" : "Save",
          exact: true,
        }),
      ).toBeInViewport();
      await page.screenshot({
        path: testInfo.outputPath(
          "measurements-" + lang + "-" + theme + ".png",
        ),
      });
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      // The action button lives in a menu portal which closes on selection;
      // focus returns to the surviving row disclosure.
      await expect(
        patientRow(page).locator("details.reception-action-menu > summary"),
      ).toBeFocused();
    }
  }
});

test("measurement definitions and saved provenance remain pinned during live updates", async ({
  page,
}) => {
  const calls = await preparationFixture(page, ["visits.intake"]);
  const observation = {
    value: 7,
    unit: "mg/L",
    measuredAt: "2029-12-01T09:00:00Z",
    posture: "",
  };
  let version = 3,
    unit = "mg/L";
  await preparationResponse(page, () => ({
    visit: { ...row, version },
    intake: {
      version,
      chiefComplaint: "Saved complaint",
      observations: { marker: observation },
      requirements: ["chiefComplaint"],
      fields: [
        {
          key: "marker",
          nameEn: version === 3 ? "Custom marker" : "Updated marker",
          nameAr: "مؤشر مخصص",
          unit,
        },
      ],
      observationHistory: [],
    },
  }));
  const dialog = await openAction(page);
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Complaint only correction");
  version = 9;
  unit = "g/L";
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    dialog
      .getByRole("alert")
      .filter({ hasText: "Measurement definitions changed" }),
  ).toBeVisible();
  await expect(
    dialog.getByLabel("Custom marker · mg/L", { exact: true }),
  ).toHaveValue("7");
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const write = calls.find((call) => call.path.endsWith("/observations"));
  expect(write?.body.version).toBe(3);
  expect(write?.body.observations.marker).toEqual(observation);
  expect(write?.body.chiefComplaint).toBe("Complaint only correction");
  expect(calls.some((call) => call.path.includes("workflow-settings"))).toBe(
    false,
  );
});

test("manual queue movement submits current source and anchor versions only on confirmation", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  const other = {
    ...row,
    id: "visit-b",
    visitId: "visit-b",
    patientName: "Nour Synthetic",
    version: 7,
    queueOrder: 2,
  };
  await dayResponse(page, () => [row, other]);
  await page.route("**/api/v1/staff/visits/visit-a/queue/reorder", (route) => {
    recordCall(calls, route);
    return route.fulfill({ json: { data: { saved: true } } });
  });
  const grip = patientRow(page).locator(".reception-reorder-grip");
  await expect(grip).toBeEnabled();
  await grip.focus();
  await grip.press("Space");
  await grip.press("ArrowDown");
  expect(calls.filter((call) => call.method === "POST")).toEqual([]);
  await grip.press("Enter");
  await expect
    .poll(
      () => calls.filter((call) => call.path.endsWith("/queue/reorder")).length,
    )
    .toBe(1);
  expect(
    calls.find((call) => call.path.endsWith("/queue/reorder"))?.body,
  ).toEqual({
    version: 3,
    operatingDay: "2030-01-14",
    anchorVisitId: "visit-b",
    anchorVersion: 7,
    placement: "after",
    reason: "Drag and drop reorder",
  });
});

test("registration priority refresh preserves dirty intake and never auto-reorders the queue", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  let current = {
    ...row,
    source: "Legacy clinic source",
    doctorNote: "Original doctor note",
    notes: "Organizational notes retained",
  };
  await preparationResponse(page, () => ({
    visit: current,
    intake: {
      version: current.version,
      chiefComplaint: "",
      observations: {},
      requirements: ["chiefComplaint"],
      fields: [],
    },
  }));
  await dayResponse(page, () => [current]);
  await page.route("**/api/v1/staff/visits/visit-a/registration", (route) => {
    recordCall(calls, route);
    current = { ...current, ...route.request().postDataJSON(), version: 4 };
    return route.fulfill({ json: { data: current } });
  });
  let dialog = await openAction(page);
  await dialog
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Keep original intake");
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const draft = (window as any).preparationDrafts.current[
      "preparation:visit-a"
    ];
    draft.sections.registration = {
      visitType: "exam",
      priority: "normal",
      source: "Legacy clinic source",
      notes: "Organizational notes retained",
      paymentMode: "later",
      transferType: "instapay",
    };
    draft.versions["dirty:registration"] = 1;
  });
  dialog = await openAction(page, "Edit Visit");
  const source = dialog.getByRole("combobox", { name: "Source", exact: true });
  await expect(source).toHaveValue("Legacy clinic source");
  await expect(source.locator('option[value="staff"]')).toHaveText("Reception");
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("Priority", { exact: true }).selectOption("urgent");
  await expect(
    dialog.getByLabel("Note to Doctor", { exact: true }),
  ).toHaveValue("Original doctor note");
  await dialog.getByLabel("Note to Doctor", { exact: true }).fill("");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(patientRow(page)).toContainText("Urgent");
  expect(
    calls.find((call) => call.path.endsWith("/registration"))?.body,
  ).toMatchObject({
    version: 3,
    priority: "urgent",
    source: "Legacy clinic source",
    doctorNote: "",
    notes: "Organizational notes retained",
  });
  dialog = await openAction(page);
  await expect(
    dialog.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("Keep original intake");
  expect(
    await page.evaluate(
      () =>
        (window as any).preparationDrafts.current["preparation:visit-a"]
          .versions.intake,
    ),
  ).toBe(3);
  await page.keyboard.press("Escape");
  await openReceptionFilters(page, "queue");
  await page
    .getByRole("searchbox", { name: "Search", exact: true })
    .fill("Nour");
  expect(
    calls.filter(
      (call) =>
        call.method === "POST" && /\/queue(?:\/reorder)?$/.test(call.path),
    ),
  ).toEqual([]);
});

test("known room-exit version rejection requires a reviewed retry with a new command key", async ({
  page,
}) => {
  await preparationFixture(page);
  let version = 4;
  const exits: { key: string; body: any }[] = [];
  await dayResponse(page, () => [{ ...row, status: "in_room", version }]);
  await preparationResponse(page, () => ({
    visit: { ...row, status: "in_room", version },
  }));
  await page.route("**/api/v1/staff/visits/visit-a/room-exit", (route) => {
    exits.push({
      key: route.request().headers()["idempotency-key"],
      body: route.request().postDataJSON(),
    });
    if (exits.length === 1) {
      version = 5;
      return route.fulfill({
        status: 409,
        json: {
          error: { code: "conflict", message: "Record version changed" },
        },
      });
    }
    return route.fulfill({
      json: {
        data: { id: "visit-a", status: "post_consultation", version: 6 },
      },
    });
  });
  await patientRow(page)
    .getByRole("button", { name: "Exit Room", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Exit Room", exact: true });
  await dialog.getByRole("button", { name: "Exit Room", exact: true }).click();
  await expect(
    dialog.getByText("Record version changed", { exact: true }),
  ).toBeVisible();
  await page.evaluate(() => (window as any).preparationRefresh());
  const review = dialog.getByRole("button", {
    name: "Use Reviewed Current Version",
    exact: true,
  });
  await expect(review).toBeVisible();
  expect(exits).toHaveLength(1);
  await review.click();
  await dialog
    .getByLabel("Visit Status After Exit", { exact: true })
    .selectOption("waiting");
  await dialog.getByRole("button", { name: "Exit Room", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(exits).toHaveLength(2);
  expect(exits[0].body).toEqual({ version: 4, status: "post_consultation" });
  expect(exits[1].body).toEqual({ version: 5, status: "waiting" });
  expect(exits[1].key).not.toBe(exits[0].key);
});

test("confirmed intake reloads saved measurements after an asynchronous current-version refresh", async ({
  page,
}) => {
  await preparationFixture(page);
  let version = 3,
    complaint = "";
  let observations: any = {};
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    async (route) => {
      if (version === 4)
        await new Promise((resolve) => setTimeout(resolve, 250));
      return route.fulfill({
        json: {
          data: {
            visit: { ...row, version },
            intake: {
              patientId: "source-child",
              version,
              chiefComplaint: complaint,
              observations,
              requirements: ["chiefComplaint", "weight"],
              fields: [
                {
                  key: "weight",
                  nameAr: "الوزن",
                  nameEn: "Weight",
                  unit: "kg",
                },
              ],
            },
          },
        },
      });
    },
  );
  await page.route("**/api/v1/staff/visits/visit-a/observations", (route) => {
    const body = route.request().postDataJSON();
    observations = body.observations;
    complaint = body.chiefComplaint;
    version = 4;
    return route.fulfill({ json: { data: { ...row, version } } });
  });
  let dialog = await openAction(page);
  await dialog
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Reviewed synthetic cough");
  await dialog.getByLabel("Weight · kg", { exact: true }).fill("17.5");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  dialog = await openAction(page);
  await expect(dialog.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "17.5",
  );
  await expect(
    dialog.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("Reviewed synthetic cough");
});
