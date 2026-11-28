import { expect, test, type Locator, type Page } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

type Entry = "generic" | "combined" | "patient-only" | "bound";
async function fixture(
  page: Page,
  lang: "ar" | "en" = "en",
  patientOnly = false,
) {
  await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
  const f = await registrationDesignFixture(page, {
    lang,
    patientOnly,
    extraPermissions: ["*"],
  });
  const open = async (entry: Entry) => {
    if (entry === "combined" || entry === "bound") {
      const search = page.locator(".reception-patient-search");
      await search
        .getByRole("combobox")
        .fill(entry === "bound" ? "Nour" : "Synthetic unmatched clear patient");
      await search
        .getByRole("option")
        .filter({
          hasText:
            entry === "bound"
              ? f.patient.name
              : f.ar
                ? "تسجيل مريض جديد"
                : "Register New Patient",
        })
        .click();
    } else {
      await page
        .locator(".reception-heading-actions")
        .getByRole("button", {
          name:
            entry === "patient-only"
              ? f.ar
                ? "مريض جديد"
                : "New Patient"
              : f.ar
                ? "تسجيل/حجز زيارة"
                : "Register / Book Visit",
          exact: true,
        })
        .click();
    }
    return page.getByRole("dialog");
  };
  return { ...f, open };
}

async function section(dialog: Locator, selector: string) {
  const details = dialog.locator(selector);
  if (!(await details.evaluate((node: HTMLDetailsElement) => node.open)))
    await details.locator(":scope > summary").click();
  return details;
}

test("doctor note Clear resets a selected patient's visit without writing", async ({
  page,
}) => {
  const f = await fixture(page);
  const dialog = await f.open("bound");
  await dialog
    .getByLabel("Note to Doctor", { exact: true })
    .fill("A visit draft to clear");
  await dialog.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(
    dialog.getByLabel("Note to Doctor", { exact: true }),
  ).toHaveValue("");
  await expect(
    dialog.locator(".reception-registration-identity"),
  ).toContainText(f.patient.name);
  expect(f.mutations).toEqual([]);
});

async function identity(dialog: Locator, name = "Synthetic clear patient") {
  await dialog.locator('[name="name"]').fill(name);
  await dialog.locator('[data-phone-name="phone"]').fill("01044444444");
  await dialog.locator('[name="address"]').fill("Synthetic address to clear");
}

async function choose(dialog: Locator, name: string, query = "Nour") {
  await dialog
    .getByRole("combobox", { name: "Search Patient", exact: true })
    .fill(query);
  await dialog.getByRole("option").filter({ hasText: name }).click();
}

async function clinical(dialog: Locator) {
  await section(dialog, ".registration-intake-details");
  await dialog
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Synthetic complaint to clear");
  await section(dialog, ".registration-intake-details");
  await dialog.getByLabel("Weight", { exact: true }).fill("12");
  await dialog.getByLabel("Temperature", { exact: true }).fill("37.2");
  await dialog.getByLabel("Height", { exact: true }).fill("90");
  await dialog
    .getByLabel("Height Posture", { exact: true })
    .selectOption("recumbent");
}

async function booking(dialog: Locator) {
  await dialog.getByRole("button", { name: "Book Visit", exact: true }).click();
  await dialog.getByLabel("Date", { exact: true }).fill("2026-10-20");
  await dialog
    .getByLabel("Organizational Notes", { exact: true })
    .fill("Synthetic booking notes to clear");
  await dialog
    .getByLabel("Note to Doctor", { exact: true })
    .fill("Synthetic doctor note to clear");
}

async function emptyClinical(dialog: Locator) {
  await section(dialog, ".registration-intake-details");
  await expect(
    dialog.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("");
  await section(dialog, ".registration-intake-details");
  for (const name of ["Weight", "Temperature", "Height"])
    await expect(dialog.getByLabel(name, { exact: true })).toHaveValue("");
  await expect(
    dialog.getByLabel("Height Posture", { exact: true }),
  ).toHaveValue("standing");
}

test("Arabic patient-only Clear empties identity age and contacts without writing and keeps its mobile footer usable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const f = await fixture(page, "ar", true),
    dialog = await f.open("patient-only"),
    clear = dialog.getByRole("button", { name: "تفريغ", exact: true });
  await expect(clear).toBeVisible();
  await identity(dialog);
  await dialog.getByLabel("تاريخ الميلاد", { exact: true }).fill("2023-05-01");
  await dialog.getByRole("radio", { name: "إدخال السن", exact: true }).check();
  await dialog
    .getByRole("spinbutton", { name: "السنوات", exact: true })
    .fill("2");
  await dialog
    .getByRole("spinbutton", { name: "الشهور", exact: true })
    .fill("3");
  await dialog.locator('input[name="gender"][value="female"]').check();
  const contacts = dialog.locator(".registration-contact-details");
  await contacts
    .getByLabel("الاسم 1", { exact: true })
    .fill("Synthetic first contact");
  await contacts
    .getByRole("button", { name: "إضافة جهة اتصال", exact: true })
    .click();
  await contacts
    .getByLabel("الاسم 2", { exact: true })
    .fill("Synthetic second contact");
  await page.context().setOffline(true);
  await expect(clear).toBeEnabled();
  await clear.click();
  await page.context().setOffline(false);
  await expect(dialog).toBeVisible();
  for (const name of ["name", "phone", "address"])
    await expect(dialog.locator(`[name="${name}"]`)).toHaveValue("");
  await expect(dialog.getByLabel("تاريخ الميلاد", { exact: true })).toHaveValue(
    "",
  );
  await expect(
    dialog.getByRole("radio", { name: "استخدام تاريخ الميلاد", exact: true }),
  ).toBeChecked();
  await expect(dialog.locator('input[name="gender"]:checked')).toHaveCount(0);
  await expect(contacts.locator("input")).toHaveCount(4);
  expect(
    await contacts
      .locator("input")
      .evaluateAll((nodes) =>
        nodes.every((node) => (node as HTMLInputElement).value === ""),
      ),
  ).toBe(true);
  for (const name of ["حفظ", "تفريغ", "إلغاء"])
    await expect(
      dialog.getByRole("button", { name, exact: true }),
    ).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await dialog
    .locator(".reception-dialog-footer")
    .screenshot({ path: test.info().outputPath("clear-footer-ar-390.png") });
  await dialog.press("Escape");
  await f.open("patient-only");
  await expect(dialog.locator('[name="name"]')).toHaveValue("");
  await expect(dialog.getByLabel("تاريخ الميلاد", { exact: true })).toHaveValue(
    "",
  );
  expect(f.mutations).toEqual([]);
});

test("combined Clear returns to blank creation and removes both arrival and booking drafts without writes", async ({
  page,
}) => {
  const f = await fixture(page),
    dialog = await f.open("combined"),
    clear = dialog.getByRole("button", { name: "Clear", exact: true });
  await expect(clear).toBeVisible();
  await identity(dialog);
  await dialog.getByLabel("Date of Birth", { exact: true }).fill("2023-05-01");
  await dialog.locator(`input[name="gender"][value="female"]`).check();
  await dialog
    .locator(".registration-contact-details input")
    .first()
    .fill("Synthetic contact");
  await clinical(dialog);
  await dialog.getByLabel("Priority", { exact: true }).selectOption("urgent");
  await dialog
    .getByLabel("Registration / Booking Source", { exact: true })
    .selectOption("phone");
  await booking(dialog);
  await dialog
    .getByLabel("Payment Method", { exact: true })
    .selectOption("later");
  await clear.click();
  await expect(
    dialog.getByRole("button", { name: "Register Visit", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.locator('[name="name"]')).toHaveValue("");
  await expect(dialog.locator('[data-phone-name="phone"]')).toHaveValue("");
  await expect(dialog.getByLabel("Date of Birth", { exact: true })).toHaveValue(
    "",
  );
  await expect(dialog.getByLabel("Gender", { exact: true })).toHaveValue("");
  await expect(
    dialog.getByLabel("Note to Doctor", { exact: true }),
  ).toHaveValue("");
  await expect(
    dialog.getByRole("combobox", { name: "Search Patient", exact: true }),
  ).toHaveCount(0);
  await expect(dialog.getByLabel("Priority", { exact: true })).toHaveValue(
    "normal",
  );
  await expect(
    dialog.getByLabel("Registration / Booking Source", { exact: true }),
  ).toHaveValue("walk-in");
  await expect(
    dialog.getByLabel("Organizational Notes", { exact: true }),
  ).toHaveValue("");
  await expect(
    dialog.getByLabel("Payment Method", { exact: true }),
  ).toHaveValue("later");
  expect(
    await dialog
      .locator(".registration-contact-details input")
      .evaluateAll((nodes) =>
        nodes.every((node) => (node as HTMLInputElement).value === ""),
      ),
  ).toBe(true);
  await emptyClinical(dialog);
  await dialog.getByRole("button", { name: "Book Visit", exact: true }).click();
  await expect(dialog.getByLabel("Date", { exact: true })).toHaveValue(
    f.day().day,
  );
  await expect(
    dialog.getByLabel("Booking Position", { exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByLabel("Organizational Notes", { exact: true }),
  ).toHaveValue("");
  await expect(
    dialog.getByLabel("Payment Method", { exact: true }),
  ).toHaveValue("later");
  expect(f.mutations).toEqual([]);
});

test("generic Clear removes its chosen patient and search query and permits a fresh clean selection", async ({
  page,
}) => {
  const f = await fixture(page),
    dialog = await f.open("generic");
  await expect(
    dialog.getByRole("button", { name: "Clear", exact: true }),
  ).toBeVisible();
  await choose(dialog, f.patient.name);
  await clinical(dialog);
  await booking(dialog);
  await dialog.getByRole("button", { name: "Clear", exact: true }).click();
  const search = dialog.getByRole("combobox", {
    name: "Search Patient",
    exact: true,
  });
  await expect(search).toHaveValue("");
  await expect(
    dialog.locator(".registration-search-section").getByRole("option"),
  ).toHaveCount(0);
  await expect(dialog.locator(".reception-registration-identity")).toHaveCount(
    0,
  );
  await expect(
    dialog.getByText("Select a patient to continue registration", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("button", { name: "Register Visit", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await choose(dialog, f.patient.name);
  await emptyClinical(dialog);
  await expect(
    dialog.getByLabel("Organizational Notes", { exact: true }),
  ).toHaveValue("");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(f.mutations).toEqual([]);
});

test("patient-bound Clear keeps its original patient without adding a lookup field", async ({
  page,
}) => {
  const f = await fixture(page);
  const dialog = await f.open("bound");
  await expect(
    dialog.getByRole("button", { name: "Clear", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("combobox", { name: "Search Patient", exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.locator(".reception-registration-identity"),
  ).toContainText(f.patient.name);
  await clinical(dialog);
  await booking(dialog);
  await dialog.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(
    dialog.locator(".reception-registration-identity"),
  ).toContainText(f.patient.name);
  await expect(
    dialog.getByRole("combobox", { name: "Search Patient", exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Register Visit", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await emptyClinical(dialog);
  expect(f.mutations).toEqual([]);
});

test("running and uncertain saves block Clear across reopening and still replay their exact command", async ({
  page,
}) => {
  const f = await fixture(page),
    dialog = await f.open("generic"),
    writes: any[] = [];
  await expect(
    dialog.getByRole("button", { name: "Clear", exact: true }),
  ).toBeVisible();
  await choose(dialog, f.patient.name);
  await section(dialog, ".registration-intake-details");
  await dialog
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Frozen complaint");
  let release!: () => void, started!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve)),
    pending = new Promise<void>((resolve) => (started = resolve));
  await page.route("**/api/v1/staff/visits", async (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.fallback();
    writes.push({
      body: req.postDataJSON(),
      key: req.headers()["idempotency-key"],
    });
    if (writes.length === 1) {
      started();
      await held;
      return route.abort("failed");
    }
    return route.fulfill({
      json: {
        data: {
          ...req.postDataJSON(),
          id: "clear-frozen-visit",
          visitId: "clear-frozen-visit",
          version: 1,
          status: "waiting",
        },
      },
    });
  });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await pending;
  await expect(
    dialog.getByRole("button", { name: "Clear", exact: true }),
  ).toBeDisabled();
  await dialog.press("Escape");
  await f.open("generic");
  await expect(
    dialog.getByRole("button", { name: "Clear", exact: true }),
  ).toBeDisabled();
  expect(writes).toHaveLength(1);
  release();
  await expect(
    dialog.getByRole("button", { name: "Retry Same Request", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Clear", exact: true }),
  ).toBeDisabled();
  await section(dialog, ".registration-intake-details");
  await expect(
    dialog.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("Frozen complaint");
  await dialog
    .getByRole("button", { name: "Retry Same Request", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
  expect(f.mutations).toEqual([]);
});

test("a resolved rejection allows Clear but a confirmed patient with a rejected visit remains guarded", async ({
  page,
}) => {
  const f = await fixture(page),
    writes: { path: string; body: any }[] = [];
  const created = {
    ...f.patient,
    id: "clear-created",
    name: "Synthetic partial patient",
  };
  await page.route("**/api/v1/staff/patients", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    writes.push({ path: "/patients", body: route.request().postDataJSON() });
    return route.fulfill({
      json: { data: { ...created, ...route.request().postDataJSON() } },
    });
  });
  await page.route("**/api/v1/staff/patients/clear-created", (route) =>
    route.fulfill({ json: { data: created } }),
  );
  await page.route("**/api/v1/staff/visits", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    writes.push({ path: "/visits", body: route.request().postDataJSON() });
    return route.fulfill({
      status: 400,
      json: {
        error: { code: "invalid_request", message: "Synthetic rejected visit" },
      },
    });
  });
  const dialog = await f.open("generic");
  await expect(
    dialog.getByRole("button", { name: "Clear", exact: true }),
  ).toBeVisible();
  await choose(dialog, f.patient.name);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Synthetic rejected visit",
  );
  await expect(
    dialog.getByRole("button", { name: "Clear", exact: true }),
  ).toBeEnabled();
  await dialog.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(
    dialog.getByRole("combobox", { name: "Search Patient", exact: true }),
  ).toHaveValue("");
  expect(writes).toHaveLength(1);
  await dialog.press("Escape");
  await f.open("combined");
  await identity(dialog, created.name);
  await dialog.getByLabel("Date of Birth", { exact: true }).fill("2023-05-01");
  await dialog.locator(`input[name="gender"][value="female"]`).check();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Synthetic rejected visit",
  );
  await expect(
    dialog.getByRole("button", { name: "Clear", exact: true }),
  ).toBeDisabled();
  await expect(
    dialog.locator(".reception-registration-identity"),
  ).toContainText(created.name);
  expect(writes.map((write) => write.path)).toEqual([
    "/visits",
    "/patients",
    "/visits",
  ]);
  expect(f.mutations).toEqual([]);
});
