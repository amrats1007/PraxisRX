import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(page: Page, lang = "ar") {
  await serveRegistrationBuild(page);
  await page.clock.setFixedTime(new Date("2026-10-17T07:30:00Z"));
  await page.addInitScript(
    (value) => localStorage.setItem("praxisrx-language", value),
    lang,
  );
  const permissions = [
    "settings.read",
    "settings.create",
    "settings.manage",
    "settings.delete",
    "patients.read",
    "clinical.read",
    "clinical.write",
    "clinical.create",
    "visits.finish",
    "clinical.delete",
  ];
  let role = "admin",
    failCombined = false;
  const settings: any = {
    clinicalMasterData: {
      diagnoses: [
        {
          id: "unchanged",
          nameAr: "تشخيص",
          nameEn: "Diagnosis",
          enabled: true,
        },
      ],
      vaccinationAdministrationFields: [
        {
          id: "vaccineName",
          nameAr: "اسم التطعيم",
          nameEn: "Vaccine name",
          type: "text",
          required: true,
          enabled: true,
        },
        {
          id: "administeredDate",
          nameAr: "تاريخ التطعيم",
          nameEn: "Vaccination date",
          type: "date",
          required: true,
          enabled: true,
        },
      ],
      vaccinationRecommendationFields: [
        {
          id: "vaccineName",
          nameAr: "اسم التطعيم",
          nameEn: "Vaccine name",
          type: "text",
          required: true,
          enabled: true,
        },
        {
          id: "targetDate",
          nameAr: "تاريخ التطعيم القادم",
          nameEn: "Next vaccination date",
          type: "date",
          required: true,
          enabled: true,
        },
      ],
    },
    _versions: { clinicalMasterData: 2 },
  };
  const writes: any[] = [],
    records: any[] = [];
  const patient = {
    id: "p1",
    name: "مريض تجريبي",
    dob: "2026-08-31",
    gender: "female",
    patientNumber: "101",
    version: 1,
  };
  const visit = {
    id: "v1",
    patientId: "p1",
    patientName: patient.name,
    patientDob: patient.dob,
    status: "in_room",
    version: 1,
    createdAt: "2026-10-17T07:00:00Z",
    arrivedAt: "2026-10-17T07:00:00Z",
    roomEnteredAt: "2026-10-17T07:10:00Z",
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.replace("/api/v1", "");
    let data: any = [];
    if (request.method() !== "GET") {
      const body = request.postDataJSON();
      writes.push({ path, body });
      if (path === "/staff/settings/clinicalMasterData") {
        settings.clinicalMasterData = body.value;
        settings._versions.clinicalMasterData++;
        data = {
          value: body.value,
          version: settings._versions.clinicalMasterData,
        };
      } else if (path === "/staff/vaccination-encounters") {
        if (failCombined)
          return route.fulfill({
            status: 409,
            json: {
              error: {
                code: "conflict",
                message: "Vaccination changed; review saved details",
              },
            },
          });
        const group = body.history.id
          ? JSON.parse(records.find((r) => r.id === body.history.id).body)
              .vaccinationEncounterId
          : "group-" + records.length;
        const save = (part: any, kind: string) => {
          if (!part) return null;
          const old = records.find((r) => r.id === part.id);
          if (old?.status === "saved") old.status = "superseded";
          if (
            kind === "vaccination_recommendation" &&
            !Object.keys(part.body.answers).length
          ) {
            if (old) old.status = "superseded";
            return null;
          }
          const fields = settings.clinicalMasterData[
            kind !== "vaccination_recommendation"
              ? "vaccinationAdministrationFields"
              : "vaccinationRecommendationFields"
          ]
            .filter((f: any) => f.enabled)
            .map((f: any) =>
              kind === "vaccination_recommendation"
                ? { ...f, required: false }
                : f,
            );
          const saved = {
            id: "vaccine-" + records.length,
            patientId: body.patientId,
            visitId: body.visitId,
            kind,
            status: "saved",
            version: 1,
            sourceId: old?.id,
            createdAt: "2026-10-17T07:31:00Z",
            body: JSON.stringify({
              fields,
              answers: part.body.answers,
              ...part.body.answers,
              vaccinationEncounterId: group,
              scheduleDoseId: part.body.scheduleDoseId,
              scheduleDose:
                settings.clinicalMasterData.vaccinationSchedule?.rows.find(
                  (r: any) => r.id === part.body.scheduleDoseId,
                ),
            }),
          };
          records.unshift(saved);
          return saved;
        };
        data = {
          history: save(
            body.history,
            body.mode === "administration"
              ? "vaccination_administration"
              : "vaccination_history",
          ),
          next: save(body.next, "vaccination_recommendation"),
        };
      } else if (
        [
          "/staff/vaccination-history",
          "/staff/vaccination-recommendations",
        ].includes(path)
      ) {
        const kind = path.endsWith("history")
          ? "vaccination_history"
          : "vaccination_recommendation";
        const fields = settings.clinicalMasterData[
          kind !== "vaccination_recommendation"
            ? "vaccinationAdministrationFields"
            : "vaccinationRecommendationFields"
        ].filter((f: any) => f.enabled);
        data = {
          id: "vaccine-" + records.length,
          patientId: body.patientId,
          visitId: body.visitId,
          kind,
          status: "saved",
          version: 1,
          createdAt: "2026-10-17T07:31:00Z",
          body: JSON.stringify({
            fields,
            answers: body.answers,
            ...body.answers,
            scheduleDoseId: body.scheduleDoseId,
            scheduleDose:
              settings.clinicalMasterData.vaccinationSchedule?.rows.find(
                (r: any) => r.id === body.scheduleDoseId,
              ),
          }),
        };
        records.unshift(data);
      } else data = { id: "saved", version: 1 };
    } else if (path === "/setup") data = { required: false, development: true };
    else if (path === "/staff/auth/me")
      data = {
        actor: {
          id: "user",
          name: "Test user",
          portal: "staff",
          workspaceRole: role,
          permissions,
          mustChangePassword: false,
        },
        csrf: "test",
      };
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path === "/staff/application-access")
      data = openApplicationStates(permissions);
    else if (path === "/public/clinic")
      data = {
        clinic: { nameAr: "عيادة تجريبية", nameEn: "Test clinic" },
        policies: [],
      };
    else if (path === "/staff/settings") data = settings;
    else if (path === "/staff/clinical-master-data")
      data = {
        value: settings.clinicalMasterData,
        version: settings._versions.clinicalMasterData,
      };
    else if (path === "/staff/patients/p1") data = patient;
    else if (path === "/staff/patients") data = [patient];
    else if (path === "/staff/visits") data = [visit];
    else if (path === "/staff/visits/v1") data = visit;
    else if (path === "/staff/records")
      data = records.filter(
        (r) =>
          (!url.searchParams.get("kind") ||
            url.searchParams.get("kind")!.split(",").includes(r.kind)) &&
          (!url.searchParams.get("visitId") ||
            r.visitId === url.searchParams.get("visitId")),
      );
    else if (path === "/staff/clinical-profiles") data = null;
    else if (path === "/staff/reception/intake-settings") data = { fields: [] };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/vaccinations");
  return {
    settings,
    writes,
    records,
    failCombined(value: boolean) {
      failCombined = value;
    },
    async openClinical() {
      role = "doctor";
      await page.goto("/staff/clinical");
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await page
        .getByRole("button", {
          name: lang === "ar" ? "تطعيم" : "Vaccination",
          exact: true,
        })
        .click();
    },
  };
}

for (const lang of ["ar", "en"] as const)
  for (const nextData of ["empty", "partial", "complete"] as const)
    test(`${lang} one vaccination form saves the given dose and optional ${nextData} next dose in one step`, async ({
      page,
    }) => {
      const ar = lang === "ar",
        f = await fixture(page, lang);
      await f.openClinical();
      const panel = page.locator("#clinical-tab-panel");
      await expect(panel.locator(".tabs")).toHaveCount(0);
      const given = panel.getByRole("region", {
        name: ar ? "التطعيم المعطى" : "Given vaccination",
        exact: true,
      });
      const next = panel.getByRole("region", {
        name: ar ? "التطعيم القادم" : "Next vaccination",
        exact: true,
      });
      await given
        .getByLabel(ar ? "اسم التطعيم" : "Vaccine name", { exact: true })
        .fill("Given dose");
      await expect(
        given.getByLabel(ar ? "تاريخ التطعيم" : "Vaccination date", {
          exact: true,
        }),
      ).toHaveValue("2026-10-17");
      expect(
        await next
          .locator("input[required],select[required],textarea[required]")
          .count(),
      ).toBe(0);
      if (nextData !== "empty")
        await next
          .getByLabel(ar ? "اسم التطعيم" : "Vaccine name", { exact: true })
          .fill("Next planned dose");
      if (nextData === "complete")
        await next
          .getByLabel(ar ? "تاريخ التطعيم القادم" : "Next vaccination date", {
            exact: true,
          })
          .fill("2026-11-01");
      await expect(
        panel.getByRole("button", { name: ar ? "حفظ" : "Save", exact: true }),
      ).toHaveCount(1);
      await panel
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
      await expect(
        panel.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
      ).toBeVisible();
      expect(
        f.writes.filter((w) => w.path === "/staff/vaccination-encounters"),
      ).toHaveLength(1);
      expect(
        f.writes.some((w) =>
          [
            "/staff/vaccination-history",
            "/staff/vaccination-recommendations",
          ].includes(w.path),
        ),
      ).toBe(false);
      expect(
        f.records.filter((r) => r.kind === "vaccination_recommendation"),
      ).toHaveLength(nextData === "empty" ? 0 : 1);
      await expect(
        given.getByLabel(ar ? "اسم التطعيم" : "Vaccine name", { exact: true }),
      ).toHaveValue("Given dose");
      await page.reload();
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await page
        .getByRole("button", {
          name: ar ? "تطعيم" : "Vaccination",
          exact: true,
        })
        .click();
      await expect(
        given.getByLabel(ar ? "اسم التطعيم" : "Vaccine name", { exact: true }),
      ).toHaveValue("Given dose");
      if (nextData !== "empty")
        await expect(
          next.getByLabel(ar ? "اسم التطعيم" : "Vaccine name", { exact: true }),
        ).toHaveValue("Next planned dose");
    });

test("failed combined vaccination saves retain both sections and do not show a partial success", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.openClinical();
  const panel = page.locator("#clinical-tab-panel");
  const given = panel.getByRole("region", {
      name: "التطعيم المعطى",
      exact: true,
    }),
    next = panel.getByRole("region", { name: "التطعيم القادم", exact: true });
  await given.getByLabel("اسم التطعيم", { exact: true }).fill("Retained given");
  await expect(given.getByLabel("تاريخ التطعيم", { exact: true })).toHaveValue(
    "2026-10-17",
  );
  await next.getByLabel("اسم التطعيم", { exact: true }).fill("Retained next");
  f.failCombined(true);
  await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Vaccination changed");
  await expect(given.getByLabel("اسم التطعيم", { exact: true })).toHaveValue(
    "Retained given",
  );
  await expect(next.getByLabel("اسم التطعيم", { exact: true })).toHaveValue(
    "Retained next",
  );
  expect(f.records).toHaveLength(0);
  f.failCombined(false);
  await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeVisible();
  expect(f.records).toHaveLength(2);
});

test("vaccination settings control fields and the doctor's schedule in both vaccination sections", async ({
  page,
}) => {
  const f = await fixture(page);
  await page
    .getByRole("button", { name: "بنود تسجيل التطعيم", exact: true })
    .click();
  const builder = page.locator(".examination-settings"),
    editor = builder.locator(".examination-definition");
  await builder.getByRole("button", { name: "تعديل", exact: true }).click();
  await builder.getByRole("button", { name: "إضافة بند", exact: true }).click();
  await editor.getByLabel("اسم البند بالعربية").fill("طريقة الإعطاء");
  await editor.getByLabel("اسم البند بالإنجليزية").fill("Administration route");
  await editor.getByLabel("نوع الإدخال").selectOption("radio");
  await editor.getByRole("checkbox", { name: "مطلوب", exact: true }).check();
  await editor
    .getByRole("button", { name: "إضافة اختيار", exact: true })
    .click();
  await editor.getByLabel("الاختيار بالعربية 1").fill("بالفم");
  await editor.getByLabel("الاختيار بالإنجليزية 1").fill("Oral");
  await builder.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    builder.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeVisible();
  expect(f.settings.clinicalMasterData.diagnoses[0].id).toBe("unchanged");
  await page
    .getByRole("button", { name: "جدول التطعيمات", exact: true })
    .click();
  const schedule = page.locator(".vaccination-schedule-settings");
  await schedule
    .getByRole("button", { name: "إضافة جرعة", exact: true })
    .click();
  await schedule.getByLabel("اسم الجدول بالعربية").fill("جدول الطبيب");
  await schedule.getByLabel("اسم الجدول بالإنجليزية").fill("Doctor schedule");
  await schedule.getByLabel("اسم التطعيم بالعربية").fill("تطعيم تجريبي");
  await schedule
    .getByLabel("اسم التطعيم بالإنجليزية")
    .fill("Synthetic vaccine");
  await schedule.getByLabel("الجرعة / المرحلة بالعربية").fill("الجرعة الأولى");
  await schedule.getByLabel("الجرعة / المرحلة بالإنجليزية").fill("First dose");
  await schedule.getByLabel("العمر المستهدف").fill("2");
  await schedule.getByLabel("وحدة العمر").selectOption("months");
  await schedule.getByLabel("مقدار الجرعة").fill("0.5");
  await schedule.getByLabel("وحدة الجرعة").fill("ml");
  await schedule.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    schedule.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeVisible();
  await page.reload();
  await page
    .getByRole("button", { name: "جدول التطعيمات", exact: true })
    .click();
  await expect(schedule.getByLabel("اسم التطعيم بالعربية")).toHaveValue(
    "تطعيم تجريبي",
  );
  const row = f.settings.clinicalMasterData.vaccinationSchedule.rows[0];
  await f.openClinical();
  const panel = page.locator("#clinical-tab-panel");
  const given = panel.getByRole("region", {
    name: "التطعيم المعطى",
    exact: true,
  });
  const upcoming = panel.getByRole("region", {
    name: "التطعيم القادم",
    exact: true,
  });
  await given
    .getByRole("combobox", { name: "اختر من جدول التطعيمات", exact: true })
    .selectOption(row.id);
  await expect(
    given.getByRole("textbox", { name: "اسم التطعيم", exact: true }),
  ).toHaveValue("تطعيم تجريبي");
  await expect(given.getByLabel("تاريخ التطعيم", { exact: true })).toHaveValue(
    "2026-10-17",
  );
  await given.getByRole("radio", { name: "بالفم", exact: true }).check();
  await upcoming
    .getByRole("combobox", { name: "اختر من جدول التطعيمات", exact: true })
    .selectOption(row.id);
  await expect(
    upcoming.getByLabel("تاريخ التطعيم القادم", { exact: true }),
  ).toHaveValue("2026-10-31");
  await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeVisible();
  expect(
    f.records.filter((r) => r.kind !== "vaccination_recommendation"),
  ).toHaveLength(1);
  expect(
    f.records.filter((r) => r.kind === "vaccination_recommendation"),
  ).toHaveLength(1);
  f.settings.clinicalMasterData.vaccinationSchedule.rows[0].nameAr =
    "اسم محدث في الجدول";
  await page.reload();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "تطعيم", exact: true }).click();
  await expect(
    given
      .getByRole("combobox", { name: "اختر من جدول التطعيمات", exact: true })
      .locator("option:checked"),
  ).toContainText("تطعيم تجريبي");
  await expect(
    upcoming
      .getByRole("combobox", { name: "اختر من جدول التطعيمات", exact: true })
      .locator("option:checked"),
  ).toContainText("تطعيم تجريبي");
  await panel
    .getByRole("button", { name: "تسجيل تطعيم آخر", exact: true })
    .click();
  await expect(
    given.getByRole("textbox", { name: "اسم التطعيم", exact: true }),
  ).toHaveValue("");
  await expect(
    upcoming.getByRole("textbox", { name: "اسم التطعيم", exact: true }),
  ).toHaveValue("");
  await panel.screenshot({
    path: test.info().outputPath("vaccination-configured.png"),
  });
});

test("switching schedule doses clears prior dose amounts, units and notes", async ({
  page,
}) => {
  const f = await fixture(page);
  f.settings.clinicalMasterData.vaccinationAdministrationFields.push(
    ...[
      {
        id: "doseAmount",
        nameAr: "مقدار الجرعة",
        nameEn: "Dose amount",
        type: "number",
        enabled: true,
      },
      {
        id: "doseUnit",
        nameAr: "وحدة الجرعة",
        nameEn: "Dose unit",
        type: "text",
        enabled: true,
      },
      {
        id: "notes",
        nameAr: "ملاحظات",
        nameEn: "Notes",
        type: "textarea",
        enabled: true,
      },
    ],
  );
  f.settings.clinicalMasterData.vaccinationSchedule = {
    rows: [
      {
        id: "a",
        nameAr: "التطعيم الأول",
        nameEn: "First vaccine",
        doseAr: "أولى",
        doseEn: "First",
        age: 2,
        ageUnit: "months",
        doseAmount: 0.5,
        doseUnit: "ml",
        notes: "تعليمات الجرعة الأولى",
        enabled: true,
      },
      {
        id: "b",
        nameAr: "التطعيم الثاني",
        nameEn: "Second vaccine",
        doseAr: "ثانية",
        doseEn: "Second",
        age: 4,
        ageUnit: "months",
        enabled: true,
      },
    ],
  };
  await f.openClinical();
  const panel = page
    .locator("#clinical-tab-panel")
    .getByRole("region", { name: "التطعيم المعطى", exact: true });
  const schedule = panel.getByRole("combobox", {
    name: "اختر من جدول التطعيمات",
    exact: true,
  });
  await schedule.selectOption("a");
  await expect(panel.getByLabel("مقدار الجرعة", { exact: true })).toHaveValue(
    "0.5",
  );
  await schedule.selectOption("b");
  await expect(panel.getByLabel("اسم التطعيم", { exact: true })).toHaveValue(
    "التطعيم الثاني",
  );
  for (const label of ["مقدار الجرعة", "وحدة الجرعة", "ملاحظات"])
    await expect(panel.getByLabel(label, { exact: true })).toHaveValue("");
});

test("schedule selection maps vaccine names into configurable multiple choices", async ({
  page,
}) => {
  const f = await fixture(page);
  f.settings.clinicalMasterData.vaccinationAdministrationFields[0] = {
    id: "vaccineName",
    nameAr: "اسم التطعيم",
    nameEn: "Vaccine name",
    type: "multiselect",
    enabled: true,
    required: true,
    options: [
      { id: "selected", nameAr: "تطعيم تجريبي", nameEn: "Synthetic vaccine" },
    ],
  };
  f.settings.clinicalMasterData.vaccinationSchedule = {
    rows: [
      {
        id: "a",
        nameAr: "تطعيم تجريبي",
        nameEn: "Synthetic vaccine",
        doseAr: "أولى",
        doseEn: "First",
        age: 2,
        ageUnit: "months",
        enabled: true,
      },
    ],
  };
  await f.openClinical();
  const panel = page.locator("#clinical-tab-panel");
  const given = panel.getByRole("region", {
    name: "التطعيم المعطى",
    exact: true,
  });
  await given
    .getByRole("combobox", { name: "اختر من جدول التطعيمات", exact: true })
    .selectOption("a");
  await expect(
    panel.getByRole("checkbox", { name: "تطعيم تجريبي", exact: true }),
  ).toBeChecked();
  await expect(panel.getByLabel("تاريخ التطعيم", { exact: true })).toHaveValue(
    "2026-10-17",
  );
  await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeVisible();
  expect(
    f.writes.find((w) => w.path === "/staff/vaccination-encounters").body
      .history.body.answers.vaccineName,
  ).toEqual(["selected"]);
});

test("combined vaccination saves and edits both records immediately, and clears an optional next dose", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.openClinical();
  const panel = page.locator("#clinical-tab-panel"),
    given = panel.getByRole("region", { name: "التطعيم المعطى", exact: true }),
    next = panel.getByRole("region", { name: "التطعيم القادم", exact: true });
  await given.getByLabel("اسم التطعيم", { exact: true }).fill("Original given");
  await expect(given.getByLabel("تاريخ التطعيم", { exact: true })).toHaveValue(
    "2026-10-17",
  );
  await next.getByLabel("اسم التطعيم", { exact: true }).fill("Original next");
  await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  await panel.getByRole("button", { name: "تعديل", exact: true }).click();
  await given.getByLabel("اسم التطعيم", { exact: true }).fill("Revised given");
  await next.getByLabel("اسم التطعيم", { exact: true }).fill("Revised next");
  await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeVisible();
  const revision = f.writes
    .filter((w) => w.path === "/staff/vaccination-encounters")
    .at(-1).body;
  expect(revision.history.id).toBeTruthy();
  expect(revision.next.id).toBeTruthy();
  expect(revision.history.body.answers.vaccineName).toBe("Revised given");
  expect(revision.next.body.answers.vaccineName).toBe("Revised next");
  await expect(
    panel.getByRole("button", { name: "توقيع السجل", exact: true }),
  ).toHaveCount(0);
  expect(f.records.filter((record) => record.status === "saved")).toHaveLength(
    2,
  );
  expect(
    f.writes.some((write) => /\/(sign|review|amend)$/.test(write.path)),
  ).toBe(false);
  await panel.getByRole("button", { name: "تعديل", exact: true }).click();
  await next
    .getByLabel("اسم التطعيم", { exact: true })
    .fill("Revised saved next");
  await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  await panel.getByRole("button", { name: "تعديل", exact: true }).click();
  await next.getByLabel("اسم التطعيم", { exact: true }).fill("");
  await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeVisible();
  await expect(next.getByLabel("اسم التطعيم", { exact: true })).toHaveValue("");
  expect(
    f.records.filter(
      (r) => r.kind === "vaccination_recommendation" && r.status === "saved",
    ),
  ).toHaveLength(0);
  expect(
    f.records.filter(
      (record) =>
        record.kind === "vaccination_administration" &&
        record.status === "saved",
    ),
  ).toHaveLength(1);
  expect(
    f.writes.some((write) => /\/(sign|review|amend)$/.test(write.path)),
  ).toBe(false);
});

test("combined vaccination drafts cannot overwrite a concurrent next-dose revision", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.openClinical();
  const panel = page.locator("#clinical-tab-panel"),
    given = panel.getByRole("region", { name: "التطعيم المعطى", exact: true }),
    next = panel.getByRole("region", { name: "التطعيم القادم", exact: true });
  await given.getByLabel("اسم التطعيم", { exact: true }).fill("Saved given");
  await expect(given.getByLabel("تاريخ التطعيم", { exact: true })).toHaveValue(
    "2026-10-17",
  );
  await next.getByLabel("اسم التطعيم", { exact: true }).fill("Saved next");
  await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  await panel.getByRole("button", { name: "تعديل", exact: true }).click();
  await given
    .getByLabel("اسم التطعيم", { exact: true })
    .fill("Local unsaved given");
  const old = f.records.find((r) => r.kind === "vaccination_recommendation");
  old.status = "superseded";
  const updated = {
    ...old,
    id: "remote-next",
    sourceId: old.id,
    status: "saved",
    body: JSON.stringify({
      ...JSON.parse(old.body),
      vaccineName: "Corrected remotely",
      answers: { vaccineName: "Corrected remotely" },
    }),
  };
  f.records.unshift(updated);
  await page.getByRole("button", { name: "التشخيص", exact: true }).click();
  await page.getByRole("button", { name: "تطعيم", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText(
    "تغيرت بيانات التطعيم المحفوظة",
  );
  await expect(given.getByLabel("اسم التطعيم", { exact: true })).toHaveValue(
    "Local unsaved given",
  );
  await expect(
    panel.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeDisabled();
  await expect(
    panel.getByRole("button", { name: "توقيع السجل", exact: true }),
  ).toHaveCount(0);
  expect(
    f.writes.filter((w) => w.path === "/staff/vaccination-encounters"),
  ).toHaveLength(1);
  await panel
    .getByRole("button", { name: "تحميل أحدث بيانات التطعيم", exact: true })
    .click();
  await expect(next.getByLabel("اسم التطعيم", { exact: true })).toHaveValue(
    "Corrected remotely",
  );
  await expect(
    panel.getByRole("button", { name: "توقيع السجل", exact: true }),
  ).toHaveCount(0);
  await panel.getByRole("button", { name: "تعديل", exact: true }).click();
  await given.getByLabel("اسم التطعيم", { exact: true }).fill("Reviewed given");
  await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeVisible();
  const write = f.writes
    .filter((w) => w.path === "/staff/vaccination-encounters")
    .at(-1).body;
  expect(write.next.id).toBe("remote-next");
  expect(write.next.body.answers.vaccineName).toBe("Corrected remotely");
});

test("legacy paired vaccinations retain read-only history and their upcoming dose", async ({
  page,
}) => {
  const f = await fixture(page);
  for (const [kind, vaccineName] of [
    ["vaccination_history", "Legacy given"],
    ["vaccination_recommendation", "Legacy paired next"],
  ]) {
    f.records.push({
      id: kind,
      kind,
      patientId: "p1",
      visitId: "v1",
      status: "saved",
      version: 1,
      body: JSON.stringify({
        vaccinationEncounterId: "legacy-pair",
        fields:
          f.settings.clinicalMasterData[
            kind === "vaccination_history"
              ? "vaccinationAdministrationFields"
              : "vaccinationRecommendationFields"
          ],
        answers: { vaccineName },
        vaccineName,
      }),
    });
  }
  await f.openClinical();
  const panel = page.locator("#clinical-tab-panel");
  await expect(
    panel
      .getByRole("region", { name: "التطعيم المعطى", exact: true })
      .getByLabel("اسم التطعيم", { exact: true }),
  ).toHaveValue("");
  await panel
    .getByRole("button", { name: "Legacy given · عرض التفاصيل", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Legacy given");
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "تعديل", exact: true }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "إغلاق", exact: true }).click();
  await panel
    .getByRole("button", {
      name: "Legacy paired next · عرض التفاصيل",
      exact: true,
    })
    .click();
  await expect(dialog.getByLabel("اسم التطعيم", { exact: true })).toHaveValue(
    "Legacy paired next",
  );
  expect(f.writes).toHaveLength(0);
});

test("legacy next-dose schedule selection still uses the patient's birth date", async ({
  page,
}) => {
  const f = await fixture(page);
  f.settings.clinicalMasterData.vaccinationSchedule = {
    rows: [
      {
        id: "month-two",
        nameAr: "جرعة الشهرين",
        nameEn: "Two-month dose",
        age: 2,
        ageUnit: "months",
        enabled: true,
      },
    ],
  };
  f.records.unshift({
    id: "legacy-next",
    kind: "vaccination_recommendation",
    patientId: "p1",
    visitId: "v1",
    status: "saved",
    version: 1,
    body: JSON.stringify({
      fields: f.settings.clinicalMasterData.vaccinationRecommendationFields,
      answers: { vaccineName: "Legacy next", targetDate: "2026-10-30" },
      vaccineName: "Legacy next",
    }),
  });
  await f.openClinical();
  await page
    .getByRole("button", { name: "Legacy next · عرض التفاصيل", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "تعديل", exact: true }).click();
  await dialog
    .getByRole("combobox", { name: "اختر من جدول التطعيمات", exact: true })
    .selectOption("month-two");
  await expect(
    dialog.getByLabel("تاريخ التطعيم القادم", { exact: true }),
  ).toHaveValue("2026-10-31");
});

for (const width of [390, 1440])
  test(`combined vaccination form fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const f = await fixture(page);
    await f.openClinical();
    const panel = page.locator("#clinical-tab-panel");
    await expect(
      panel.getByRole("region", { name: "التطعيم المعطى", exact: true }),
    ).toBeVisible();
    await expect(
      panel.getByRole("region", { name: "التطعيم القادم", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await panel.screenshot({
      path: test.info().outputPath(`combined-vaccination-${width}.png`),
    });
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} vaccination application has a home and icon section navigation`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    const ar = lang === "ar";
    const navigation = page.locator(".administration-app-navigation");
    const cards = page.locator(
      ".administration-sections-grid .administration-tool",
    );
    await expect(navigation).toBeVisible();
    await expect(cards).toHaveCount(3);
    await expect(page.locator(".vaccination-settings")).toHaveCount(0);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(width);
      await page.screenshot({
        path: test.info().outputPath(`vaccination-home-${lang}-${width}.png`),
        fullPage: true,
      });
    }
    const sections = [
      [
        "administration",
        ar ? "بنود تسجيل التطعيم" : "Vaccination recording fields",
        ".examination-settings",
      ],
      [
        "recommendation",
        ar ? "بنود التطعيم القادم" : "Next vaccination fields",
        ".examination-settings",
      ],
      [
        "schedule",
        ar ? "جدول التطعيمات" : "Vaccination schedule",
        ".vaccination-schedule-settings",
      ],
    ];
    for (const [id, label, selector] of sections) {
      const tab = navigation.getByRole("button", { name: label, exact: true });
      await expect(tab.locator("svg")).toHaveCount(1);
      await cards
        .filter({ has: page.getByText(label, { exact: true }) })
        .click();
      await expect(page).toHaveURL(
        new RegExp(`/staff/admin/vaccinations\\?section=${id}$`),
      );
      await expect(tab).toHaveAttribute("aria-current", "page");
      await expect(page.locator(selector)).toBeVisible();
      await expect(
        page.locator(".administration-application .admin-summary"),
      ).toHaveCount(0);
      await expect(page.locator(".vaccination-settings > .tabs")).toHaveCount(
        0,
      );
      await page.reload();
      await expect(page.locator(selector)).toBeVisible();
      await navigation
        .getByRole("button", { name: ar ? "الرئيسية" : "Home", exact: true })
        .click();
      await expect(page).toHaveURL(/\/staff\/admin\/vaccinations$/);
      await expect(cards).toHaveCount(3);
    }
    expect(f.writes).toHaveLength(0);
  });

for (const width of [390, 1440])
  test(`vaccination settings fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await fixture(page, "en");
    await page
      .getByRole("button", { name: "Vaccination schedule", exact: true })
      .click();
    const schedule = page.locator(".vaccination-schedule-settings");
    await schedule
      .getByRole("button", { name: "Add dose", exact: true })
      .click();
    await schedule
      .getByLabel("Arabic vaccine name")
      .fill("تطعيم تجريبي لاختبار اتساع النموذج على الهاتف");
    await schedule
      .getByLabel("English vaccine name")
      .fill("Synthetic vaccine for responsive display");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await schedule.screenshot({
      path: test.info().outputPath(`vaccination-settings-${width}.png`),
    });
  });
