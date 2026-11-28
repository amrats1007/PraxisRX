import { test, expect, type Page } from "@playwright/test";
import {
  serveRegistrationBuild,
  registrationDesignFixture,
} from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

test("desk display controls stay visible on desktop and expand on demand on phones", async ({
  page,
}) => {
  await registrationDesignFixture(page, { lang: "en" });
  const options = page.locator(".reception-display-options");
  await expect(options).toHaveAttribute("open", "");
  await expect(page.locator(".reception-arrangement-buttons")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(options).not.toHaveAttribute("open", "");
  await options.locator("summary").click();
  await expect(options).toHaveAttribute("open", "");
  await expect(page.locator(".reception-layout-tools")).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator(".reception-arrangement-buttons")).toBeVisible();
});
async function fixture(
  page: Page,
  guardian = false,
  file: false | "linked" | "restricted" = false,
  lang: "ar" | "en" = "en",
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (language) => localStorage.setItem("praxisrx-language", language),
    lang,
  );
  const permissions = ["settings.manage", "settings.create", "settings.delete"];
  if (file) permissions.push("patients.read");
  if (file === "linked") permissions.push("guardians.manage");
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: { nameEn: "Synthetic clinic" },
        guardianPortalEnabled: true,
        policies: [],
        visitTypes: [],
      };
    else if (path.endsWith("/auth/me")) {
      if (guardian)
        return route.fulfill({
          status: 401,
          json: { error: { code: "unauthorized", message: "Unauthenticated" } },
        });
      data = {
        actor: {
          id: "ux-admin",
          name: "Synthetic administrator",
          portal: "staff",
          workspaceRole: file ? "assistant" : "admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "synthetic",
      };
    } else if (path.endsWith("/staff/patients"))
      data = [
        {
          id: "ux-child",
          name: "Synthetic child",
          dob: "2021-01-15",
          gender: "male",
          patientNumber: "1",
          guardians: [],
        },
      ];
    else if (path.endsWith("/staff/patients/ux-child"))
      data = {
        id: "ux-child",
        name: "Synthetic child",
        dob: "2021-01-15",
        gender: "male",
        patientNumber: "1",
        guardians: [{ name: "Manual guardian", relationship: "Parent" }],
        linkedGuardians: [
          {
            name: "Synthetic linked guardian",
            relationship: "Mother",
            phone: "01012345678",
            address: "Guardian address",
          },
        ],
        history: [],
      };
    else if (path.endsWith("/staff/bindings"))
      data = [
        {
          id: "ux-binding",
          guardianName: "Synthetic linked guardian",
          verifiedAt: "2026-11-06T12:00:00Z",
        },
      ];
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0 };
    else if (path.endsWith("/staff/settings"))
      data = {
        clinic: {
          nameEn: "Synthetic clinic",
          nameAr: "عيادة تجريبية",
          specialtyAr: "طب الأطفال",
          specialtyEn: "Pediatrics",
        },
        schedule: { days: [], visitTypes: [] },
        _versions: { clinic: 1 },
      };
    await route.fulfill({ json: { data } });
  });
}

test("declining section navigation retains unsaved clinic fields; accepting discards", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/staff/admin/clinic?section=identity");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const field = page.locator('[name="nameEn"]');
  await field.fill("Unsaved synthetic change");
  let prompts = 0;
  page.on("dialog", async (dialog) => {
    prompts++;
    await dialog.dismiss();
  });
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Address & Contacts", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Unsaved Changes" })
    .getByRole("button", { name: "Stay on Page", exact: true })
    .click();
  expect(prompts).toBe(0);
  await expect(field).toHaveValue("Unsaved synthetic change");
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Address & Contacts", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Unsaved Changes" })
    .getByRole("button", { name: "Discard and Leave", exact: true })
    .click();
  await expect(page).toHaveURL(/section=contact/);
});

test("password requirements are described by the input and block premature progress", async ({
  page,
}) => {
  await fixture(page, true);
  await page.goto("/guardian");
  await page
    .getByRole("button", { name: "Create Guardian Account", exact: true })
    .click();
  await page.locator('[name="name"]').fill("Synthetic guardian");
  await page.locator('[data-phone-name="phone"]').fill("01000000000");
  await page.locator('[name="identity"]').fill("12345678901234");
  await page.locator('[name="address"]').fill("Synthetic address");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(0);
  const password = page.locator('[name="password"]');
  await expect(password).toHaveAttribute("minlength", "12");
  const help = await password.getAttribute("aria-describedby");
  expect(help).toBeTruthy();
  await expect(page.locator(`[id="${help}"]`)).toContainText("12");
  await page.locator('[name="username"]').fill("synthetic.guardian");
  await password.fill("123");
  await page.locator('[name="confirm"]').fill("123");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(password).toBeVisible();
});

test("restoring the original value does not prompt on navigation", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/staff/admin/clinic?section=identity");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const field = page.locator('[name="nameEn"]');
  await field.fill("Temporary change");
  await field.fill("Synthetic clinic");
  let prompts = 0;
  page.on("dialog", async (dialog) => {
    prompts++;
    await dialog.dismiss();
  });
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Address & Contacts", exact: true })
    .click();
  await expect(page).toHaveURL(/section=contact/);
  expect(prompts).toBe(0);
  await expect(page.locator("main")).toBeFocused();
  await expect(page.locator("main")).toHaveCSS("outline-style", "none");
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} unsaved settings use an application dialog and preserve edits on stay`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await fixture(page, false, false, lang);
    await page.goto("/staff/admin/clinic?section=identity");
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await page.locator('[name="nameEn"]').fill("My unsaved clinic");
    let native = 0;
    page.on("dialog", async (dialog) => {
      native++;
      await dialog.dismiss();
    });
    const destination = page
      .locator(".administration-app-navigation")
      .getByRole("button", {
        name: ar ? "العنوان والتواصل" : "Address & Contacts",
        exact: true,
      });
    await destination.click();
    const dialog = page.getByRole("dialog", {
      name: ar ? "تعديلات غير محفوظة" : "Unsaved Changes",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await dialog.screenshot({
      path: test.info().outputPath(`unsaved-settings-${lang}.png`),
    });
    await dialog
      .getByRole("button", {
        name: ar ? "البقاء في الصفحة" : "Stay on Page",
        exact: true,
      })
      .click();
    await expect(page.locator('[name="nameEn"]')).toHaveValue(
      "My unsaved clinic",
    );
    await destination.click();
    await dialog
      .getByRole("button", {
        name: ar ? "تجاهل التعديلات والمغادرة" : "Discard and Leave",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/section=contact/);
    expect(native).toBe(0);
  });

test("failed clinic save keeps edits and its inline error", async ({
  page,
}) => {
  await fixture(page);
  await page.route("**/api/v1/staff/settings/clinic", (route) =>
    route.fulfill({
      status: 409,
      json: {
        error: { code: "conflict", message: "Synthetic clinic conflict" },
      },
    }),
  );
  await page.goto("/staff/admin/clinic?section=identity");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator('[name="nameEn"]').fill("Unsaved on failure");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator("form [role=alert]")).toContainText(
    "Synthetic clinic conflict",
  );
  await expect(page.locator('[name="nameEn"]')).toHaveValue(
    "Unsaved on failure",
  );
  let prompts = 0;
  page.on("dialog", async (dialog) => {
    prompts++;
    await dialog.dismiss();
  });
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Address & Contacts", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Unsaved Changes" })
    .getByRole("button", { name: "Stay on Page", exact: true })
    .click();
  expect(prompts).toBe(0);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Address & Contacts", exact: true })
    .click();
  await expect(page).toHaveURL(/section=contact/);
  expect(prompts).toBe(0);
});

test("browser back cancellation keeps the modified section and forward history", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/staff/admin/clinic?section=contact");
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Clinic Identity", exact: true })
    .click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator('[name="nameEn"]').fill("Unsaved before back");
  let prompts = 0;
  page.on("dialog", async (dialog) => {
    prompts++;
    await dialog.dismiss();
  });
  await page.evaluate(() => history.back());
  await page
    .getByRole("dialog", { name: "Unsaved Changes" })
    .getByRole("button", { name: "Stay on Page", exact: true })
    .click();
  expect(prompts).toBe(0);
  await expect(page).toHaveURL(/section=identity/);
  await expect(page.locator('[name="nameEn"]')).toHaveValue(
    "Unsaved before back",
  );
});

for (const leave of [false, true])
  test(`repeated browser back keeps one unsaved decision and consistent history: ${leave}`, async ({
    page,
  }) => {
    await fixture(page);
    await page.goto("/staff/admin/clinic?section=contact");
    const navigation = page.locator(".administration-app-navigation");
    await navigation
      .getByRole("button", { name: "Clinic Identity", exact: true })
      .click();
    await navigation
      .getByRole("button", { name: "Address & Contacts", exact: true })
      .click();
    await navigation
      .getByRole("button", { name: "Clinic Identity", exact: true })
      .click();
    const origin = await page.evaluate(() => history.state.praxisrxIndex);
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.locator('[name="nameEn"]').fill("Repeated back draft");
    await page.evaluate(() => history.back());
    const dialog = page.getByRole("dialog", { name: "Unsaved Changes" });
    await expect(dialog).toBeVisible();
    await page.evaluate(() => history.back());
    await expect
      .poll(() => page.evaluate(() => history.state.praxisrxIndex))
      .toBe(origin - 2);
    await dialog
      .getByRole("button", {
        name: leave ? "Discard and Leave" : "Stay on Page",
        exact: true,
      })
      .click();
    await expect
      .poll(() => page.evaluate(() => history.state.praxisrxIndex))
      .toBe(leave ? origin - 2 : origin);
    if (!leave)
      await expect(page.locator('[name="nameEn"]')).toHaveValue(
        "Repeated back draft",
      );
    await expect(page).toHaveURL(/section=identity/);
  });

test("cancelling back into a legacy unindexed history entry never reloads the form", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/staff/admin/clinic?section=contact");
  await expect(page.locator('[name="address"]')).toBeVisible();
  await page.evaluate(() =>
    history.pushState({}, "", "/staff/admin/clinic?section=identity"),
  );
  await page.reload();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator('[name="nameEn"]').fill("Keep legacy draft");
  let prompts = 0;
  page.on("dialog", async (dialog) => {
    prompts++;
    await dialog.dismiss();
  });
  await page.evaluate(() => history.back());
  await page
    .getByRole("dialog", { name: "Unsaved Changes" })
    .getByRole("button", { name: "Stay on Page", exact: true })
    .click();
  expect(prompts).toBe(0);
  await expect(page).toHaveURL(/section=identity/);
  await expect(page.locator('[name="nameEn"]')).toHaveValue(
    "Keep legacy draft",
  );
});

test("back then forward during the unsaved dialog does not duplicate the current entry", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/staff/admin/clinic?section=contact");
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Clinic Identity", exact: true })
    .click();
  const before = await page.evaluate(() => ({
    index: history.state.praxisrxIndex,
    length: history.length,
  }));
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator('[name="nameEn"]').fill("Keep after forward");
  await page.evaluate(() => history.back());
  const dialog = page.getByRole("dialog", { name: "Unsaved Changes" });
  await expect(dialog).toBeVisible();
  await page.evaluate(() => history.forward());
  await expect
    .poll(() => page.evaluate(() => history.state.praxisrxIndex))
    .toBe(before.index);
  await dialog
    .getByRole("button", { name: "Stay on Page", exact: true })
    .click();
  expect(await page.evaluate(() => history.length)).toBe(before.length);
  await expect(page.locator('[name="nameEn"]')).toHaveValue(
    "Keep after forward",
  );
});

test("failed login retains a focused form error after the toast expires", async ({
  page,
}) => {
  await fixture(page, true);
  await page.route("**/api/v1/guardian/auth/login", (route) =>
    route.fulfill({
      status: 409,
      json: { error: { code: "conflict", message: "Synthetic save conflict" } },
    }),
  );
  await page.goto("/guardian");
  await page.locator('[name="username"]').fill("synthetic.guardian");
  await page.locator('[name="password"]').fill("Synthetic-Password-2026!");
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  const error = page.locator("form [role=alert]");
  await expect(error).toContainText("Synthetic save conflict");
  await expect(error).toBeFocused();
  await page.waitForTimeout(7500);
  await expect(error).toBeVisible();
  await expect(page.locator('[name="username"]')).toHaveValue(
    "synthetic.guardian",
  );
});

for (const lang of ["ar", "en"] as const)
  for (const file of ["linked", "restricted"] as const)
    test(`${lang} patient details show linked guardian contacts without a portal accounts section: ${file}`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width: file === "linked" ? 1440 : 390,
        height: 1000,
      });
      await fixture(page, false, file, lang);
      let bindingReads = 0;
      page.on("request", (request) => {
        if (request.url().includes("/staff/bindings?")) bindingReads++;
      });
      await page.goto("/staff/patient-file");
      await page
        .getByRole("combobox", {
          name:
            lang === "ar" ? "ابحث عن المريض أولًا" : "Find the Patient First",
          exact: true,
        })
        .fill("Synthetic");
      await page
        .getByRole("option")
        .filter({ hasText: "Synthetic child" })
        .click();
      await expect(
        page.getByRole("heading", {
          name: lang === "ar" ? "أولياء الأمور" : "Guardian Details",
          exact: true,
        }),
      ).toBeVisible();
      const guardians = page.locator(".file-guardians-section");
      for (const value of [
        "Synthetic linked guardian",
        "Mother",
        "01012345678",
        "Guardian address",
      ])
        await expect(guardians.getByText(value, { exact: true })).toBeVisible();
      await expect(guardians.locator(".file-contact-count")).toHaveText("1");
      await expect(
        page.getByText("Manual guardian", { exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByText(
          lang === "ar" ? "حسابات البوابة المرتبطة" : "Linked portal accounts",
          { exact: true },
        ),
      ).toHaveCount(0);
      expect(bindingReads).toBe(0);
    });
