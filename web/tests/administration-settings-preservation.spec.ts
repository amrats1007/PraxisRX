import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

const clinic = {
  nameAr: "عيادة اختبار الحفظ",
  nameEn: "Preservation fixture clinic",
  physicianNameAr: "طبيب الاختبار",
  physicianNameEn: "Fixture physician",
  sloganAr: "رعاية الطفل",
  sloganEn: "Child care",
  specialtyAr: "طب الأطفال",
  specialtyEn: "Pediatrics",
  address: "عنوان اختبار\nالطابق الأول",
  addressEn: "Fixture address\nFirst floor",
  phone: "+201000000001",
  phones: [
    {
      number: "+201000000001",
      kind: "mobile",
      label: "Reception",
      labelAr: "استقبال العيادة",
      labelEn: "Clinic reception",
      retainedPhoneExtension: { source: "imported", verified: true },
    },
    {
      number: "+20200000002",
      kind: "landline",
      label: "Clinic",
      retainedPhoneExtension: { source: "legacy", verified: false },
    },
  ],
  email: "before@example.test",
  mapsUrl: "https://maps.example.test/fixture",
  logo: "/synthetic-clinic-logo.svg",
  services: [
    {
      nameAr: "متابعة الطفل",
      nameEn: "Child follow-up",
      enabled: true,
      retainedServiceExtension: { importedCode: "service-1" },
    },
  ],
  retainedClinicExtension: { active: true, data: ["keep", 42] },
};

const schedule = {
  days: [0, 2],
  opens: "09:00",
  closes: "15:00",
  weeklyHours: [
    { day: 0, opens: "09:00", closes: "15:00" },
    { day: 2, opens: "10:00", closes: "16:00" },
  ],
  visitTypes: [
    {
      id: "consultation",
      nameAr: "كشف",
      nameEn: "Consultation",
      enabled: true,
      durationMinutes: 20,
      doctorFollowup: true,
      urgentDurationMinutes: 20,
      priceMinor: 25000,
      urgentPriceMinor: 30000,
      retainedVisitExtension: { importedCode: "visit-1" },
    },
  ],
  dailyLimits: [
    {
      day: 0,
      normal: 10,
      urgent: 2,
      visitTypes: [{ visitType: "consultation", normal: 5, urgent: 1 }],
    },
  ],
  portalLimits: {
    daily: 5,
    total: 12,
    visitTypes: [{ visitType: "consultation", daily: 3 }],
  },
  retainedScheduleExtension: { enabled: false, cutoff: 0 },
};

const vitals = {
  fields: [
    {
      key: "chiefComplaint",
      nameAr: "الشكوى الرئيسية",
      nameEn: "Chief Complaint",
      required: true,
    },
    {
      key: "weight",
      nameAr: "الوزن",
      nameEn: "Weight",
      unit: "kg",
      required: true,
    },
    {
      key: "height",
      nameAr: "الطول",
      nameEn: "Height",
      unit: "cm",
      required: true,
    },
  ],
};

type Write = {
  path: string;
  body: { version: number; value: Record<string, any>; section?: string };
  stored?: Record<string, any>;
};

async function isolatedSettings(
  page: Page,
  location: string,
  lang: "ar" | "en" = "en",
  initialSchedule: Record<string, any> = schedule,
  initialClinic: Record<string, any> = clinic,
  openEditor = true,
  access: { permissions?: string[]; closed?: boolean } = {},
) {
  const writes: Write[] = [];
  const permissions = access.permissions || [
    "settings.create",
    "settings.manage",
    "settings.delete",
  ];
  const settings = structuredClone({
    clinic: initialClinic,
    schedule: initialSchedule,
    vitals,
    _versions: {
      clinic: Object.keys(initialClinic).length ? 7 : 0,
      schedule: 11,
      vitals: 13,
    },
  }) as Record<string, any>;
  await page.addInitScript(
    (value) => localStorage.setItem("praxisrx-language", value),
    lang,
  );
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: settings.clinic,
        policies: [],
        visitTypes: settings.schedule.visitTypes,
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "synthetic-configuration-admin",
          name: "Synthetic configuration administrator",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "synthetic-csrf",
      };
    else if (path.endsWith("/data-access"))
      data = {
        closed: !!access.closed,
        version: 0,
        canClose: false,
        canOpen: false,
      };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    else if (path.endsWith("/staff/settings")) data = settings;
    else if (request.method() === "PUT" && path.includes("/staff/settings/")) {
      const body = request.postDataJSON();
      const key = path.split("/").at(-1)!;
      settings[key] = body.section
        ? { ...settings[key], ...body.value }
        : structuredClone(body.value);
      if (key === "vitals")
        for (const [index, field] of settings[key].fields.entries()) {
          if (!field.key) field.key = "measurement_generated_" + index;
          for (const [linkedIndex, linked] of (
            field.linkedFields || []
          ).entries())
            if (!linked.key) linked.key = "linked_generated_" + linkedIndex;
        }
      writes.push({ path, body, stored: structuredClone(settings[key]) });
      settings._versions[key] += 1;
      data = { value: settings[key], version: settings._versions[key] };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto(location);
  await expect(page.locator("main")).toBeVisible();
  if (location === "/staff/admin/vitals")
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", {
        name:
          lang === "ar"
            ? "القياسات والعلامات الحيوية"
            : "Measurements & Vital Signs",
        exact: true,
      })
      .click();
  if (openEditor) await unlock(page, lang);
  return writes;
}

async function unlock(page: Page, lang: "ar" | "en" = "en") {
  const form = page.locator("main form").first();
  await expect(form).toBeVisible();
  const edit = form.getByRole("button", {
    name: lang === "ar" ? "تعديل" : "Edit",
    exact: true,
  });
  if (await edit.count()) {
    for (const control of await form.locator("input,select,textarea").all())
      await expect(control).toBeDisabled();
    await edit.click();
  }
}

async function save(page: Page, writes: Write[], lang: "ar" | "en" = "en") {
  const count = writes.length + 1;
  await page
    .getByRole("button", { name: lang === "ar" ? "حفظ" : "Save", exact: true })
    .click();
  await expect.poll(() => writes.length).toBe(count);
  return writes[count - 1];
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} clinic sections remain separate and save without requiring the other sections`, async ({
    page,
  }) => {
    for (const section of ["identity", "contact", "services"]) {
      const writes = await isolatedSettings(
        page,
        "/staff/admin/clinic?section=" + section,
        lang,
        schedule,
        {},
      );
      await expect(
        page.locator(".clinic-configuration-incomplete"),
      ).toHaveCount(0);
      if (section === "identity") {
        await expect(
          page.locator('[name="physicianNameAr"], [name="physicianNameEn"]'),
        ).toHaveCount(0);
        await expect(
          page.locator('[name="address"], input[type="tel"]'),
        ).toHaveCount(0);
        for (const name of ["nameAr", "nameEn", "specialtyAr", "specialtyEn"])
          await page
            .locator(`[name="${name}"]`)
            .fill(clinic[name as keyof typeof clinic] as string);
      } else if (section === "contact") {
        await expect(
          page.locator('[name="nameAr"], [name="specialtyAr"]'),
        ).toHaveCount(0);
        await page.locator('[name="address"]').fill(clinic.address);
        await page.locator('[name="addressEn"]').fill(clinic.addressEn);
        await page.locator('input[type="tel"]').fill("01000000000");
      } else {
        await expect(
          page.locator('[name="nameAr"], [name="address"]'),
        ).toHaveCount(0);
      }
      const saved = await save(page, writes, lang);
      expect(saved.body.version).toBe(0);
      expect(saved.body.section).toBe(section);
      if (section === "identity") {
        expect(saved.body.value).toMatchObject({
          nameAr: clinic.nameAr,
          specialtyEn: clinic.specialtyEn,
        });
        expect(saved.body.value).not.toHaveProperty("address");
        expect(saved.body.value).not.toHaveProperty("phones");
      } else if (section === "contact") {
        expect(saved.body.value).toMatchObject({
          address: clinic.address,
          phone: "+20 1000000000",
        });
        expect(saved.body.value).not.toHaveProperty("nameAr");
      } else expect(saved.body.value).toEqual({ services: [] });
      await page.reload();
      if (section === "identity")
        await expect(page.locator('[name="nameEn"]')).toHaveValue(
          clinic.nameEn,
        );
      else if (section === "contact")
        await expect(page.locator('[name="address"]')).toHaveValue(
          clinic.address,
        );
      else
        await expect(
          page.locator('[name="nameAr"], [name="address"]'),
        ).toHaveCount(0);
    }
  });

  test(`${lang} contact email edit retains opaque phone metadata and all hidden clinic fields`, async ({
    page,
  }) => {
    const writes = await isolatedSettings(
      page,
      "/staff/admin/clinic?section=contact",
      lang,
    );
    await expect(page.locator('input[name="email"]')).toBeVisible();
    await page.locator('input[name="email"]').fill("after@example.test");
    const saved = await save(page, writes, lang);
    expect(saved.path).toBe("/api/v1/staff/settings/clinic");
    expect(saved.body.version).toBe(7);
    expect(saved.stored).toEqual({
      ...clinic,
      email: "after@example.test",
      emails: ["after@example.test"],
    });
    await page.reload();
    await expect(page.locator('input[name="email"]')).toHaveValue(
      "after@example.test",
    );
  });

  test(`${lang} contact descriptions edit and reload independently while explicit clearing removes legacy text`, async ({
    page,
  }) => {
    const firstPhone = {
      number: "+201000000001",
      kind: "mobile",
      label: "Reception",
      retainedPhoneExtension: { source: "imported", verified: true },
    };
    const secondPhone = {
      ...clinic.phones[1],
      label: "مكتب العيادة",
    };
    const initialClinic = { ...clinic, phones: [firstPhone, secondPhone] };
    const writes = await isolatedSettings(
      page,
      "/staff/admin/clinic?section=contact",
      lang,
      schedule,
      initialClinic,
    );
    const descriptions = {
      ar: lang === "ar" ? "الوصف بالعربية" : "Description in Arabic",
      en: lang === "ar" ? "الوصف بالإنجليزية" : "Description in English",
    };
    const first = page.locator(".clinic-phone-row").first();
    const second = page.locator(".clinic-phone-row").nth(1);
    const arabic = (row: typeof first) =>
      row.getByLabel(descriptions.ar, { exact: true });
    const english = (row: typeof first) =>
      row.getByLabel(descriptions.en, { exact: true });
    await expect(arabic(first)).toHaveValue("");
    await expect(english(first)).toHaveValue("Reception");
    await expect(arabic(second)).toHaveValue("مكتب العيادة");
    await expect(english(second)).toHaveValue("");
    await expect(arabic(first)).toHaveAttribute("dir", "rtl");
    await expect(english(first)).toHaveAttribute("dir", "ltr");
    await arabic(first).fill(" حجز المواعيد ");
    await english(second).fill(" Clinic office ");
    const saved = await save(page, writes, lang);
    expect(saved.stored).toEqual({
      ...initialClinic,
      phones: [
        {
          number: firstPhone.number,
          kind: "mobile",
          labelAr: "حجز المواعيد",
          labelEn: "Reception",
          retainedPhoneExtension: firstPhone.retainedPhoneExtension,
        },
        {
          number: secondPhone.number,
          kind: "landline",
          labelAr: "مكتب العيادة",
          labelEn: "Clinic office",
          retainedPhoneExtension: secondPhone.retainedPhoneExtension,
        },
      ],
    });
    await page.reload();
    await expect(arabic(first)).toHaveValue("حجز المواعيد");
    await expect(english(first)).toHaveValue("Reception");
    await expect(arabic(second)).toHaveValue("مكتب العيادة");
    await expect(english(second)).toHaveValue("Clinic office");
    await unlock(page, lang);
    await arabic(first).fill("");
    await english(second).fill("");
    const saveButton = page.getByRole("button", {
      name: lang === "ar" ? "حفظ" : "Save",
      exact: true,
    });
    await saveButton.click();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[1].body.value.phones).toEqual([
      {
        number: firstPhone.number,
        kind: "mobile",
        labelEn: "Reception",
        retainedPhoneExtension: firstPhone.retainedPhoneExtension,
      },
      {
        number: secondPhone.number,
        kind: "landline",
        labelAr: "مكتب العيادة",
        retainedPhoneExtension: secondPhone.retainedPhoneExtension,
      },
    ]);
    await page.reload();
    await expect(arabic(first)).toHaveValue("");
    await expect(english(first)).toHaveValue("Reception");
    await expect(arabic(second)).toHaveValue("مكتب العيادة");
    await expect(english(second)).toHaveValue("");
    await unlock(page, lang);
    await english(first).fill("");
    await arabic(second).fill("");
    await saveButton.click();
    await expect.poll(() => writes.length).toBe(3);
    expect(writes[2].body.value.phones).toEqual([
      {
        number: firstPhone.number,
        kind: "mobile",
        retainedPhoneExtension: firstPhone.retainedPhoneExtension,
      },
      {
        number: secondPhone.number,
        kind: "landline",
        retainedPhoneExtension: secondPhone.retainedPhoneExtension,
      },
    ]);
    await page.reload();
    for (const row of [first, second]) {
      await expect(arabic(row)).toHaveValue("");
      await expect(english(row)).toHaveValue("");
    }
  });
}

test("editing one phone preserves metadata with the correct row and retains other clinic sections", async ({
  page,
}) => {
  const writes = await isolatedSettings(
    page,
    "/staff/admin/clinic?section=contact",
  );
  await page.locator('input[type="tel"]').nth(1).fill(" +20200000003 ");
  const saved = await save(page, writes);
  expect(saved.stored).toEqual({
    ...clinic,
    phones: [clinic.phones[0], { ...clinic.phones[1], number: "+20 200000003" }],
  });
});

test("clinic phone edits retain persisted row IDs and new phones omit generated UI IDs", async ({
  page,
}) => {
  const initialClinic = {
    ...clinic,
    phones: clinic.phones.map((phone, index) => ({
      ...phone,
      id: `phone-${index + 1}`,
    })),
  };
  const writes = await isolatedSettings(
    page,
    "/staff/admin/clinic?section=contact",
    "en",
    schedule,
    initialClinic,
  );
  await page.locator('input[type="tel"]').first().fill("+201000000009");
  await page
    .getByRole("button", { name: "Add Contact Method", exact: true })
    .click();
  await page.locator('input[type="tel"]').nth(2).fill("+201000000003");
  const saved = await save(page, writes);
  expect(saved.body.value.phones[0]).toMatchObject({
    id: "phone-1",
    number: "+20 1000000009",
  });
  expect(saved.body.value.phones[1].id).toBe("phone-2");
  expect(saved.body.value.phones[2]).not.toHaveProperty("id");
});

test("clinic service edits retain persisted row IDs and new services omit generated UI IDs", async ({
  page,
}) => {
  const initialClinic = {
    ...clinic,
    services: [{ ...clinic.services[0], id: "service-1" }],
  };
  const writes = await isolatedSettings(
    page,
    "/staff/admin/clinic?section=services",
    "en",
    schedule,
    initialClinic,
  );
  await page
    .getByRole("textbox", { name: "Service Name in English", exact: true })
    .first()
    .fill("Updated existing service");
  await page.getByRole("button", { name: "Add Service", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Service Name in Arabic", exact: true })
    .nth(1)
    .fill("خدمة جديدة");
  await page
    .getByRole("textbox", { name: "Service Name in English", exact: true })
    .nth(1)
    .fill("New service");
  const saved = await save(page, writes);
  expect(saved.body.value.services[0]).toMatchObject({
    id: "service-1",
    nameEn: "Updated existing service",
  });
  expect(saved.body.value.services[1]).not.toHaveProperty("id");
});

test("clinic services empty state supports focused additions and draft visibility without premature writes", async ({
  page,
}) => {
  const writes = await isolatedSettings(
    page,
    "/staff/admin/clinic?section=services",
    "en",
    schedule,
    { ...clinic, services: [] },
  );
  await expect(
    page.getByRole("heading", { name: "No Services Yet" }),
  ).toBeVisible();
  const add = page.getByRole("button", { name: "Add Service", exact: true });
  await add.click();
  const rows = page.locator(".clinic-service-editor");
  await expect(rows).toHaveCount(1);
  const arabic = rows
    .first()
    .getByRole("textbox", { name: "Service Name in Arabic", exact: true });
  await expect(arabic).toBeFocused();
  await arabic.fill("متابعة الطفل");
  await rows
    .first()
    .getByRole("textbox", { name: "Service Name in English", exact: true })
    .fill("Child follow-up");
  await rows
    .first()
    .getByRole("checkbox", { name: "Show on the Clinic Page", exact: true })
    .uncheck();
  await expect(
    rows
      .first()
      .getByRole("checkbox", { name: "Show on the Clinic Page", exact: true }),
  ).not.toBeChecked();
  await expect(page.locator(".clinic-services-summary")).toHaveCount(0);
  await add.click();
  await rows
    .nth(1)
    .getByRole("textbox", { name: "Service Name in Arabic", exact: true })
    .fill("خدمة مؤقتة");
  await rows
    .nth(1)
    .getByRole("textbox", { name: "Service Name in English", exact: true })
    .fill("Temporary service");
  await rows
    .nth(1)
    .getByRole("button", { name: "Remove Service 2", exact: true })
    .click();
  await expect(rows).toHaveCount(1);
  await expect(arabic).toHaveValue("متابعة الطفل");
  expect(writes).toEqual([]);
  const saved = await save(page, writes);
  expect(saved.body.section).toBe("services");
  expect(saved.body.version).toBe(7);
  expect(saved.body.value).toEqual({
    services: [
      { nameAr: "متابعة الطفل", nameEn: "Child follow-up", enabled: false },
    ],
  });
  expect(saved.stored).toEqual({
    ...clinic,
    services: saved.body.value.services,
  });
});

for (const scenario of [
  { lang: "ar" as const, width: 1440, theme: "light" },
  { lang: "en" as const, width: 1440, theme: "dark" },
  { lang: "ar" as const, width: 390, theme: "dark" },
  { lang: "en" as const, width: 320, theme: "light" },
]) {
  test(`clinic services retain long bilingual names, locks and metadata: ${scenario.lang} ${scenario.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: scenario.width, height: 950 });
    await page.addInitScript(
      (theme) => localStorage.setItem("praxisrx-theme", theme),
      scenario.theme,
    );
    const first = {
      ...clinic.services[0],
      id: "service-1",
      nameAr: "متابعة نمو الطفل وتطوره والرعاية الوقائية والتغذية",
      nameEn:
        "Child growth, development, preventive care and nutrition follow-up",
    };
    const second = {
      id: "service-2",
      nameAr: "خدمة مخفية",
      nameEn: "Hidden service",
      enabled: false,
      retainedServiceExtension: { value: "second" },
    };
    const writes = await isolatedSettings(
      page,
      "/staff/admin/clinic?section=services",
      scenario.lang,
      schedule,
      { ...clinic, services: [first, second] },
      false,
    );
    const rows = page.locator(".clinic-service-editor");
    await expect(rows).toHaveCount(2);
    await expect(
      page.getByRole("button", {
        name: scenario.lang === "ar" ? "إضافة خدمة" : "Add Service",
        exact: true,
      }),
    ).toBeDisabled();
    await expect(rows.first().locator('input[dir="rtl"]')).toHaveValue(
      first.nameAr,
    );
    await expect(rows.first().locator('input[dir="ltr"]')).toHaveValue(
      first.nameEn,
    );
    await page.screenshot({
      path: test
        .info()
        .outputPath(`services-${scenario.lang}-${scenario.width}-view.png`),
      fullPage: true,
    });
    await unlock(page, scenario.lang);
    await rows.first().getByRole("checkbox").uncheck();
    await rows
      .nth(1)
      .getByRole("button", {
        name: scenario.lang === "ar" ? "حذف الخدمة 2" : "Remove Service 2",
        exact: true,
      })
      .click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first().locator('input[dir="ltr"]')).toHaveValue(
      first.nameEn,
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(scenario.width);
    await page.screenshot({
      path: test
        .info()
        .outputPath(`services-${scenario.lang}-${scenario.width}-edit.png`),
      fullPage: true,
    });
    const saved = await save(page, writes, scenario.lang);
    expect(saved.body.value).toEqual({
      services: [{ ...first, enabled: false }],
    });
    expect(saved.stored).toEqual({
      ...clinic,
      services: [{ ...first, enabled: false }],
    });
  });
}

for (const kind of ["create", "manage", "read", "closed"] as const) {
  test(`clinic services preserve ${kind} permission boundaries`, async ({
    page,
  }) => {
    const permissions =
      kind === "closed"
        ? [
            "settings.read",
            "settings.create",
            "settings.manage",
            "settings.delete",
          ]
        : ["settings.read", ...(kind === "read" ? [] : [`settings.${kind}`])];
    const writes = await isolatedSettings(
      page,
      "/staff/admin/clinic?section=services",
      "en",
      schedule,
      { ...clinic, services: [{ ...clinic.services[0], id: "service-1" }] },
      false,
      { permissions, closed: kind === "closed" },
    );
    const rows = page.locator(".clinic-service-editor");
    await expect(rows).toHaveCount(1);
    const add = page.getByRole("button", { name: "Add Service", exact: true });
    if (kind === "closed") {
      await expect(add).toBeDisabled();
      await expect(rows.getByRole("textbox").first()).toBeDisabled();
      await expect(
        page.getByRole("button", { name: "Edit", exact: true }),
      ).toHaveCount(0);
    } else if (kind === "read") {
      await expect(
        page.getByRole("button", { name: "Edit", exact: true }),
      ).toBeDisabled();
      await expect(add).toBeDisabled();
      await expect(rows.first().getByRole("textbox").first()).toBeDisabled();
      await expect(
        rows.first().getByRole("button", {
          name: "Remove Service 1",
          exact: true,
        }),
      ).toBeDisabled();
    } else {
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      await expect(
        rows
          .first()
          .getByRole("button", { name: "Remove Service 1", exact: true }),
      ).toBeDisabled();
      if (kind === "create") {
        await expect(rows.first().getByRole("textbox").first()).toBeDisabled();
        await add.click();
        await expect(rows).toHaveCount(2);
        await expect(rows.nth(1).getByRole("textbox").first()).toBeEditable();
        await expect(
          rows
            .nth(1)
            .getByRole("button", { name: "Remove Service 2", exact: true }),
        ).toBeEnabled();
      } else {
        await expect(add).toBeDisabled();
        await expect(rows.first().getByRole("textbox").first()).toBeEditable();
      }
    }
    expect(writes).toEqual([]);
  });
}

test("identity-only edits retain logo, contact metadata, services and clinic extensions", async ({
  page,
}) => {
  const writes = await isolatedSettings(
    page,
    "/staff/admin/clinic?section=identity",
  );
  await page.locator('input[name="nameEn"]').fill("Renamed fixture clinic");
  await expect(page.locator('input[name="email"]')).toHaveCount(0);
  const saved = await save(page, writes);
  expect(saved.body.version).toBe(7);
  expect(saved.stored).toEqual({
    ...clinic,
    nameEn: "Renamed fixture clinic",
  });
});

test("services-only edits retain identity, contact, logo and service metadata", async ({
  page,
}) => {
  const writes = await isolatedSettings(
    page,
    "/staff/admin/clinic?section=services",
  );
  await page
    .getByRole("textbox", { name: "Service Name in English", exact: true })
    .fill("Updated child follow-up");
  await expect(page.locator('input[name="nameEn"]')).toHaveCount(0);
  const saved = await save(page, writes);
  expect(saved.stored).toEqual({
    ...clinic,
    services: [{ ...clinic.services[0], nameEn: "Updated child follow-up" }],
  });
});

test("working-hours edits retain typed visit prices and both capacity settings", async ({
  page,
}) => {
  const writes = await isolatedSettings(
    page,
    "/staff/admin/hours?section=booking-hours",
  );
  await page.getByLabel("Sunday opening time", { exact: true }).fill("08:30");
  const saved = await save(page, writes);
  expect(saved.path).toBe("/api/v1/staff/settings/schedule");
  expect(saved.body.version).toBe(11);
  expect(saved.body.value).toEqual({
    ...schedule,
    opens: "08:30",
    weeklyHours: [
      { ...schedule.weeklyHours[0], opens: "08:30" },
      schedule.weeklyHours[1],
    ],
  });
});

test("visit-price edits retain typed legacy fields, hours, limits and visit metadata", async ({
  page,
}) => {
  const writes = await isolatedSettings(
    page,
    "/staff/admin/visit-types",
    "en",
    schedule,
    clinic,
    false,
  );
  await page.locator(".visit-type-select").first().click();
  await unlock(page);
  await page
    .getByRole("spinbutton", { name: "Visit Fee (EGP)", exact: true })
    .fill("275.55");
  const saved = await save(page, writes);
  expect(saved.body.version).toBe(11);
  expect(saved.body.value).toEqual({
    ...schedule,
    visitTypes: [{ ...schedule.visitTypes[0], priceMinor: 27555 }],
  });
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} visit types save doctor follow-up links independently of activation and prices`, async ({
    page,
  }) => {
    const initial = {
      ...schedule,
      visitTypes: [
        { ...schedule.visitTypes[0], doctorFollowup: false },
        { ...schedule.visitTypes[0], id: "review", nameEn: "Review" },
        {
          ...schedule.visitTypes[0],
          id: "retired",
          nameEn: "Retired",
          enabled: false,
        },
      ],
    };
    const writes = await isolatedSettings(
      page,
      "/staff/admin/visit-types",
      lang,
      initial,
      clinic,
      false,
    );
    const links = page.getByRole("checkbox", {
      name:
        lang === "ar"
          ? "متاح لمتابعة الطبيب"
          : "Available for Doctor Follow-Up",
      exact: true,
    });
    await page.locator(".visit-type-select").first().click();
    await expect(links).toHaveCount(1);
    await expect(links).toBeDisabled();
    await expect(links).not.toBeChecked();
    await unlock(page, lang);
    await links.check();
    await save(page, writes, lang);
    await page.locator(".visit-type-select").nth(1).click();
    await expect(links).toBeChecked();
    await unlock(page, lang);
    await links.uncheck();
    const saved = await save(page, writes, lang);
    expect(saved.body.value).toEqual({
      ...initial,
      visitTypes: initial.visitTypes.map((type, i) => ({
        ...type,
        doctorFollowup: i !== 1,
      })),
    });
    await page.reload();
    await page.locator(".visit-type-select").first().click();
    await expect(links).toBeChecked();
    await page.locator(".visit-type-select").nth(1).click();
    await expect(links).not.toBeChecked();
    await page.locator(".visit-type-select").nth(2).click();
    await expect(links).toBeChecked();
    await expect(
      page
        .getByRole("checkbox", {
          name: lang === "ar" ? "غير فعّال" : "Disabled",
          exact: true,
        })
        .first(),
    ).not.toBeChecked();
    await page.locator(".visit-type-details").screenshot({
      path: test.info().outputPath(`followup-visit-type-${lang}.png`),
    });
  });

test("required measurements remain editable in Settings after clinic creation", async ({
  page,
}) => {
  const writes = await isolatedSettings(page, "/staff/admin/vitals");
  await page
    .locator(".vitals-settings-option")
    .filter({ hasText: "Height" })
    .click();
  const height = page.locator(".vitals-settings-details");
  await expect(
    height.getByRole("textbox", { name: "English Name", exact: true }),
  ).toHaveValue("Height");
  await height
    .getByRole("checkbox", { name: "Required", exact: true })
    .uncheck();
  const saved = await save(page, writes);
  expect(saved.path).toBe("/api/v1/staff/settings/vitals");
  expect(saved.body.version).toBe(13);
  expect(saved.body.value).toEqual({
    fields: [
      vitals.fields[0],
      vitals.fields[1],
      { ...vitals.fields[2], required: false },
    ],
  });
  await page.reload();
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Measurements & Vital Signs", exact: true })
    .click();
  await page
    .locator(".vitals-settings-option")
    .filter({ hasText: "Height" })
    .click();
  await expect(
    page
      .locator(".vitals-settings-details")
      .getByRole("checkbox", { name: "Required", exact: true }),
  ).not.toBeChecked();
});

test("new measurement keys are generated by the server and remain read-only", async ({
  page,
}) => {
  const writes = await isolatedSettings(page, "/staff/admin/vitals");
  await page
    .getByRole("button", { name: "Add Measurement", exact: true })
    .click();
  const details = page.locator(".vitals-settings-details");
  const key = details.getByLabel("Measurement Key", { exact: true });
  await expect(key).toHaveJSProperty("readOnly", true);
  await expect(key).toHaveValue("");
  await expect(key).toHaveAttribute(
    "placeholder",
    "Generated automatically when saved",
  );
  await details.getByLabel("Arabic Name", { exact: true }).fill("سرعة النمو");
  await details
    .getByLabel("English Name", { exact: true })
    .fill("Height velocity");
  await details.getByLabel("Unit", { exact: true }).selectOption("cm/year");
  const saved = await save(page, writes);
  expect(saved.body.value.fields).toEqual([
    ...vitals.fields,
    {
      key: "",
      nameAr: "سرعة النمو",
      nameEn: "Height velocity",
      unit: "cm/year",
      type: "number",
      required: false,
    },
  ]);
  expect(saved.stored?.fields.at(-1).key).toBe("measurement_generated_3");
  await page.reload();
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Measurements & Vital Signs", exact: true })
    .click();
  await page
    .locator(".vitals-settings-option")
    .filter({ hasText: "Height velocity" })
    .click();
  await expect(key).toHaveValue("measurement_generated_3");
  await expect(key).toHaveJSProperty("readOnly", true);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} height settings retain the linked posture default without changing other measurements`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const writes = await isolatedSettings(page, "/staff/admin/vitals", lang);
    await page
      .locator(".vitals-settings-option")
      .filter({ hasText: ar ? "الطول" : "Height" })
      .click();
    const details = page.locator(".vitals-settings-details");
    const posture = details.getByLabel(
      ar ? "وضع قياس الطول الافتراضي" : "Default Height Posture",
      { exact: true },
    );
    await expect(posture).toHaveValue("standing");
    await posture.selectOption("recumbent");
    await expect(
      details.getByLabel(ar ? "رمز القياس" : "Measurement Key", {
        exact: true,
      }),
    ).toHaveJSProperty("readOnly", true);
    await expect(
      details.getByLabel(ar ? "الوحدة" : "Unit", { exact: true }),
    ).toHaveValue("cm");
    const saved = await save(page, writes, lang);
    expect(saved.body.value.fields).toEqual([
      vitals.fields[0],
      vitals.fields[1],
      { ...vitals.fields[2], defaultPosture: "recumbent" },
    ]);
    await page.reload();
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", {
        name: ar ? "القياسات والعلامات الحيوية" : "Measurements & Vital Signs",
        exact: true,
      })
      .click();
    await page
      .locator(".vitals-settings-option")
      .filter({ hasText: ar ? "الطول" : "Height" })
      .click();
    await expect(posture).toHaveValue("recumbent");
  });
}

test("deleting a visit type removes only its daily and portal references while retaining all other limits and metadata", async ({
  page,
}) => {
  const retainedDailyLimit = {
    ...schedule.dailyLimits[0].visitTypes[0],
    retainedLimitExtension: { importedCode: "daily-consultation" },
  };
  const retainedPortalLimit = {
    ...schedule.portalLimits.visitTypes[0],
    retainedLimitExtension: { importedCode: "portal-consultation" },
  };
  const initialSchedule = {
    ...schedule,
    visitTypes: [
      schedule.visitTypes[0],
      {
        ...schedule.visitTypes[0],
        id: "vaccination",
        nameAr: "تطعيم",
        nameEn: "Vaccination",
        retainedVisitExtension: { importedCode: "visit-2" },
      },
    ],
    dailyLimits: [
      {
        ...schedule.dailyLimits[0],
        visitTypes: [
          retainedDailyLimit,
          { visitType: "vaccination", normal: 2, urgent: 0 },
        ],
        retainedDayExtension: { mode: "independent daily cap" },
      },
      {
        day: 2,
        normal: 8,
        urgent: 0,
        visitTypes: [{ visitType: "vaccination", normal: 1 }],
        retainedDayExtension: { mode: "retain cap after type deletion" },
      },
      { day: 6, normal: 0, urgent: 0, retainedDayExtension: { closed: true } },
    ],
    portalLimits: {
      ...schedule.portalLimits,
      visitTypes: [retainedPortalLimit, { visitType: "vaccination", daily: 1 }],
      retainedPortalExtension: { mode: "independent portal cap" },
    },
  };
  const writes = await isolatedSettings(
    page,
    "/staff/admin/visit-types",
    "en",
    initialSchedule,
    clinic,
    false,
  );
  const rows = page.locator(".visit-type-select");
  await expect(rows).toHaveCount(2);
  await rows.nth(1).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(rows).toHaveCount(1);
  await expect.poll(() => writes.length).toBe(1);
  const saved = writes[0];
  expect(saved.path).toBe("/api/v1/staff/settings/schedule");
  expect(saved.body.version).toBe(11);
  expect(saved.body.value).toEqual({
    ...initialSchedule,
    visitTypes: [schedule.visitTypes[0]],
    dailyLimits: [
      { ...initialSchedule.dailyLimits[0], visitTypes: [retainedDailyLimit] },
      { ...initialSchedule.dailyLimits[1], visitTypes: [] },
      initialSchedule.dailyLimits[2],
    ],
    portalLimits: {
      ...initialSchedule.portalLimits,
      visitTypes: [retainedPortalLimit],
    },
  });
});

test("cancelling contact edits restores the saved value in place without saving", async ({
  page,
}) => {
  const writes = await isolatedSettings(
    page,
    "/staff/admin/clinic?section=contact",
  );
  await page.locator('input[name="email"]').fill("unsaved@example.test");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page).toHaveURL(/\/staff\/admin\/clinic\?section=contact$/);
  await expect(page.locator('input[name="email"]')).toHaveValue(clinic.email);
  await expect(page.locator('input[name="email"]')).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toBeVisible();
  expect(writes).toHaveLength(0);
});

test("a rejected clinic save is reported only by the toast", async ({
  page,
}) => {
  const message = "راجع إعدادات العيادة المطلوبة قبل متابعة هذا الإجراء";
  await isolatedSettings(page, "/staff/admin/clinic?section=contact", "ar");
  await page.route("**/api/v1/staff/settings/clinic", (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({
          status: 400,
          json: { error: { code: "invalid_configuration", message } },
        })
      : route.fallback(),
  );
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(page.locator(".toast")).toContainText(message);
  await expect(page.locator("main .callout.error")).toBeHidden();
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} clinic tab edit permission is independent and saved fields relock`, async ({
    page,
  }) => {
    const writes = await isolatedSettings(
      page,
      "/staff/admin/clinic?section=identity",
      lang,
      schedule,
      clinic,
      false,
    );
    const name = page.locator('[name="nameEn"]');
    await expect(name).toHaveValue(clinic.nameEn);
    await expect(name).toBeDisabled();
    await page
      .locator("main form")
      .evaluate((form) =>
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        ),
      );
    expect(writes).toHaveLength(0);
    await unlock(page, lang);
    await name.fill("Unsaved identity change");
    page.once("dialog", (dialog) => dialog.accept());
    const contact = lang === "ar" ? "العنوان والتواصل" : "Address & Contacts";
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", { name: contact, exact: true })
      .click();
    const email = page.locator('[name="email"]');
    await expect(email).toHaveValue(clinic.email);
    await expect(email).toBeDisabled();
    expect(writes).toHaveLength(0);
    await unlock(page, lang);
    await email.fill("independent@example.test");
    const saved = await save(page, writes, lang);
    expect(saved.body.section).toBe("contact");
    expect(saved.body.value).not.toHaveProperty("nameEn");
    expect(saved.stored?.nameEn).toBe(clinic.nameEn);
    await expect(email).toBeDisabled();
    await expect(email).toHaveValue("independent@example.test");
    await page.setViewportSize({ width: 390, height: 844 });
    const edit = page.getByRole("button", {
      name: lang === "ar" ? "تعديل" : "Edit",
      exact: true,
    });
    await expect(edit).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`clinic-${lang}-locked-mobile.png`),
      fullPage: true,
    });
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} multiple clinic emails edit, reload and clear independently of clinic identity`, async ({
    page,
  }) => {
    const writes = await isolatedSettings(
      page,
      "/staff/admin/clinic?section=contact",
      lang,
      schedule,
      clinic,
      false,
    );
    const emails = page.locator('.clinic-email-editor input[type="email"]');
    const add = page.getByRole("button", {
      name: lang === "ar" ? "إضافة بريد إلكتروني" : "Add Email Address",
      exact: true,
    });
    await expect(emails).toHaveCount(1);
    await expect(emails).toHaveValue(clinic.email);
    await expect(emails).toBeDisabled();
    await expect(add).toBeDisabled();
    await unlock(page, lang);
    await add.click();
    await emails.nth(1).fill("second@example.test");
    const saved = await save(page, writes, lang);
    expect(saved.body.section).toBe("contact");
    expect(saved.body.value.emails).toEqual([
      clinic.email,
      "second@example.test",
    ]);
    expect(saved.body.value.email).toBe(clinic.email);
    expect(saved.stored?.nameEn).toBe(clinic.nameEn);
    await expect(emails.nth(1)).toBeDisabled();
    await page.reload();
    await expect(emails).toHaveCount(2);
    await expect(emails.nth(1)).toHaveValue("second@example.test");
    await unlock(page, lang);
    await page
      .getByRole("button", {
        name:
          lang === "ar" ? "حذف البريد الإلكتروني 2" : "Remove Email Address 2",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name:
          lang === "ar" ? "حذف البريد الإلكتروني 1" : "Remove Email Address 1",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[1].body.value.emails).toEqual([]);
    expect(writes[1].body.value.email).toBe("");
    expect(writes[1].stored?.nameEn).toBe(clinic.nameEn);
    await page.reload();
    await expect(emails).toHaveValue("");
    await expect(emails).toBeDisabled();
  });
}
