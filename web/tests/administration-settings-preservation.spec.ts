import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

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
      nameEn: "Chief complaint",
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
  body: { version: number; value: Record<string, any> };
};

async function isolatedSettings(
  page: Page,
  location: string,
  lang: "ar" | "en" = "en",
  initialSchedule: Record<string, any> = schedule,
  initialClinic: Record<string, any> = clinic,
) {
  const writes: Write[] = [];
  const settings = structuredClone({
    clinic: initialClinic,
    schedule: initialSchedule,
    vitals,
    _versions: { clinic: 7, schedule: 11, vitals: 13 },
  }) as Record<string, any>;
  await page.addInitScript(
    (value) => localStorage.setItem("praxisrx-language", value),
    lang,
  );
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
          permissions: ["settings.manage"],
          mustChangePassword: false,
        },
        csrf: "synthetic-csrf",
      };
    else if (path.endsWith("/staff/settings")) data = settings;
    else if (request.method() === "PUT" && path.includes("/staff/settings/")) {
      const body = request.postDataJSON();
      const key = path.split("/").at(-1)!;
      writes.push({ path, body });
      settings[key] = body.value;
      settings._versions[key] += 1;
      data = { value: body.value, version: settings._versions[key] };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto(location);
  await expect(page.locator("main")).toBeVisible();
  return writes;
}

async function save(page: Page, writes: Write[], lang: "ar" | "en" = "en") {
  await page
    .getByRole("button", { name: lang === "ar" ? "حفظ" : "Save", exact: true })
    .click();
  await expect.poll(() => writes.length).toBe(1);
  return writes[0];
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} contact email edit retains opaque phone metadata and all hidden clinic fields`, async ({
    page,
  }) => {
    const writes = await isolatedSettings(
      page,
      "/staff/admin/clinic?section=contact",
      lang,
    );
    await expect(
      page.locator(".card").getByRole("heading", {
        name: lang === "ar" ? "التواصل والموقع" : "Contact & location",
        exact: true,
      }),
    ).toBeVisible();
    await page.locator('input[name="email"]').fill("after@example.test");
    const saved = await save(page, writes, lang);
    expect(saved.path).toBe("/api/v1/staff/settings/clinic");
    expect(saved.body.version).toBe(7);
    expect(saved.body.value).toEqual({
      ...clinic,
      email: "after@example.test",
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
    expect(saved.body.value).toEqual({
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
  expect(saved.body.value).toEqual({
    ...clinic,
    phones: [clinic.phones[0], { ...clinic.phones[1], number: "+20200000003" }],
  });
});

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
  expect(saved.body.value).toEqual({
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
    .getByRole("textbox", { name: "Service name in English", exact: true })
    .fill("Updated child follow-up");
  await expect(page.locator('input[name="nameEn"]')).toHaveCount(0);
  const saved = await save(page, writes);
  expect(saved.body.value).toEqual({
    ...clinic,
    services: [{ ...clinic.services[0], nameEn: "Updated child follow-up" }],
  });
});

test("working-hours edits retain typed visit prices and both capacity settings", async ({
  page,
}) => {
  const writes = await isolatedSettings(page, "/staff/admin/hours");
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
  const writes = await isolatedSettings(page, "/staff/admin/visit-types");
  await page
    .getByRole("spinbutton", { name: "Visit fee (EGP)", exact: true })
    .fill("275.55");
  const saved = await save(page, writes);
  expect(saved.body.version).toBe(11);
  expect(saved.body.value).toEqual({
    ...schedule,
    visitTypes: [{ ...schedule.visitTypes[0], priceMinor: 27555 }],
  });
});

test("required measurements remain editable in Settings after clinic creation", async ({
  page,
}) => {
  const writes = await isolatedSettings(page, "/staff/admin/vitals");
  const height = page.locator(".edit-row").last();
  await expect(
    height.getByRole("textbox", { name: "English name", exact: true }),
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
  await expect(
    page
      .locator(".edit-row")
      .last()
      .getByRole("checkbox", { name: "Required", exact: true }),
  ).not.toBeChecked();
});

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
  );
  const rows = page.locator(".edit-row").filter({
    has: page.getByRole("textbox", {
      name: "Visit type name in English",
      exact: true,
    }),
  });
  await expect(rows).toHaveCount(2);
  await rows.nth(1).getByRole("button", { name: "×", exact: true }).click();
  await expect(rows).toHaveCount(1);
  const saved = await save(page, writes);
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

test("cancelling contact edits returns to the clinic home without saving and restores the stored value on reopening", async ({
  page,
}) => {
  const writes = await isolatedSettings(
    page,
    "/staff/admin/clinic?section=contact",
  );
  await page.locator('input[name="email"]').fill("unsaved@example.test");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page).toHaveURL(/\/staff\/admin\/clinic$/);
  await expect(page.locator('input[name="email"]')).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", {
      name: "Contact & location",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/staff\/admin\/clinic\?section=contact$/);
  await expect(page.locator('input[name="email"]')).toHaveValue(clinic.email);
  expect(writes).toHaveLength(0);
});
