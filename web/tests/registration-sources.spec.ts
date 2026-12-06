import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import {
  serveRegistrationBuild,
  registrationDesignFixture,
} from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { defaultRegistrationSources } from "../src/registration/registration-sources-model";

test.use({ serviceWorkers: "block" });
async function settingsFixture(
  page: Page,
  lang = "ar",
  closed = false,
  application = "registration-sources",
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    lang,
  );
  let value = defaultRegistrationSources(),
    policy: Record<string, any> = { blockBookingWithOpenVisit: true },
    policyVersion = 1,
    version = 1,
    reject = false;
  let socket: WebSocketRoute | undefined;
  const writes: any[] = [];
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    let data: any = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "sources-admin",
          portal: "staff",
          workspaceRole: "admin",
          name: "Synthetic admin",
          permissions: ["*"],
          mustChangePassword: false,
        },
        csrf: "test",
      };
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Test clinic" },
        policies: [],
      };
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]).map((state) =>
        state.id === application ? { ...state, closed } : state,
      );
    else if (path.endsWith("/registration-sources")) data = { value, version };
    else if (path.endsWith("/staff/settings"))
      data = {
        registrationSources: value,
        registrationPolicy: policy,
        _versions: {
          registrationSources: version,
          registrationPolicy: policyVersion,
        },
      };
    else if (path.endsWith("/settings/registrationPolicy")) {
      const body = request.postDataJSON();
      writes.push(body);
      expect(body.version).toBe(policyVersion);
      policy = body.value;
      policyVersion++;
      data = { value: policy, version: policyVersion };
    } else if (path.endsWith("/settings/registrationSources")) {
      const body = request.postDataJSON();
      writes.push(body);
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
      expect(body.version).toBe(version);
      value = body.value;
      version++;
      data = { value, version };
    }
    return route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/" + application);
  await expect(
    application === "registration-policy"
      ? page.locator('[name="allowBookingWithUpcoming"]')
      : page.locator(".registration-sources-list"),
  ).toBeVisible({ timeout: 15000 });
  return {
    writes,
    value: () => value,
    policy: () => policy,
    conflict: () => {
      reject = true;
    },
    remoteChange: () => {
      value = structuredClone(value);
      value.sources[0].nameAr = "تعديل بعيد";
      version++;
      socket?.send(
        JSON.stringify({
          action: "settings.update",
          resource: "registrationSources",
        }),
      );
    },
  };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} default sources explain themselves and are divided from the source list`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await settingsFixture(page, lang);
    const defaults = page.locator(".registration-sources-defaults");
    await expect(defaults.locator(".admin-section-heading h3")).toHaveText(
      ar ? "المصادر الافتراضية" : "Default Sources",
    );
    const description = defaults.locator(".admin-section-heading p");
    await expect(description).toHaveText(
      ar
        ? "المصدر الذي يُختار تلقائيًا عند تسجيل زيارة جديدة أو إنشاء حجز جديد، ويمكن تغييره في كل زيارة."
        : "The source preselected for each new visit registration or booking; it can still be changed per visit.",
    );
    const viewport = page.viewportSize()!;
    const firstField = defaults.locator(".field").first();
    for (const width of [390, viewport.width]) {
      await page.setViewportSize({ width, height: viewport.height });
      const descriptionBox = (await description.boundingBox())!;
      const firstFieldBox = (await firstField.boundingBox())!;
      const gap = firstFieldBox.y - descriptionBox.y - descriptionBox.height;
      expect(gap).toBeCloseTo(16, 0);
    }
    const list = page.locator(".registration-sources-list");
    await expect(list).toHaveCSS("border-top-style", "solid");
    await expect(list).toHaveCSS("border-top-width", "1px");
    // The divider sits between the two sections, below the default fields.
    const defaultsBox = (await defaults.boundingBox())!;
    const listBox = (await list.boundingBox())!;
    expect(listBox.y).toBeGreaterThanOrEqual(
      defaultsBox.y + defaultsBox.height - 1,
    );
    await page
      .locator(".registration-sources-defaults, .registration-sources-list")
      .first()
      .evaluate((element) =>
        element.parentElement!.scrollIntoView({ block: "start" }),
      );
    await page.screenshot({ path: test.info().outputPath("sources.png") });
  });

for (const lang of ["ar", "en"]) {
  test(`${lang} source settings add rename reorder disable defaults and persist after reload`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await settingsFixture(page, lang);
    await expect(page.locator('[name="allowBookingWithUpcoming"]')).toHaveCount(
      0,
    );
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: ar ? "إضافة مصدر" : "Add Source",
        exact: true,
      })
      .click();
    const rows = page.locator(".registration-source-row"),
      added = rows.last();
    await added
      .getByLabel(ar ? "الاسم بالعربية" : "Arabic Name", { exact: true })
      .fill("تحويل طبيب");
    await added
      .getByLabel(ar ? "الاسم بالإنجليزية" : "English Name", { exact: true })
      .fill("Doctor referral");
    await added
      .getByRole("button", { name: ar ? "نقل لأعلى" : "Move Up", exact: true })
      .click();
    await rows
      .nth(1)
      .getByLabel(ar ? "الاسم بالعربية" : "Arabic Name", { exact: true })
      .fill("اتصال هاتفي");
    await rows.nth(2).getByRole("checkbox").uncheck();
    await page
      .getByLabel(
        ar ? "مصدر التسجيل الافتراضي" : "Default Registration Source",
        { exact: true },
      )
      .selectOption({ label: ar ? "تحويل طبيب" : "Doctor referral" });
    await page
      .getByLabel(ar ? "مصدر الحجز الافتراضي" : "Default Booking Source", {
        exact: true,
      })
      .selectOption("phone");
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.value().sources[4].nameAr).toBe("تحويل طبيب");
    expect(f.value().sources[2].enabled).toBe(false);
    expect(f.value().defaultBooking).toBe("phone");
    await page.reload();
    await expect(
      page
        .locator(".registration-source-row")
        .nth(1)
        .getByLabel(ar ? "الاسم بالعربية" : "Arabic Name", { exact: true }),
    ).toHaveValue("اتصال هاتفي");
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    await page.screenshot({
      path: test.info().outputPath(`sources-${lang}.png`),
      fullPage: true,
    });
  });
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} standalone booking policy settings persist independently of source choices`, async ({
    page,
  }) => {
    const f = await settingsFixture(page, lang, false, "registration-policy"),
      ar = lang === "ar";
    await expect(page.locator(".administration-application")).toHaveAttribute(
      "data-application-id",
      "registration-policy",
    );
    const attendanceNotice = page.getByText(
      ar
        ? "يمكن تسجيل حضور الحجوزات القائمة حتى عند إيقاف إنشاء حجوزات جديدة."
        : "Attendance can still be recorded for existing bookings when new bookings are turned off.",
      { exact: true },
    );
    await expect(attendanceNotice).toHaveCSS(
      "background-color",
      "rgb(227, 244, 232)",
    );
    const shortcuts = page.getByRole("navigation", {
      name: ar ? "أقسام القواعد" : "Rule Sections",
    });
    const bookingWindow = ar
      ? "مواعيد الحجز والتعارضات"
      : "Booking Window and Conflicts";
    const visitManagement = ar
      ? "إدارة الحجوزات والزيارات"
      : "Booking and Visit Management";
    const form = page.getByRole("form", {
      name: ar ? "قواعد تسجيل وحجز الزيارات" : "Registration & Booking Rules",
    });
    const edit = form.getByRole("button", {
      name: ar ? "تعديل" : "Edit",
      exact: true,
    });
    await expect(shortcuts.getByRole("button")).toHaveCount(4);
    await expect(form.getByRole("checkbox")).toHaveCount(21);
    await expect(edit).toBeInViewport();
    await expect(
      page.getByText(ar ? "الإعدادات محفوظة" : "Settings Saved", {
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", {
        name: ar
          ? "إعدادات مرتبطة بالتسجيل والحجز"
          : "Related Registration and Booking Settings",
        exact: true,
      }),
    ).toHaveCount(0);
    await edit.click();
    await shortcuts.getByRole("button", { name: bookingWindow }).press("Enter");
    await expect(
      page.getByRole("heading", { name: bookingWindow }),
    ).toBeFocused();
    await page.locator('[name="allowBookingWithUpcoming"]').check();
    await expect(
      page.getByText(ar ? "تغييرات غير محفوظة" : "Unsaved Changes", {
        exact: true,
      }),
    ).toHaveCount(0);
    await shortcuts.getByRole("button", { name: visitManagement }).click();
    await page.locator('[name="disableCancellation"]').check();
    await expect(
      page.locator('[name="allowBookingWithUpcoming"]'),
    ).toBeChecked();
    await page.locator('[name="maxAdvanceDays"]').fill("60");
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.policy()).toMatchObject({
      allowBookingWithUpcoming: true,
      disableCancellation: true,
      maxAdvanceDays: 60,
    });
    expect(f.value().sources).toEqual(defaultRegistrationSources().sources);
    await page.reload();
    await expect(page.locator('[name="allowBookingWithUpcoming"]')).toBeChecked(
      { timeout: 15000 },
    );
    await expect(page.locator('[name="maxAdvanceDays"]')).toHaveValue("60");
    await edit.click();
    await page.locator('[name="disableCancellation"]').uncheck();
    await page
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(page.locator('[name="disableCancellation"]')).toBeChecked();
    expect(f.writes).toHaveLength(1);
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (width === 390)
        await page.screenshot({
          path: test
            .info()
            .outputPath(`registration-policy-${lang}-mobile.png`),
          fullPage: true,
        });
    }
    await page.screenshot({
      path: test.info().outputPath(`registration-policy-${lang}.png`),
      fullPage: true,
    });
  });

test("source settings retain edits on a conflict and block stale overwrite", async ({
  page,
}) => {
  const f = await settingsFixture(page, "en");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const name = page
    .locator(".registration-source-row")
    .first()
    .getByLabel("Arabic Name", { exact: true });
  await name.fill("تعديل محلي");
  f.conflict();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Settings changed",
  );
  await expect(name).toHaveValue("تعديل محلي");
  f.remoteChange();
  await expect(
    page.getByRole("button", { name: "Load Latest Version", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(name).toHaveValue("تعديل محلي");
});

test("registration uses configured choices defaults and disabled-source history", async ({
  page,
}) => {
  const f = await registrationDesignFixture(page, { lang: "ar" });
  const value = defaultRegistrationSources();
  value.sources[1].enabled = false;
  value.sources.push({
    id: "referral",
    nameAr: "تحويل طبيب",
    nameEn: "Doctor referral",
    enabled: true,
  });
  value.defaultRegistration = "referral";
  value.defaultBooking = "guardian";
  await page.route("**/api/v1/staff/registration-sources", (route) =>
    route.fulfill({ json: { data: { value, version: 3 } } }),
  );
  f.pushEvent("registration.sources.changed");
  const search = page
    .locator(".reception-patient-search")
    .getByRole("combobox");
  await search.fill("Nour");
  await page.getByRole("option").filter({ hasText: f.patient.name }).click();
  const dialog = page.getByRole("dialog"),
    source = dialog.getByLabel("مصدر التسجيل / الحجز", { exact: true });
  await expect(source).toHaveValue("referral");
  await expect(source.locator('option[value="phone"]')).toHaveCount(0);
  await expect(source.locator('option[value="referral"]')).toHaveText(
    "تحويل طبيب",
  );
  await dialog.getByRole("button", { name: "حجز زيارة", exact: true }).click();
  await expect(source).toHaveValue("guardian");
  await source.selectOption("referral");
  const bookingDate = dialog.getByLabel("التاريخ", { exact: true });
  await bookingDate.fill((await bookingDate.getAttribute("min"))!);
  let body: any;
  await page.route("**/api/v1/staff/appointments", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    body = route.request().postDataJSON();
    return route.fulfill({
      json: {
        data: {
          ...body,
          id: "configured-source-appointment",
          version: 1,
          status: "scheduled",
        },
      },
    });
  });
  await dialog.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect.poll(() => body?.source).toBe("referral");
});

test("create-only arrival freezes the dispatched source across uncertain retry and catalog changes", async ({
  page,
}) => {
  const f = await registrationDesignFixture(page, {
    lang: "en",
    permissions: ["patients.read", "visits.create"],
  });
  const value = defaultRegistrationSources();
  value.defaultRegistration = "phone";
  await page.route("**/api/v1/staff/registration-sources", (route) =>
    route.fulfill({ json: { data: { value, version: 3 } } }),
  );
  f.pushEvent("registration.sources.changed");
  const search = page
    .locator(".reception-patient-search")
    .getByRole("combobox");
  await search.fill("Nour");
  await page.getByRole("option").filter({ hasText: f.patient.name }).click();
  const dialog = page.getByRole("dialog"),
    source = dialog.getByLabel("Registration / Booking Source", {
      exact: true,
    });
  await expect(source).toHaveValue("phone");
  await dialog
    .getByLabel("Organizational Notes", { exact: true })
    .fill("Keep this initial note");
  const requests: any[] = [];
  let secondary = 0;
  page.on("request", (request) => {
    if (/\/visits\/[^/]+\/registration$/.test(request.url())) secondary++;
  });
  await page.route("**/api/v1/staff/visits", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = route.request().postDataJSON();
    requests.push({ body, key: route.request().headers()["idempotency-key"] });
    if (requests.length === 1)
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: "unavailable",
            message: "Synthetic uncertain arrival",
          },
        },
      });
    return route.fulfill({
      json: {
        data: {
          ...body,
          id: "atomic-source-visit",
          version: 1,
          status: "waiting",
          registration: {
            source: body.source,
            notes: body.notes,
            operatingDay: "2026-10-21",
          },
        },
      },
    });
  });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Retry Same Request", exact: true }),
  ).toBeVisible();
  value.defaultRegistration = "staff";
  value.sources.find((source) => source.id === "phone")!.enabled = false;
  f.pushEvent("registration.sources.changed");
  await expect(source).toHaveValue("phone");
  await expect(source.locator('option[value="phone"]')).toHaveCount(1);
  await dialog
    .getByRole("button", { name: "Retry Same Request", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[0].body.source).toBe("phone");
  expect(secondary).toBe(0);
});

test("booking rules refuse a maximum below the minimum before saving", async ({
  page,
}) => {
  const f = await settingsFixture(page, "en", false, "registration-policy");
  const form = page.getByRole("form", { name: "Registration & Booking Rules" });
  await form.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator('[name="minAdvanceDays"]').fill("10");
  await page.locator('[name="maxAdvanceDays"]').fill("5");
  const message =
    "Maximum days must not be less than minimum days, or set it to 0 for no limit.";
  const fieldError = page.locator("#maxAdvanceDays-range-error");
  await expect(fieldError).toHaveText(message);
  await expect(page.locator('[name="maxAdvanceDays"]')).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(f.writes).toHaveLength(0);
  // 0 means no maximum, so it is accepted beside any minimum.
  await page.locator('[name="maxAdvanceDays"]').fill("0");
  await expect(fieldError).toHaveCount(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.policy()).toMatchObject({ minAdvanceDays: 10, maxAdvanceDays: 0 });
});
