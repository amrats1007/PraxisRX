import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  lang = "ar",
  createOnly = false,
  deleteOnly = false,
  allowPrint = true,
) {
  await serveRegistrationBuild(page);
  // Keep mocked HTTP sessions isolated from the real development event socket.
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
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
    "records.print",
  ].filter(
    (permission) =>
      (!createOnly ||
        !["settings.manage", "settings.delete"].includes(permission)) &&
      (!deleteOnly ||
        !["settings.manage", "settings.create"].includes(permission)) &&
      (allowPrint || permission !== "records.print"),
  );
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
      vaccinationSchedule: {
        nameAr: "جدول تجريبي",
        nameEn: "Synthetic schedule",
        rows: [
          {
            id: "birth",
            nameAr: "تطعيم الولادة",
            nameEn: "Birth vaccine",
            doseAr: "أولى",
            doseEn: "First",
            age: 0,
            ageUnit: "days",
            enabled: true,
          },
          {
            id: "six-a",
            nameAr: "تطعيم ستة أسابيع أ",
            nameEn: "Six week A",
            doseAr: "أولى",
            doseEn: "First",
            age: 6,
            ageUnit: "weeks",
            enabled: true,
          },
          {
            id: "six-b",
            nameAr: "تطعيم ستة أسابيع ب",
            nameEn: "Six week B",
            doseAr: "أولى",
            doseEn: "First",
            targetAge: { years: 0, months: 0, days: 42 },
            enabled: true,
          },
          {
            id: "two",
            nameAr: "تطعيم شهرين",
            nameEn: "Two month vaccine",
            doseAr: "ثانية",
            doseEn: "Second",
            age: 2,
            ageUnit: "months",
            enabled: true,
          },
          {
            id: "disabled",
            nameAr: "متوقف",
            nameEn: "Disabled",
            doseAr: "أولى",
            doseEn: "First",
            age: 1,
            ageUnit: "days",
            enabled: false,
          },
        ],
      },
      vaccinationAdministrationFields: [
        {
          id: "vaccineName",
          nameAr: "اسم التطعيم",
          nameEn: "Vaccine Name",
          type: "text",
          required: true,
          enabled: true,
        },
        {
          id: "administeredDate",
          nameAr: "تاريخ التطعيم",
          nameEn: "Vaccination Date",
          type: "date",
          required: true,
          enabled: true,
        },
      ],
      vaccinationRecommendationFields: [
        {
          id: "vaccineName",
          nameAr: "اسم التطعيم",
          nameEn: "Vaccine Name",
          type: "text",
          required: true,
          enabled: true,
        },
        {
          id: "targetDate",
          nameAr: "تاريخ التطعيم القادم",
          nameEn: "Next Vaccination Date",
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
        if (body.version !== settings._versions.clinicalMasterData)
          return route.fulfill({
            status: 409,
            json: {
              error: {
                code: "conflict",
                message: "Settings changed; reload before saving",
              },
            },
          });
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
          const scheduleDose =
            settings.clinicalMasterData.vaccinationSchedule?.rows.find(
              (row: any) => row.id === part.body.scheduleDoseId,
            );
          const answers = { ...part.body.answers };
          const fields = part.body.scheduleConfirmation
            ? [
                {
                  id: "administrationLocation",
                  nameAr: "مكان أخذ التطعيم",
                  nameEn: "Vaccination Location",
                  type: "select",
                  enabled: true,
                  options: [
                    {
                      id: "outside",
                      nameAr: "تم أخذ التطعيم خارج العيادة",
                      nameEn: "Taken Outside the Clinic",
                    },
                    { id: "clinic", nameAr: "بالعيادة", nameEn: "In clinic" },
                  ],
                },
                {
                  id: "vaccineType",
                  nameAr: "نوع التطعيم / الاسم التجاري",
                  nameEn: "Vaccine Type / Trade Name",
                  type: "text",
                  enabled: true,
                },
                {
                  id: "lotNumber",
                  nameAr: "رقم التشغيلة",
                  nameEn: "Lot Number",
                  type: "text",
                  enabled: true,
                },
              ]
            : settings.clinicalMasterData[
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
          if (part.body.scheduleConfirmation && scheduleDose) {
            fields.unshift(
              {
                id: "vaccineName",
                nameAr: "التطعيم",
                nameEn: "Vaccine",
                type: "text",
                enabled: true,
              },
              {
                id: "doseLabel",
                nameAr: "الجرعة / المرحلة",
                nameEn: "Dose / Stage",
                type: "text",
                enabled: true,
              },
            );
            answers.vaccineName = scheduleDose.nameAr;
            answers.doseLabel = scheduleDose.doseAr;
            if (kind === "vaccination_history") {
              for (let index = fields.length - 1; index >= 0; index--)
                if (["vaccineType", "lotNumber"].includes(fields[index].id))
                  fields.splice(index, 1);
            } else {
              fields.push({
                id: "notes",
                nameAr: "ملاحظات",
                nameEn: "Notes",
                type: "textarea",
                enabled: true,
              });
            }
            if (scheduleDose.doseAmount != null) {
              fields.push(
                {
                  id: "doseAmount",
                  nameAr: "مقدار الجرعة",
                  nameEn: "Dose Amount",
                  type: "number",
                  enabled: true,
                },
                {
                  id: "doseUnit",
                  nameAr: "وحدة الجرعة",
                  nameEn: "Dose Unit",
                  type: "text",
                  enabled: true,
                },
              );
              answers.doseAmount = scheduleDose.doseAmount;
              answers.doseUnit = scheduleDose.doseUnit;
            }
          }
          const saved = {
            id: "vaccine-" + records.length,
            patientId: body.patientId,
            visitId: body.visitId,
            kind,
            status: "saved",
            version: 1,
            sourceId: old?.id,
            createdBy: "vaccination-recorder",
            createdByName: "مسجّل التطعيم",
            createdByNameEn: "Vaccination recorder",
            createdAt: "2026-10-17T07:31:00Z",
            body: JSON.stringify({
              fields,
              answers,
              ...answers,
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
          ...(createOnly ? { applicationLevels: { vaccinations: 2 } } : {}),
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
        today: "2026-10-17",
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
    patient,
    writes,
    records,
    failCombined(value: boolean) {
      failCombined = value;
    },
    async openClinical(waitForPanel = true) {
      role = "doctor";
      await page.goto("/staff/clinical");
      // WebKit can defer this selection's requests until after the route has
      // settled. Wait for the actual patient read before checking its panel.
      const patientLoaded = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/v1/staff/patients/p1" &&
          response.request().method() === "GET",
      );
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await patientLoaded;
      if (!waitForPanel) return;
      await expect(page.locator("#clinical-tab-panel")).toHaveAttribute(
        "aria-busy",
        "false",
        { timeout: 15000 },
      );
      const tab = page.getByRole("button", {
        name: lang === "ar" ? "التطعيم" : "Vaccination",
        exact: true,
      });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-pressed", "true", {
        timeout: 15000,
      });
    },
  };
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} vaccination schedule prints patient details and every enabled dose with recorded administration`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      ar = lang === "ar";
    f.patient.name = 'مريض <img src=x onerror="alert(1)">';
    f.settings.clinicalMasterData.vaccinationSchedule.rows[0].notes =
      "Notes <script>alert(1)</script>";
    f.settings.clinicalMasterData.vaccinationSchedule.rows[0].doseAmount = 5;
    f.settings.clinicalMasterData.vaccinationSchedule.rows[0].doseUnit = "mg";
    f.records.push({
      id: "given-birth",
      patientId: "p1",
      visitId: "older",
      kind: "vaccination_administration",
      status: "saved",
      body: {
        scheduleDoseId: "birth",
        administrationLocation: "clinic",
        administeredDate: "2026-09-01",
        vaccineType: "Brand <B>",
        lotNumber: "LOT&001",
      },
    });
    f.records.push({
      id: "given-outside",
      patientId: "p1",
      visitId: "older",
      kind: "vaccination_administration",
      status: "saved",
      body: {
        scheduleDoseId: "six-b",
        answers: {
          administrationLocation: "outside",
          administeredDate: "2026-10-02",
        },
      },
    });
    await f.openClinical();
    const locationHeading = ar ? "داخل/خارج العيادة" : "Inside/Outside Clinic";
    await expect(
      page
        .locator(".vaccination-schedule-table")
        .getByRole("columnheader", { name: locationHeading, exact: true }),
    ).toBeVisible();
    await expect(
      page.locator(".vaccination-schedule-table").getByRole("columnheader", {
        name: ar ? "الحالة" : "Status",
        exact: true,
      }),
    ).toHaveCount(0);
    for (const [doseId, expected] of [
      ["birth", ar ? "داخل العيادة" : "Inside Clinic"],
      ["six-b", ar ? "خارج العيادة" : "Outside Clinic"],
      ["two", "—"],
    ])
      await expect(
        page.locator(`tr[data-dose-id="${doseId}"] td[data-column="location"]`),
      ).toHaveText(expected);
    await page.evaluate(() => {
      const open = window.open;
      window.open = (...args) => {
        const popup = open.apply(window, args);
        if (popup) {
          (
            window as Window & { vaccinationPrintPopup: Window }
          ).vaccinationPrintPopup = popup;
          popup.print = () => {
            popup.document.documentElement.dataset.printed = "true";
          };
        }
        return popup;
      };
    });
    const button = page.getByRole("button", {
      name: ar ? "طباعة جدول التطعيمات" : "Print Vaccination Schedule",
      exact: true,
    });
    await expect(button).toBeEnabled();
    await button.click();
    const printDialog = page.getByRole("dialog");
    await printDialog
      .getByRole("radio", { name: ar ? "الكل" : "All", exact: true })
      .check();
    const opened = page.waitForEvent("popup");
    await printDialog
      .getByRole("button", { name: ar ? "طباعة" : "Print", exact: true })
      .click();
    const popup = await opened;
    await expect(popup.locator("html")).toHaveAttribute(
      "dir",
      ar ? "rtl" : "ltr",
    );
    await expect(
      popup.getByRole("heading", {
        name: ar ? "جدول التطعيمات" : "Vaccination Schedule",
        exact: true,
      }),
    ).toBeVisible();
    await expect(popup.locator("body")).toContainText(f.patient.name);
    await expect(popup.locator("body")).toContainText("101");
    await expect(popup.locator("body")).toContainText("31/08/2026");
    await expect(popup.locator("tbody tr")).toHaveCount(4);
    const printedCells = popup.locator("tbody tr").first().locator("td");
    await expect(printedCells).toHaveCount(7);
    await expect(popup.getByRole("columnheader")).toHaveText(
      ar
        ? [
            "التطعيم",
            "الجرعة / المرحلة",
            "ملاحظات الجرعة",
            "العمر المستهدف",
            "التاريخ المستهدف",
            "داخل/خارج العيادة",
            "بيانات الإعطاء",
          ]
        : [
            "Vaccine",
            "Dose / Stage",
            "Dose Notes",
            "Target Age",
            "Target Date",
            "Inside/Outside Clinic",
            "Administration Details",
          ],
    );
    await expect(
      popup.getByRole("columnheader", { name: locationHeading, exact: true }),
    ).toBeVisible();
    await expect(
      popup.locator('tr[data-dose-id="birth"] td[data-column="location"]'),
    ).toHaveText(ar ? "داخل العيادة" : "Inside Clinic");
    await expect(
      popup.locator('tr[data-dose-id="six-b"] td[data-column="location"]'),
    ).toHaveText(ar ? "خارج العيادة" : "Outside Clinic");
    await expect(
      popup.locator('tr[data-dose-id="two"] td[data-column="location"]'),
    ).toHaveText("—");
    await expect(printedCells.nth(2)).toHaveText(
      "Notes <script>alert(1)</script>",
    );
    expect(
      await popup
        .locator("tbody tr")
        .evaluateAll((rows) =>
          rows.map((row) => row.getAttribute("data-dose-id")),
        ),
    ).toEqual(["birth", "six-a", "six-b", "two"]);
    await expect(popup.locator("tbody tr").first()).toContainText("01/09/2026");
    await expect(popup.locator("tbody tr").first()).toContainText("Brand <B>");
    await expect(popup.locator("tbody tr").first()).toContainText("LOT&001");
    await expect(popup.locator("tbody tr").first()).not.toContainText(
      ar ? "تم أخذ التطعيم بالعيادة" : "Taken in the clinic",
    );
    const outsideDetails = popup.locator('tr[data-dose-id="six-b"] td').last();
    await expect(outsideDetails).toHaveText(
      ar ? "تم أخذ التطعيم خارج العيادة" : "Taken Outside the Clinic",
    );
    await expect(outsideDetails).not.toContainText(
      ar ? "تاريخ الإعطاء" : "Given on",
    );
    await expect(outsideDetails).not.toContainText("02/10/2026");
    await expect(popup.locator("script,img,button")).toHaveCount(0);
    await expect(popup.locator("html")).toHaveAttribute("data-printed", "true");
    await popup.emulateMedia({ media: "print" });
    await popup.setViewportSize({ width: 794, height: 1123 });
    expect(
      await popup
        .locator("tbody tr td.target-date bdi")
        .evaluateAll((dates) =>
          dates.every((date) => date.getClientRects().length === 1),
        ),
    ).toBe(true);
    const patientFields = await popup
      .locator(".patient p")
      .evaluateAll((items) =>
        items.map((item) => ({
          top: item.getBoundingClientRect().top,
          left: item.getBoundingClientRect().left,
        })),
      );
    expect(patientFields).toHaveLength(3);
    for (const field of patientFields)
      expect(field.top).toBeCloseTo(patientFields[0].top, 0);
    expect(patientFields[0].left > patientFields[1].left).toBe(ar);
    expect(patientFields[1].left > patientFields[2].left).toBe(ar);
    expect(
      await popup.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await popup.screenshot({
      path: test.info().outputPath(`vaccination-print-${lang}.png`),
      fullPage: true,
    });
    expect(f.writes).toHaveLength(0);
    await page.evaluate(() => {
      const popup = (window as Window & { vaccinationPrintPopup: Window })
        .vaccinationPrintPopup;
      popup.dispatchEvent(new Event("afterprint"));
    });
    await expect.poll(() => popup.isClosed()).toBe(true);
    expect(page.isClosed()).toBe(false);
    await expect(button).toBeEnabled();
  });

  test(`${lang} latest recorded vaccination summary preserves saved dose details and updates after confirmation`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      ar = lang === "ar";
    const snapshot = {
      id: "retired-dose",
      nameAr: "تطعيم محفوظ",
      nameEn: "Saved vaccine",
      doseAr: "الجرعة الثالثة",
      doseEn: "Third dose",
      targetAge: { years: 0, months: 3, days: 0 },
      doseAmount: 0.5,
      doseUnit: "ml",
      site: ar ? "الفخذ الأيسر" : "Left thigh",
      notes: "Saved dose notes\nSecond dose note",
      enabled: false,
    };
    f.records.push(
      {
        id: "older",
        kind: "vaccination_administration",
        status: "saved",
        createdAt: "2026-10-15T09:00:00Z",
        body: {
          vaccineName: "Older registration",
          administeredDate: "2026-10-15",
        },
      },
      {
        id: "latest-saved",
        patientId: "p1",
        kind: "vaccination_administration",
        status: "saved",
        createdAt: "2026-10-16T09:00:00Z",
        body: {
          scheduleDoseId: snapshot.id,
          scheduleDose: snapshot,
          fields: [
            {
              id: "vaccineName",
              type: "text",
              nameAr: "التطعيم",
              nameEn: "Vaccine",
            },
            {
              id: "vaccineType",
              type: "text",
              nameAr: "نوع التطعيم",
              nameEn: "Vaccine type",
            },
            {
              id: "lotNumber",
              type: "text",
              nameAr: "رقم التشغيلة",
              nameEn: "Lot Number",
            },
            {
              id: "administeredDate",
              type: "date",
              nameAr: "تاريخ الإعطاء",
              nameEn: "Administration Date",
            },
            {
              id: "notes",
              type: "textarea",
              nameAr: "ملاحظات",
              nameEn: "Notes",
            },
          ],
          answers: {
            administrationLocation: "clinic",
            vaccineType: "Original product",
            lotNumber: "SAVED-LOT",
            administeredDate: "2026-01-01",
            notes: "Saved administration notes",
          },
        },
      },
      {
        id: "future-plan",
        kind: "vaccination_recommendation",
        status: "saved",
        createdAt: "2026-10-18T09:00:00Z",
        body: {
          vaccineName: "Upcoming recommendation",
          targetDate: "2026-10-18",
        },
      },
    );
    await f.openClinical();
    const summary = page.locator(".clinical-overview-vaccines"),
      preview = summary.locator(".clinical-summary-preview");
    await expect(preview).toHaveText(
      ar
        ? "تطعيم محفوظ · الجرعة الثالثة · 3 شهور · 30/11/2026 · 0.5 ملليلتر · الفخذ الأيسر"
        : "Saved vaccine · Third dose · 3 months · 30/11/2026 · 0.5 ml · Left thigh",
    );
    await expect(preview).not.toContainText("Upcoming recommendation");
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await summary
        .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
        .click();
      const details = page.getByRole("dialog");
      await expect(details).toHaveAccessibleName(
        ar
          ? "آخر تطعيم مسجل للمريض"
          : "Latest Recorded Vaccination for This Patient",
      );
      await expect(details.locator("dt")).toHaveText(
        ar
          ? [
              "التطعيم",
              "الجرعة / المرحلة",
              "العمر المستهدف",
              "التاريخ المستهدف",
              "مقدار الجرعة",
              "مكان الجرعة",
              "ملاحظات الجرعة",
            ]
          : [
              "Vaccine",
              "Dose / Stage",
              "Target Age",
              "Target Date",
              "Dose Amount",
              "Dose Site",
              "Dose Notes",
            ],
      );
      await expect(details.locator("dd")).toHaveText([
        ar ? "تطعيم محفوظ" : "Saved vaccine",
        ar ? "الجرعة الثالثة" : "Third dose",
        ar ? "3 شهور" : "3 months",
        "30/11/2026",
        ar ? "0.5 ملليلتر" : "0.5 ml",
        ar ? "الفخذ الأيسر" : "Left thigh",
        "Saved dose notes\nSecond dose note",
      ]);
      const rows = details.locator(
        ".clinical-summary-vaccination-details > dl",
      );
      await expect(rows).toHaveCount(1);
      const displayedFields = rows.locator(":scope > div");
      await expect(displayedFields).toHaveCount(7);
      for (const field of await displayedFields.all()) {
        const label = (await field.locator("dt").boundingBox())!;
        const value = (await field.locator("dd").boundingBox())!;
        expect(value.y).toBeGreaterThanOrEqual(label.y + label.height);
        await expect(field.locator("dd")).toHaveCSS("border-style", "solid");
        await expect(field.locator("dd")).toHaveCSS("border-top-width", "1px");
        await expect(field.locator("dt")).toHaveCSS("border-top-width", "0px");
      }
      await expect(
        details.locator("input,textarea,select,[contenteditable=true]"),
      ).toHaveCount(0);
      const fields = await rows.locator(":scope > div").evaluateAll((nodes) =>
        nodes.map((node) => {
          const bounds = node.getBoundingClientRect();
          return {
            top: bounds.top,
            bottom: bounds.bottom,
            width: bounds.width,
          };
        }),
      );
      for (const index of [0, 2, 4]) {
        expect(fields[index].top).toBeCloseTo(fields[index + 1].top, 0);
        expect(fields[index].width).toBeCloseTo(fields[index + 1].width, 0);
        expect(fields[index + 2].top).toBeGreaterThanOrEqual(
          Math.max(fields[index].bottom, fields[index + 1].bottom),
        );
      }
      expect(fields[6].width).toBeCloseTo((await rows.boundingBox())!.width, 0);
      expect(
        await details.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`latest-vaccination-${lang}-${width}.png`),
      });
      await page.keyboard.press("Escape");
    }
    expect(f.writes).toHaveLength(0);
    await page
      .locator('tr[data-dose-id="two"]')
      .getByRole("button", { name: ar ? "تسجيل" : "Register", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("radio", {
        name: ar ? "تم أخذ التطعيم داخل العيادة" : "Taken Inside the Clinic",
        exact: true,
      })
      .check();
    await dialog
      .getByLabel(
        ar ? "نوع التطعيم / الاسم التجاري" : "Vaccine Type / Trade Name",
        { exact: true },
      )
      .fill("New product");
    await dialog
      .getByLabel(ar ? "رقم التشغيلة" : "Lot Number", { exact: true })
      .fill("NEW-LOT");
    await dialog
      .getByRole("button", { name: ar ? "تسجيل" : "Register", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    const expected = ar
      ? "تطعيم شهرين · ثانية · شهران · 31/10/2026 · — · —"
      : "Two month vaccine · Second · 2 months · 31/10/2026 · — · —";
    await expect(preview).toHaveText(expected);
    await summary
      .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
      .click();
    await expect(dialog.locator("dd")).toHaveText([
      ar ? "تطعيم شهرين" : "Two month vaccine",
      ar ? "ثانية" : "Second",
      ar ? "شهران" : "2 months",
      "31/10/2026",
      "—",
      "—",
      "—",
    ]);
    await page.keyboard.press("Escape");
    await page.reload();
    await f.openClinical();
    await expect(preview).toHaveText(expected);
    expect(f.writes).toHaveLength(1);
  });

  test(`${lang} latest vaccination details give overflowing content its own row and adapt while open`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      ar = lang === "ar";
    const name = ar
      ? "تطعيم وقائي ضد العدوى"
      : "Preventive combination vaccine";
    const notes = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".repeat(3);
    f.records.push({
      id: "responsive-dose",
      patientId: "p1",
      kind: "vaccination_administration",
      status: "saved",
      createdAt: "2026-10-16T09:00:00Z",
      body: {
        scheduleDoseId: "saved-dose",
        scheduleDose: {
          id: "saved-dose",
          nameAr: name,
          nameEn: name,
          doseAr: "أولى",
          doseEn: "First",
          targetAge: { years: 0, months: 3, days: 0 },
          doseAmount: 0.5,
          doseUnit: "ml",
          site: ar ? "الذراع" : "Arm",
          notes,
        },
      },
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await f.openClinical();
    await page
      .locator(".clinical-overview-vaccines")
      .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
      .click();
    const dialog = page.getByRole("dialog"),
      grid = dialog.locator(".clinical-summary-vaccination-details > dl"),
      fields = grid.locator(":scope > div");
    await expect(fields).toHaveCount(7);
    await expect(fields.first().locator("dd")).toHaveText(name);
    await expect(fields.last().locator("dd")).toHaveText(notes);
    for (const width of [1440, 320, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      const narrow = width === 320;
      await expect
        .poll(async () => {
          const first = (await fields.first().boundingBox())!;
          const bounds = (await grid.boundingBox())!;
          return first.width > bounds.width * 0.9;
        })
        .toBe(narrow);
      const boxes = await fields.evaluateAll((nodes) =>
        nodes.map((node) => {
          const { top, bottom, width } = node.getBoundingClientRect();
          return { top, bottom, width };
        }),
      );
      const gridWidth = (await grid.boundingBox())!.width;
      expect(boxes[6].width).toBeCloseTo(gridWidth, 0);
      expect(boxes[6].top).toBeGreaterThanOrEqual(boxes[5].bottom);
      if (narrow) {
        expect(boxes[1].top).toBeGreaterThanOrEqual(boxes[0].bottom);
        expect(boxes[1].top).toBeCloseTo(boxes[2].top, 0);
      } else {
        expect(boxes[0].top).toBeCloseTo(boxes[1].top, 0);
        expect(boxes[2].top).toBeCloseTo(boxes[3].top, 0);
      }
      expect(
        await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      for (const value of await grid.locator("dd").all())
        expect(
          await value.evaluate(
            (node) => node.scrollWidth <= node.clientWidth + 1,
          ),
        ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`vaccination-paired-fields-${width}.png`),
      });
    }
    await page.keyboard.press("Escape");
    expect(f.writes).toHaveLength(0);
  });

  test(`${lang} latest vaccination summary ignores recommendations and supports outside records without a birth date`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      ar = lang === "ar";
    f.patient.dob = "";
    f.records.push({
      id: "plan",
      kind: "vaccination_recommendation",
      status: "saved",
      body: {
        vaccineName: "Upcoming recommendation",
        targetDate: "2026-10-18",
      },
    });
    await f.openClinical();
    const summary = page.locator(".clinical-overview-vaccines"),
      preview = summary.locator(".clinical-summary-preview");
    await expect(preview).toHaveText(
      ar
        ? "لم تُسجّل تطعيمات للمريض."
        : "No vaccinations have been recorded for this patient.",
    );
    await page
      .locator('tr[data-dose-id="six-a"]')
      .getByRole("button", { name: ar ? "تسجيل" : "Register", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("radio", {
        name: ar ? "تم أخذ التطعيم خارج العيادة" : "Taken Outside the Clinic",
        exact: true,
      })
      .check();
    await dialog
      .getByRole("button", { name: ar ? "تسجيل" : "Register", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(preview).toHaveText(
      ar
        ? "تطعيم ستة أسابيع أ · أولى · 42 يوم · — · — · —"
        : "Six week A · First · 42 days · — · — · —",
    );
    await summary
      .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
      .click();
    await expect(dialog).toHaveAccessibleName(
      ar
        ? "آخر تطعيم مسجل للمريض"
        : "Latest Recorded Vaccination for This Patient",
    );
    await expect(dialog.locator("dd")).toHaveText([
      ar ? "تطعيم ستة أسابيع أ" : "Six week A",
      ar ? "أولى" : "First",
      ar ? "42 يوم" : "42 days",
      "—",
      "—",
      "—",
      "—",
    ]);
    await expect(dialog).not.toContainText("Upcoming recommendation");
    expect(f.writes).toHaveLength(1);
  });

  test(`${lang} vaccine enable switch supports keyboard input, cancel and independent save`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      ar = lang === "ar";
    const original = JSON.parse(
      JSON.stringify(f.settings.clinicalMasterData.vaccinationSchedule.rows),
    );
    const dose = page.getByRole("form", {
      name: ar ? "بيانات التطعيم" : "Vaccine Details",
      exact: true,
    });
    const toggle = dose.getByRole("switch", {
      name: ar ? "تفعيل التطعيم" : "Enable Vaccine",
      exact: true,
    });
    const card = page.locator('[data-dose-id="birth"] .admin-status');
    const edit = { name: ar ? "تعديل" : "Edit", exact: true };
    await expect(toggle.locator("span").first()).toHaveCSS("width", "44px");
    await expect(toggle.locator("span").first()).toHaveCSS("height", "26px");
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeDisabled();
    await dose.getByRole("button", edit).click();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(card).toHaveText(ar ? "غير فعّال" : "Disabled");
    expect(f.writes).toHaveLength(0);
    await toggle.press("Space");
    await expect(toggle).toBeChecked();
    await toggle.screenshot({
      path: test.info().outputPath(`enabled-toggle-${lang}-on.png`),
    });
    await toggle.press("Enter");
    await expect(toggle).not.toBeChecked();
    await toggle.screenshot({
      path: test.info().outputPath(`enabled-toggle-${lang}-off.png`),
    });
    expect(f.writes).toHaveLength(0);
    await dose
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeDisabled();
    await dose.getByRole("button", edit).click();
    await toggle.click();
    await dose
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].body.value.vaccinationSchedule.rows[0].enabled).toBe(
      false,
    );
    expect(f.writes[0].body.value.vaccinationSchedule.rows.slice(1)).toEqual(
      original.slice(1),
    );
    await page.reload();
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toBeDisabled();
  });

  test(`${lang} vaccination site saves per dose, survives reload and supports cancelling and clearing`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      ar = lang === "ar";
    const form = page.getByRole("form", {
      name: ar ? "بيانات التطعيم" : "Vaccine Details",
      exact: true,
    });
    const site = form.getByLabel(ar ? "مكان الجرعة" : "Dose Site", {
      exact: true,
    });
    const edit = () =>
      form
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
        .click();
    const save = () =>
      form
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
    const retained = structuredClone(
      f.settings.clinicalMasterData.vaccinationSchedule.rows.slice(1),
    );
    await expect(site).toBeDisabled();
    await expect(site).toHaveValue("");
    await edit();
    await site.fill(ar ? "الفخذ" : "Thigh");
    await save();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].body.value.vaccinationSchedule.rows[0].site).toBe(
      ar ? "الفخذ" : "Thigh",
    );
    expect(f.writes[0].body.value.vaccinationSchedule.rows.slice(1)).toEqual(
      retained,
    );
    await page.reload();
    await expect(site).toHaveValue(ar ? "الفخذ" : "Thigh");
    await expect(site).toBeDisabled();
    await edit();
    await site.fill(ar ? "الفم" : "Mouth");
    await form
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(site).toHaveValue(ar ? "الفخذ" : "Thigh");
    expect(f.writes).toHaveLength(1);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await form.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await form.screenshot({
        path: test.info().outputPath(`vaccination-site-${lang}-${width}.png`),
      });
    }
    await edit();
    await site.fill("");
    await save();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(
      f.writes[1].body.value.vaccinationSchedule.rows[0],
    ).not.toHaveProperty("site");
    await page.reload();
    await expect(site).toHaveValue("");
  });

  test(`${lang} dose units use a dropdown and retain previously saved custom units`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      ar = lang === "ar";
    const dose = page.getByRole("form", {
      name: ar ? "بيانات التطعيم" : "Vaccine Details",
      exact: true,
    });
    const unit = dose.getByRole("combobox", {
      name: ar ? "وحدة الجرعة" : "Dose Unit",
      exact: true,
    });
    const edit = { name: ar ? "تعديل" : "Edit", exact: true };
    const save = { name: ar ? "حفظ" : "Save", exact: true };
    await expect(unit).toBeDisabled();
    await dose.getByRole("button", edit).click();
    expect(
      await unit
        .getByRole("option")
        .evaluateAll((options) =>
          options.map((option) => (option as HTMLOptionElement).value),
        ),
    ).toEqual(["ml", "mg", "mcg", "IU", "unit", "drop", "dose"]);
    await expect(unit.locator('option[value="ml"]')).toHaveText(
      ar ? "ملليلتر (ml)" : "Milliliter (ml)",
    );
    const amount = dose.getByLabel(ar ? "مقدار الجرعة" : "Dose Amount", {
      exact: true,
    });
    await amount.fill("0.5");
    await dose.getByRole("button", save).click();
    expect(f.writes).toHaveLength(0);
    expect(
      await unit.evaluate(
        (element) => (element as HTMLSelectElement).validity.valueMissing,
      ),
    ).toBe(true);
    await unit.selectOption("ml");
    await dose.getByRole("button", save).click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].body.value.vaccinationSchedule.rows[0].doseUnit).toBe(
      "ml",
    );
    expect(f.writes[0].body.value.vaccinationSchedule.rows[0].doseAmount).toBe(
      0.5,
    );
    await expect(page.locator('[data-dose-id="birth"]')).toContainText(
      ar ? "0.5 ملليلتر" : "0.5 ml",
    );
    await page.reload();
    await expect(unit).toHaveValue("ml");
    const savedUnit = ar ? "cm" : "Legacy unit";
    f.settings.clinicalMasterData.vaccinationSchedule.rows[0].doseUnit =
      savedUnit;
    await page.reload();
    await expect(unit).toHaveValue(savedUnit);
    await expect(unit.locator(`option[value="${savedUnit}"]`)).toHaveText(
      ar ? "سنتيمتر (cm)" : savedUnit,
    );
    await expect(page.locator('[data-dose-id="birth"]')).toContainText(
      ar ? "0.5 سنتيمتر" : "0.5 Legacy unit",
    );
    await dose.getByRole("button", edit).click();
    await dose
      .getByLabel(ar ? "ملاحظات الجرعة" : "Dose Notes", { exact: true })
      .fill("Preserve the saved unit");
    await dose.getByRole("button", save).click();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(f.writes[1].body.value.vaccinationSchedule.rows[0].doseUnit).toBe(
      savedUnit,
    );
    await dose.getByRole("button", edit).click();
    await amount.fill("");
    await unit.selectOption("");
    await dose.getByRole("button", save).click();
    await expect.poll(() => f.writes.length).toBe(3);
    expect(
      f.writes[2].body.value.vaccinationSchedule.rows[0],
    ).not.toHaveProperty("doseUnit");
    expect(
      f.writes[2].body.value.vaccinationSchedule.rows[0],
    ).not.toHaveProperty("doseAmount");
  });

  test(`${lang} each vaccine saves independently and retains other drafts`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      ar = lang === "ar";
    f.settings.clinicalMasterData.vaccinationSchedule.notes =
      "Stored table notes";
    await page.reload();
    const editor = page.locator(".vaccination-schedule-settings");
    await expect(
      editor.getByRole("form", {
        name: ar ? "بيانات الجدول" : "Schedule details",
        exact: true,
      }),
    ).toHaveCount(0);
    for (const label of ar
      ? ["اسم الجدول بالعربية", "اسم الجدول بالإنجليزية", "ملاحظات الجدول"]
      : ["Arabic schedule name", "English schedule name", "Schedule notes"]) {
      await expect(editor.getByLabel(label, { exact: true })).toHaveCount(0);
    }
    await editor.screenshot({
      path: test.info().outputPath(`schedule-editor-${lang}.png`),
    });
    const dose = editor.getByRole("form", {
      name: ar ? "بيانات التطعيم" : "Vaccine Details",
      exact: true,
    });
    const edit = { name: ar ? "تعديل" : "Edit", exact: true };
    const save = { name: ar ? "حفظ" : "Save", exact: true };
    const nameLabel = ar ? "اسم التطعيم بالإنجليزية" : "English Vaccine Name";
    await expect(dose.getByLabel(nameLabel, { exact: true })).toBeDisabled();
    await dose.getByRole("button", edit).click();
    await dose
      .getByLabel(nameLabel, { exact: true })
      .fill("Changed birth vaccine");
    await editor
      .locator('[data-dose-id="six-a"] .vaccination-dose-choice')
      .click();
    await expect(dose.getByLabel(nameLabel, { exact: true })).toBeDisabled();
    await dose.getByRole("button", edit).click();
    // An invalid draft in another vaccine must not block saving this one.
    await dose.getByLabel(nameLabel, { exact: true }).fill("");
    await editor
      .locator('[data-dose-id="birth"] .vaccination-dose-choice')
      .click();
    await dose.getByRole("button", edit).click();
    await dose.getByRole("button", save).click();
    await expect.poll(() => f.writes.length).toBe(1);
    await expect(dose.getByLabel(nameLabel, { exact: true })).toBeDisabled();
    expect(f.settings.clinicalMasterData.vaccinationSchedule.nameEn).toBe(
      "Synthetic schedule",
    );
    expect(
      f.settings.clinicalMasterData.vaccinationSchedule.rows[0].nameEn,
    ).toBe("Changed birth vaccine");
    expect(
      f.settings.clinicalMasterData.vaccinationSchedule.rows[1].nameEn,
    ).toBe("Six week A");
    await editor
      .locator('[data-dose-id="six-a"] .vaccination-dose-choice')
      .click();
    await expect(dose.getByLabel(nameLabel, { exact: true })).toHaveValue("");
    await dose.getByRole("button", edit).click();
    await dose
      .getByLabel(nameLabel, { exact: true })
      .fill("Changed six week vaccine");
    await dose.getByRole("button", save).click();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(f.writes[1].body.version).toBe(3);
    expect(
      f.settings.clinicalMasterData.vaccinationSchedule.rows[0].nameEn,
    ).toBe("Changed birth vaccine");
    for (const write of f.writes) {
      expect(write.body.value.vaccinationSchedule).toMatchObject({
        nameAr: "جدول تجريبي",
        nameEn: "Synthetic schedule",
        notes: "Stored table notes",
      });
    }
    await page.reload();
    await expect(dose.getByLabel(nameLabel, { exact: true })).toHaveValue(
      "Changed birth vaccine",
    );
  });

  test(`${lang} schedule save errors use an actionable toast and preserve entered changes`, async ({
    page,
  }) => {
    await fixture(page, lang);
    const ar = lang === "ar";
    let conflict = false;
    const conflictMessage = ar
      ? "تغيّر الجدول أثناء التعديل. راجع أحدث بياناته قبل الحفظ."
      : "The schedule changed while editing. Review its latest version before saving.";
    await page.route("**/api/v1/staff/settings/clinicalMasterData", (route) =>
      route.fulfill({
        status: conflict ? 409 : 400,
        json: {
          error: {
            code: conflict ? "conflict" : "invalid_configuration",
            message: conflict
              ? conflictMessage
              : ar
                ? "راجع إعدادات العيادة المطلوبة قبل متابعة هذا الإجراء"
                : "Review the required clinic configuration before continuing",
          },
        },
      }),
    );
    const editor = page.getByRole("form", {
      name: ar ? "بيانات التطعيم" : "Vaccine Details",
      exact: true,
    });
    await editor
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    const name = editor.getByLabel(
      ar ? "اسم التطعيم بالإنجليزية" : "English Vaccine Name",
      { exact: true },
    );
    await name.fill("Retained schedule name");
    const save = editor.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    });
    await save.click();
    const toast = page.locator('.toast.error[role="alert"]');
    await expect(toast).toContainText(
      ar ? "جدول التطعيمات" : "vaccination schedule",
    );
    await expect(toast).toContainText(ar ? "الأعمار المستهدفة" : "target ages");
    await expect(editor.locator('.callout[role="alert"]')).toHaveCount(0);
    await expect(name).toHaveValue("Retained schedule name");
    await expect(name).toBeEditable();
    conflict = true;
    await name.fill("Retained newer name");
    await save.click();
    await expect(toast).toContainText(conflictMessage);
    await expect(name).toHaveValue("Retained newer name");
  });

  test(`${lang} cancelling and deleting affect only the selected vaccine`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      ar = lang === "ar";
    const editor = page.locator(".vaccination-schedule-settings");
    const dose = editor.getByRole("form", {
      name: ar ? "بيانات التطعيم" : "Vaccine Details",
      exact: true,
    });
    const name = dose.getByLabel(
      ar ? "اسم التطعيم بالإنجليزية" : "English Vaccine Name",
      { exact: true },
    );
    const edit = { name: ar ? "تعديل" : "Edit", exact: true };
    const cancel = { name: ar ? "إلغاء" : "Cancel", exact: true };
    await dose.getByRole("button", edit).click();
    await name.fill("Retained birth draft");
    await editor
      .locator('[data-dose-id="six-a"] .vaccination-dose-choice')
      .click();
    await dose.getByRole("button", edit).click();
    await name.fill("Discard this draft");
    await dose.getByRole("button", cancel).click();
    await expect(name).toHaveValue("Six week A");
    expect(f.writes).toHaveLength(0);
    await dose.getByRole("button", edit).click();
    await expect(
      dose.getByRole("button", {
        name: ar ? "حذف الجرعة" : "Delete dose",
        exact: true,
      }),
    ).toHaveCount(0);
    await dose
      .getByRole("button", { name: ar ? "حذف" : "Delete", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    await expect(editor.locator('[data-dose-id="six-a"]')).toHaveCount(0);
    await expect(name).toHaveValue("Retained birth draft");
    expect(
      f.settings.clinicalMasterData.vaccinationSchedule.rows[0].nameEn,
    ).toBe("Birth vaccine");
    expect(
      f.settings.clinicalMasterData.vaccinationSchedule.rows.map(
        (r: any) => r.id,
      ),
    ).toEqual(["birth", "six-b", "two", "disabled"]);
    await dose.getByRole("button", edit).click();
    await dose
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(
      f.settings.clinicalMasterData.vaccinationSchedule.rows[0].nameEn,
    ).toBe("Retained birth draft");
  });

  test(`${lang} failed vaccine saves and deletes retain entered details`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      ar = lang === "ar";
    const dose = page.getByRole("form", {
      name: ar ? "بيانات التطعيم" : "Vaccine Details",
      exact: true,
    });
    const name = dose.getByLabel(
      ar ? "اسم التطعيم بالإنجليزية" : "English Vaccine Name",
      { exact: true },
    );
    await dose
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await name.fill("Retained conflict draft");
    await page.route("**/api/v1/staff/settings/clinicalMasterData", (route) =>
      route.fulfill({
        status: 409,
        json: {
          error: {
            code: "conflict",
            message: "Settings changed; reload before saving",
          },
        },
      }),
    );
    await dose
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(page.locator('.toast.error[role="alert"]')).toContainText(
      "Settings changed",
    );
    await expect(name).toHaveValue("Retained conflict draft");
    await expect(name).toBeEditable();
    await dose
      .getByRole("button", { name: ar ? "حذف" : "Delete", exact: true })
      .click();
    await expect(name).toBeEditable();
    await expect(name).toHaveValue("Retained conflict draft");
    await expect(page.locator('[data-dose-id="birth"]')).toBeVisible();
    expect(
      f.settings.clinicalMasterData.vaccinationSchedule.rows[0].nameEn,
    ).toBe("Birth vaccine");
  });

  test(`${lang} administration shows only the schedule and composite ages while retaining unrelated settings`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      ar = lang === "ar";
    const editor = page.locator(".vaccination-schedule-settings");
    await expect(editor).toBeVisible();
    await expect(page.locator(".administration-app-navigation")).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: ar ? "بنود تسجيل التطعيم" : "Vaccination Recording Fields",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByLabel(ar ? "وحدة العمر" : "Age unit", { exact: true }),
    ).toHaveCount(0);
    const before = JSON.parse(JSON.stringify(f.settings.clinicalMasterData));
    const doseEditor = editor.getByRole("form", {
      name: ar ? "بيانات التطعيم" : "Vaccine Details",
      exact: true,
    });
    await doseEditor
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await expect(
      editor.getByLabel(ar ? "سنوات" : "Years", { exact: true }),
    ).toHaveValue("0");
    await expect(
      editor.getByLabel(ar ? "أيام" : "Days", { exact: true }),
    ).toHaveValue("0");
    await editor.getByLabel(ar ? "سنوات" : "Years", { exact: true }).fill("1");
    await editor.getByLabel(ar ? "شهور" : "Months", { exact: true }).fill("2");
    await editor.getByLabel(ar ? "أيام" : "Days", { exact: true }).fill("3");
    const cardIds = () =>
      editor
        .locator(".vaccination-dose-card")
        .evaluateAll((cards) =>
          cards.map((item) => item.getAttribute("data-dose-id")),
        );
    expect(await cardIds()).toEqual([
      "disabled",
      "six-a",
      "six-b",
      "two",
      "birth",
    ]);
    expect(f.writes).toHaveLength(0);
    await expect(
      doseEditor.getByLabel(
        ar ? "اسم التطعيم بالإنجليزية" : "English Vaccine Name",
        { exact: true },
      ),
    ).toHaveValue("Birth vaccine");
    await doseEditor
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(
      f.writes[0].body.value.vaccinationSchedule.rows[0].targetAge,
    ).toEqual({ years: 1, months: 2, days: 3 });
    expect(
      f.writes[0].body.value.vaccinationSchedule.rows[0],
    ).not.toHaveProperty("ageUnit");
    expect(f.writes[0].body.value.diagnoses).toEqual(before.diagnoses);
    expect(f.writes[0].body.value.vaccinationSchedule.rows.slice(1)).toEqual(
      before.vaccinationSchedule.rows.slice(1),
    );
    expect(await cardIds()).toEqual([
      "disabled",
      "six-a",
      "six-b",
      "two",
      "birth",
    ]);
    expect(f.writes[0].body.value.vaccinationAdministrationFields).toEqual(
      before.vaccinationAdministrationFields,
    );
    for (const section of ["administration", "recommendation", "schedule"]) {
      await page.goto(`/staff/admin/vaccinations?section=${section}`);
      await expect(editor).toBeVisible();
      await expect(page.locator(".examination-settings")).toHaveCount(0);
    }
  });

  test(`${lang} dose cards stay compact and sort automatically by target age`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      ar = lang === "ar";
    const dose = f.settings.clinicalMasterData.vaccinationSchedule.rows[1];
    dose.targetAge = { years: 0, months: 5, days: 0 };
    dose.doseAmount = 5;
    dose.doseUnit = "mg";
    await page.reload();
    const editor = page.locator(".vaccination-schedule-settings");
    const card = editor.locator('.vaccination-dose-card[data-dose-id="six-a"]');
    await expect(card).toContainText(ar ? "5 شهور" : "5 months");
    await expect(card).not.toContainText(ar ? "0 سنة" : "0 years");
    await expect(card).not.toContainText(ar ? "0 يوم" : "0 days");
    await expect(card).toContainText(ar ? "5 مليجرام" : "5 mg");
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(
        await card.evaluate(
          (element) => element.scrollHeight <= element.clientHeight + 1,
        ),
      ).toBe(true);
      expect((await card.boundingBox())!.height).toBeLessThanOrEqual(76);
      expect(
        await editor
          .locator(".vaccination-dose-card")
          .evaluateAll((cards) =>
            cards.every((item) => item.getBoundingClientRect().height <= 76),
          ),
      ).toBe(true);
      await card.screenshot({
        path: test.info().outputPath(`dose-card-${lang}-${width}.png`),
      });
    }
    await expect(card.locator(".admin-status")).toHaveText(
      ar ? "فعّال" : "Enabled",
    );
    for (const name of ar ? ["لأعلى", "لأسفل"] : ["Move Up", "Move Down"]) {
      await expect(
        editor.getByRole("button", { name, exact: true }),
      ).toHaveCount(0);
    }
    await expect(
      editor.getByLabel(
        ar ? "اسم التطعيم بالإنجليزية" : "English Vaccine Name",
        { exact: true },
      ),
    ).toHaveValue("Birth vaccine");
    await expect(
      editor.locator(".administration-catalog-selected-heading .admin-status"),
    ).toHaveCount(0);
    await expect(
      editor
        .locator(".examination-definition")
        .getByRole("button", { name: ar ? "لأسفل" : "Move Down", exact: true }),
    ).toHaveCount(0);
    expect(
      await editor
        .locator(".vaccination-dose-card")
        .evaluateAll((cards) =>
          cards.map((item) => item.getAttribute("data-dose-id")),
        ),
    ).toEqual(["birth", "disabled", "six-b", "two", "six-a"]);
    expect(f.writes).toHaveLength(0);
    const doseEditor = editor.getByRole("form", {
      name: ar ? "بيانات التطعيم" : "Vaccine Details",
      exact: true,
    });
    await doseEditor
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await doseEditor.screenshot({
        path: test.info().outputPath(`dose-editor-${lang}-${width}.png`),
      });
    }
    await card.locator(".vaccination-dose-choice").click();
    await doseEditor
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    const longName = ar
      ? "اسم تطعيم طويل لاختبار اختصار الاسم مع بقاء الكارت في سطرين"
      : "A long vaccine name to check truncation while keeping the card within two lines";
    await doseEditor
      .getByLabel(ar ? "اسم التطعيم بالعربية" : "English Vaccine Name", {
        exact: true,
      })
      .fill(longName);
    await expect(
      card.getByRole("img", {
        name: ar ? "غير محفوظ" : "Unsaved",
        exact: true,
      }),
    ).toBeVisible();
    await expect(card.locator(".vaccination-dose-choice")).toHaveAttribute(
      "title",
      new RegExp(longName),
    );
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      expect((await card.boundingBox())!.height).toBeLessThanOrEqual(76);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await card.screenshot({
        path: test.info().outputPath(`dose-card-long-${lang}-${width}.png`),
      });
    }
    expect(f.writes).toHaveLength(0);
    const scheduleRows = f.settings.clinicalMasterData.vaccinationSchedule.rows;
    for (let index = 0; index < 24; index++) {
      scheduleRows.push({
        ...scheduleRows[0],
        id: `scroll-dose-${index}`,
        nameAr: `تطعيم ${index + 1}`,
        nameEn: `Vaccine ${index + 1}`,
        targetAge: { years: index + 1, months: 0, days: 0 },
      });
    }
    await page.reload();
    const list = editor.getByRole("complementary", {
      name: ar ? "جرعات الجدول" : "Schedule Doses",
      exact: true,
    });
    const addButton = editor.getByRole("button", {
      name: ar ? "إضافة جرعة" : "Add Dose",
      exact: true,
    });
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(list).toBeVisible();
      await list.evaluate((element) => {
        element.scrollTop = 0;
      });
      await list.scrollIntoViewIfNeeded();
      const before = await addButton.boundingBox();
      const editorBefore = await doseEditor.boundingBox();
      const windowScroll = await page.evaluate(() => scrollY);
      expect(
        await list.evaluate(
          (element) => element.scrollHeight > element.clientHeight,
        ),
      ).toBe(true);
      expect((await list.boundingBox())!.height).toBeLessThanOrEqual(481);
      const box = (await list.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 400);
      await expect
        .poll(() => list.evaluate((element) => element.scrollTop))
        .toBeGreaterThan(0);
      expect((await addButton.boundingBox())!.y).toBeCloseTo(before!.y, 0);
      expect((await doseEditor.boundingBox())!.y).toBeCloseTo(
        editorBefore!.y,
        0,
      );
      expect(await page.evaluate(() => scrollY)).toBe(windowScroll);
      await list.focus();
      await list.press("End");
      await expect
        .poll(() =>
          list.evaluate(
            (element) =>
              element.scrollTop + element.clientHeight >=
              element.scrollHeight - 2,
          ),
        )
        .toBe(true);
      await list.screenshot({
        path: test.info().outputPath(`dose-list-scroll-${lang}-${width}.png`),
      });
      await list.locator('[data-dose-id="scroll-dose-23"] button').click();
      await expect(
        doseEditor.getByLabel(
          ar ? "اسم التطعيم بالعربية" : "English Vaccine Name",
          { exact: true },
        ),
      ).toHaveValue(ar ? "تطعيم 24" : "Vaccine 24");
    }
    expect(f.writes).toHaveLength(0);
  });

  test(`${lang} patient schedule highlights only the current age stage and registers an actual product and lot`, async ({
    page,
  }) => {
    await page.addInitScript(
      (theme) => localStorage.setItem("praxisrx-theme", theme),
      lang === "en" ? "dark" : "light",
    );
    test.setTimeout(90000);
    const f = await fixture(page, lang),
      ar = lang === "ar";
    const doseNotes = ar
      ? "ملاحظات الجرعة الأولى\nسطر إضافي للملاحظات."
      : "First dose notes\nAn additional notes line.";
    Object.assign(f.settings.clinicalMasterData.vaccinationSchedule.rows[1], {
      doseAmount: 5,
      doseUnit: "mg",
      site: ar ? "الفخذ الأيسر" : "Left thigh",
      notes: doseNotes,
    });
    await f.openClinical();
    const panel = page.locator("#clinical-tab-panel"),
      row = panel.locator('tr[data-dose-id="six-a"]');
    const cells = row.locator("td");
    await expect(cells).toHaveCount(10);
    await expect(row.locator('td[data-column="location"]')).toHaveText("—");
    await expect(cells.nth(0)).not.toContainText(doseNotes);
    await expect(cells.nth(1)).toHaveText(ar ? "أولى" : "First");
    await expect(cells.nth(2)).toHaveText(ar ? "5 مليجرام" : "5 mg");
    await expect(cells.nth(4)).toHaveText(doseNotes);
    await expect(row).toHaveAttribute("data-current", "true");
    await expect(panel.locator('tr[data-dose-id="six-b"]')).toHaveAttribute(
      "data-current",
      "true",
    );
    await expect(panel.locator('tr[data-dose-id="birth"]')).not.toHaveAttribute(
      "data-current",
    );
    await expect(panel.locator('tr[data-dose-id="two"]')).not.toHaveAttribute(
      "data-current",
    );
    await expect(panel.locator('tr[data-dose-id="disabled"]')).toHaveCount(0);
    await row
      .getByRole("button", {
        name: ar ? "تسجيل" : "Register",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveAccessibleName(
      ar ? "تسجيل التطعيم" : "Register Vaccination",
    );
    const summary = dialog.getByRole("region", {
      name: ar ? "بيانات التطعيم" : "Vaccination Details",
      exact: true,
    });
    await expect(summary).toContainText(doseNotes);
    await expect(
      summary.getByText(ar ? "5 مليجرام" : "5 mg", { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByLabel(
        ar ? "نوع التطعيم / الاسم التجاري" : "Vaccine Type / Trade Name",
        { exact: true },
      ),
    ).toHaveCount(0);
    await dialog
      .getByRole("radio", {
        name: ar ? "تم أخذ التطعيم داخل العيادة" : "Taken Inside the Clinic",
        exact: true,
      })
      .check();
    await dialog
      .getByRole("button", {
        name: ar ? "تسجيل" : "Register",
        exact: true,
      })
      .click();
    expect(f.writes).toHaveLength(0);
    await dialog
      .getByLabel(
        ar ? "نوع التطعيم / الاسم التجاري" : "Vaccine Type / Trade Name",
        { exact: true },
      )
      .fill("Brand A");
    await dialog
      .getByLabel(ar ? "رقم التشغيلة" : "Lot Number", { exact: true })
      .fill("LOT-2026-A");
    await dialog
      .getByLabel(ar ? "ملاحظات" : "Notes", { exact: true })
      .fill("Recorded clinic notes\nSecond notes line");
    await dialog
      .getByRole("button", {
        name: ar ? "تسجيل" : "Register",
        exact: true,
      })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(row).toHaveAttribute("data-recorded", "true");
    await expect(row).not.toHaveAttribute("data-current");
    await expect(row.locator('td[data-column="location"]')).toHaveText(
      ar ? "داخل العيادة" : "Inside Clinic",
    );
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0]).toMatchObject({
      path: "/staff/vaccination-encounters",
      body: {
        patientId: "p1",
        visitId: "v1",
        mode: "administration",
        history: {
          body: {
            scheduleConfirmation: true,
            scheduleDoseId: "six-a",
            answers: {
              administrationLocation: "clinic",
              vaccineType: "Brand A",
              lotNumber: "LOT-2026-A",
            },
          },
        },
      },
    });
    await row
      .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toContainText("Brand A");
    await expect(page.getByRole("dialog")).toContainText("LOT-2026-A");
    await expect(
      page.getByRole("dialog").getByRole("heading", {
        name: ar ? "تطعيم ستة أسابيع أ" : "Six week A",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("dialog")
        .getByText(ar ? "5 مليجرام" : "5 mg", { exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("dialog")
        .getByText(ar ? "داخل العيادة" : "Inside Clinic", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("dialog").getByRole("region", {
        name: ar ? "بيانات الإعطاء" : "Administration Details",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText(
      "Recorded clinic notes\nSecond notes line",
    );
    const doseDetails = dialog.getByRole("region", {
      name: ar ? "بيانات الجرعة" : "Dose Details",
      exact: true,
    });
    await expect(
      doseDetails.getByText(ar ? "أولى" : "First", { exact: true }),
    ).toBeVisible();
    await expect(
      doseDetails.getByText(ar ? "5 مليجرام" : "5 mg", { exact: true }),
    ).toBeVisible();
    await expect(dialog.locator(".vaccination-record-summary dl")).toHaveCount(
      0,
    );
    const administration = dialog.getByRole("region", {
      name: ar ? "بيانات الإعطاء" : "Administration Details",
      exact: true,
    });
    await expect(
      administration.locator('[data-field-id="administeredDate"]'),
    ).toHaveCount(0);
    for (const section of [doseDetails, administration]) {
      await expect(
        section.locator(".clinical-summary-vaccination-details > dl"),
      ).toHaveCount(1);
      for (const field of await section.locator("dl > div").all()) {
        await expect(field).toHaveCSS("border-top-width", "0px");
        await expect(field.locator("dd")).toHaveCSS("border-top-width", "1px");
        await expect(field.locator("dt")).toHaveCSS("border-top-width", "0px");
      }
    }
    await expect(
      dialog.getByText(ar ? "مسجّل" : "Recorded", { exact: true }),
    ).toHaveCount(0);
    await expect(dialog.locator('[data-field-id="dose.site"] dd')).toHaveText(
      ar ? "الفخذ الأيسر" : "Left thigh",
    );
    await expect(dialog.locator('[data-field-id="dose.notes"] dd')).toHaveText(
      doseNotes,
    );
    await expect(
      dialog.locator('[data-field-id="dose.targetAge"] dd'),
    ).toHaveText(ar ? "42 يوم" : "42 days");
    await expect(
      dialog.locator('[data-field-id="dose.targetDate"] dd'),
    ).toHaveText("12/10/2026");
    const footer = dialog.locator(":scope > .vaccination-record-footer");
    const recorder = footer.locator(".vaccination-record-recorder");
    const timestamp = footer.locator(".vaccination-record-timestamp");
    await expect(recorder).toHaveText(
      ar ? "بواسطة: مسجّل التطعيم" : "by: Vaccination recorder",
    );
    await expect(footer.locator("p")).toHaveCount(1);
    await expect(footer).toHaveText(
      ar
        ? "إضافة/تعديل: 17/10/2026 · 10:31 ص، بواسطة: مسجّل التطعيم."
        : "Added/updated: 17/10/2026 · 10:31, by: Vaccination recorder.",
    );
    await expect(timestamp.locator("time")).toHaveAttribute(
      "datetime",
      "2026-10-17T07:31:00Z",
    );
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      const recorded = page.getByRole("dialog");
      expect(
        await recorded
          .locator(".vaccination-record-details dl > div")
          .evaluateAll((fields) =>
            fields.every((field) => {
              const label = field.querySelector("dt")!.getBoundingClientRect();
              const value = field.querySelector("dd")!.getBoundingClientRect();
              return value.top >= label.bottom;
            }),
          ),
      ).toBe(true);
      expect(
        await recorded.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await expect(recorder).toBeVisible();
      await expect(timestamp).toBeVisible();
      await recorded.screenshot({
        path: test.info().outputPath(`recorded-clinic-${lang}-${width}.png`),
      });
    }
    await page.keyboard.press("Escape");
    await page.reload();
    await f.openClinical();
    await expect(panel.locator('tr[data-dose-id="six-a"]')).toHaveAttribute(
      "data-recorded",
      "true",
    );
    await expect(row.locator('td[data-column="location"]')).toHaveText(
      ar ? "داخل العيادة" : "Inside Clinic",
    );
    await expect(panel.locator('tr[data-dose-id="six-b"]')).toHaveAttribute(
      "data-current",
      "true",
    );
  });
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} outside vaccination registration requires a location and preserves separate clinic drafts`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.addInitScript(
      (theme) => localStorage.setItem("praxisrx-theme", theme),
      lang === "en" ? "dark" : "light",
    );
    const f = await fixture(page, lang),
      ar = lang === "ar";
    Object.assign(f.settings.clinicalMasterData.vaccinationSchedule.rows[1], {
      doseAmount: 5,
      doseUnit: "mg",
    });
    await f.openClinical();
    const row = page.locator('tr[data-dose-id="six-a"]');
    await row
      .getByRole("button", { name: ar ? "تسجيل" : "Register", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: ar ? "تسجيل التطعيم" : "Register Vaccination",
      exact: true,
    });
    const register = dialog.getByRole("button", {
      name: ar ? "تسجيل" : "Register",
      exact: true,
    });
    await register.click();
    expect(f.writes).toHaveLength(0);
    const clinic = dialog.getByRole("radio", {
      name: ar ? "تم أخذ التطعيم داخل العيادة" : "Taken Inside the Clinic",
      exact: true,
    });
    const outside = dialog.getByRole("radio", {
      name: ar ? "تم أخذ التطعيم خارج العيادة" : "Taken Outside the Clinic",
      exact: true,
    });
    await clinic.check();
    await dialog
      .getByLabel(
        ar ? "نوع التطعيم / الاسم التجاري" : "Vaccine Type / Trade Name",
        { exact: true },
      )
      .fill("Clinic draft");
    await dialog
      .getByLabel(ar ? "رقم التشغيلة" : "Lot Number", { exact: true })
      .fill("DRAFT-LOT");
    await dialog
      .getByLabel(ar ? "ملاحظات" : "Notes", { exact: true })
      .fill("Private clinic draft");
    await outside.check();
    await expect(
      dialog.getByLabel(ar ? "رقم التشغيلة" : "Lot Number", { exact: true }),
    ).toHaveCount(0);
    await clinic.check();
    await expect(
      dialog.getByLabel(ar ? "رقم التشغيلة" : "Lot Number", { exact: true }),
    ).toHaveValue("DRAFT-LOT");
    await outside.check();
    await dialog
      .getByRole("button", { name: ar ? "إغلاق" : "Close", exact: true })
      .click();
    await row
      .getByRole("button", { name: ar ? "تسجيل" : "Register", exact: true })
      .click();
    await expect(outside).toBeChecked();
    await register.click();
    await expect(dialog).toHaveCount(0);
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0].body).toMatchObject({
      mode: "history",
      history: {
        body: {
          scheduleDoseId: "six-a",
          answers: { administrationLocation: "outside" },
        },
      },
    });
    expect(f.writes[0].body.history.body.answers).toEqual({
      administrationLocation: "outside",
    });
    await expect(row).toHaveAttribute("data-recorded", "true");
    await expect(row.locator('td[data-column="location"]')).toHaveText(
      ar ? "خارج العيادة" : "Outside Clinic",
    );
    await row
      .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      ar ? "خارج العيادة" : "Outside Clinic",
    );
    await expect(
      page.getByRole("dialog").getByRole("heading", {
        name: ar ? "تطعيم ستة أسابيع أ" : "Six week A",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("dialog").getByRole("region", {
        name: ar ? "بيانات الإعطاء" : "Administration Details",
        exact: true,
      }),
    ).toHaveCount(0);
    const recordedDetails = page.getByRole("dialog");
    await expect(
      recordedDetails.getByText(ar ? "مسجّل" : "Recorded", { exact: true }),
    ).toHaveCount(0);
    await expect(
      recordedDetails.locator('[data-field-id="dose.site"] dd'),
    ).toHaveText("—");
    await expect(
      recordedDetails.locator('[data-field-id="dose.notes"] dd'),
    ).toHaveText("—");
    await expect(
      recordedDetails.locator('[data-field-id="dose.targetAge"] dd'),
    ).toHaveText(ar ? "42 يوم" : "42 days");
    await expect(
      recordedDetails.locator('[data-field-id="dose.targetDate"] dd'),
    ).toHaveText("12/10/2026");
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      const recorded = page.getByRole("dialog");
      expect(
        await recorded.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      const bounds = await recorded.boundingBox();
      expect(bounds).not.toBeNull();
      // Clip the fixed dialog directly: WebKit can stall while scrolling a
      // native dialog into view for an element screenshot after resizing.
      await page.screenshot({
        path: test.info().outputPath(`recorded-outside-${lang}-${width}.png`),
        clip: bounds!,
        animations: "disabled",
      });
    }
    await page.keyboard.press("Escape");
    await page.reload();
    await f.openClinical();
    await expect(row).toHaveAttribute("data-recorded", "true");
    await expect(row.locator('td[data-column="location"]')).toHaveText(
      ar ? "خارج العيادة" : "Outside Clinic",
    );
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} recorded vaccination preserves saved snapshot, custom fields and legacy records`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      ar = lang === "ar";
    const snapshot = {
      ...f.settings.clinicalMasterData.vaccinationSchedule.rows[1],
      targetAge: { years: 0, months: 3, days: 0 },
      site: ar ? "الفخذ الأيمن" : "Right thigh",
      notes: "Saved dose notes\nSecond dose note",
    };
    f.records.push(
      {
        id: "custom-vaccination",
        patientId: "p1",
        kind: "vaccination_administration",
        status: "saved",
        body: {
          scheduleDoseId: "six-a",
          scheduleDose: snapshot,
          fields: [
            ...f.settings.clinicalMasterData.vaccinationAdministrationFields,
            {
              id: "reviewed",
              nameAr: "تمت المراجعة",
              nameEn: "Reviewed",
              type: "checkbox",
            },
            {
              id: "source",
              nameAr: "المصدر",
              nameEn: "Source",
              type: "select",
              options: [
                {
                  id: "retained",
                  nameAr: "مصدر محفوظ",
                  nameEn: "Retained source",
                },
              ],
            },
            {
              id: "custom-notes",
              nameAr: "تفاصيل إضافية",
              nameEn: "Additional details",
              type: "textarea",
            },
          ],
          answers: {
            vaccineName: snapshot.nameAr,
            administrationLocation: "clinic",
            doseAmount: 0,
            doseUnit: "ml",
            administeredDate: "2026-09-03",
            reviewed: false,
            source: "retained",
            "custom-notes": "First line\n<script>retained text</script>",
          },
        },
      },
      {
        id: "legacy-vaccination",
        patientId: "p1",
        kind: "vaccination_administration",
        status: "saved",
        body: {
          scheduleDoseId: "birth",
          vaccineName: "Legacy retained vaccine",
          notes: "Retained legacy notes",
          doseUnit: "drop",
        },
      },
      {
        id: "legacy-field-vaccination",
        patientId: "p1",
        kind: "vaccination_history",
        status: "saved",
        body: {
          scheduleDoseId: "six-b",
          fields: [
            {
              id: "vaccineName",
              type: "text",
              nameAr: "التطعيم",
              nameEn: "Vaccine",
            },
          ],
          answers: { vaccineName: "Retained recorded name" },
        },
      },
    );
    f.settings.clinicalMasterData.vaccinationSchedule.rows[1].nameAr =
      "اسم لاحق";
    f.settings.clinicalMasterData.vaccinationSchedule.rows[1].nameEn =
      "Later renamed vaccine";
    Object.assign(f.settings.clinicalMasterData.vaccinationSchedule.rows[1], {
      targetAge: { years: 0, months: 6, days: 0 },
      site: "Later site",
      notes: "Later dose notes",
    });
    await f.openClinical();
    const trigger = page
      .locator('tr[data-dose-id="six-a"]')
      .getByRole("button", { name: ar ? "عرض" : "View", exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveAccessibleName(
      ar ? "التطعيم المسجّل" : "Recorded Vaccination",
    );
    await expect(dialog.locator(".modal-title-icon")).toBeVisible();
    await expect(dialog.locator(".modal-title-icon svg")).toBeVisible();
    await expect(
      dialog.getByRole("heading", {
        name: ar ? snapshot.nameAr : snapshot.nameEn,
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      dialog.getByText(ar ? "0 ملليلتر" : "0 ml", { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByText(ar ? "مسجّل" : "Recorded", { exact: true }),
    ).toHaveCount(0);
    await expect(dialog.locator('[data-field-id="dose.site"] dt')).toHaveText(
      ar ? "مكان الجرعة" : "Dose Site",
    );
    await expect(dialog.locator('[data-field-id="dose.site"] dd')).toHaveText(
      ar ? "الفخذ الأيمن" : "Right thigh",
    );
    await expect(dialog.locator('[data-field-id="dose.notes"] dt')).toHaveText(
      ar ? "ملاحظات الجرعة" : "Dose Notes",
    );
    await expect(dialog.locator('[data-field-id="dose.notes"] dd')).toHaveText(
      "Saved dose notes\nSecond dose note",
    );
    await expect(
      dialog.locator('[data-field-id="dose.targetAge"] dd'),
    ).toHaveText(ar ? "3 شهور" : "3 months");
    await expect(
      dialog.locator('[data-field-id="dose.targetDate"] dd'),
    ).toHaveText("30/11/2026");
    await expect(dialog).not.toContainText("Later site");
    await expect(dialog).not.toContainText("Later dose notes");
    await expect(
      dialog.locator('[data-field-id="administeredDate"] dd'),
    ).toHaveCount(0);
    await expect(dialog.locator('[data-field-id="reviewed"] dd')).toHaveText(
      ar ? "لا" : "No",
    );
    await expect(dialog.locator('[data-field-id="source"] dd')).toHaveText(
      ar ? "مصدر محفوظ" : "Retained source",
    );
    await expect(
      dialog.locator('[data-field-id="custom-notes"] dd'),
    ).toHaveText("First line\n<script>retained text</script>");
    await expect(dialog.locator("script,img")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await page
      .locator('tr[data-dose-id="birth"]')
      .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
      .click();
    await expect(dialog).toContainText("Legacy retained vaccine");
    await expect(dialog).toContainText("Retained legacy notes");
    await expect(dialog.locator(".vaccination-record-recorder bdi")).toHaveText(
      "—",
    );
    await expect(dialog.locator('[data-record-field="doseUnit"] p')).toHaveText(
      ar ? "نقطة" : "drop",
    );
    await expect(dialog.locator('[data-field-id="dose.site"] dd')).toHaveText(
      "—",
    );
    await expect(dialog.locator('[data-field-id="dose.notes"] dd')).toHaveText(
      "—",
    );
    await expect(
      dialog.locator('[data-field-id="dose.targetAge"] dd'),
    ).toHaveText(ar ? "عند الولادة" : "At Birth");
    await expect(
      dialog.locator('[data-field-id="dose.targetDate"] dd'),
    ).toHaveText("31/08/2026");
    await page.keyboard.press("Escape");
    await page
      .locator('tr[data-dose-id="six-b"]')
      .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
      .click();
    await expect(
      dialog.getByRole("heading", {
        name: "Retained recorded name",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      dialog.locator('[data-field-id="dose.targetDate"] dd'),
    ).toHaveText("12/10/2026");
    expect(f.writes).toHaveLength(0);
  });

test("failed confirmation retains the product and lot, and closing preserves a dose-specific draft", async ({
  page,
}) => {
  const f = await fixture(page, "en");
  await f.openClinical();
  const row = page.locator('tr[data-dose-id="six-a"]');
  await row.getByRole("button", { name: "Register", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("radio", { name: "Taken Inside the Clinic", exact: true })
    .check();
  await dialog
    .getByLabel("Vaccine Type / Trade Name", { exact: true })
    .fill("Retained brand");
  await dialog.getByLabel("Lot Number", { exact: true }).fill("Retained lot");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await row.getByRole("button", { name: "Register", exact: true }).click();
  await expect(dialog.getByLabel("Lot Number", { exact: true })).toHaveValue(
    "Retained lot",
  );
  f.failCombined(true);
  await dialog.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Vaccination changed");
  await expect(
    dialog.getByLabel("Vaccine Type / Trade Name", { exact: true }),
  ).toHaveValue("Retained brand");
  await expect(row).not.toHaveAttribute("data-recorded");
  f.failCombined(false);
  await dialog.getByRole("button", { name: "Register", exact: true }).click();
  await expect(row).toHaveAttribute("data-recorded", "true");
});

test("cancelling edits restores legacy ages without losing the editor", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await fixture(page, "en");
  const editor = page.getByRole("form", {
    name: "Vaccine Details",
    exact: true,
  });
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor.getByLabel("Years", { exact: true }).fill("3");
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(editor.getByLabel("Years", { exact: true })).toHaveValue("0");
  expect(errors).toEqual([]);
});

test("create-only schedule users append a dose without rewriting retained legacy ages", async ({
  page,
}) => {
  const f = await fixture(page, "en", true);
  const original = JSON.parse(
    JSON.stringify(f.settings.clinicalMasterData.vaccinationSchedule.rows),
  );
  const editor = page.locator(".vaccination-schedule-settings");
  const dose = editor.getByRole("form", {
    name: "Vaccine Details",
    exact: true,
  });
  await expect(
    dose.getByRole("button", { name: "Edit", exact: true }),
  ).toBeDisabled();
  await expect(
    dose.getByRole("button", { name: "Delete", exact: true }),
  ).toBeDisabled();
  await editor.getByRole("button", { name: "Add Dose", exact: true }).click();
  // Leave the first new vaccine incomplete, then save only the second one.
  await editor.getByRole("button", { name: "Add Dose", exact: true }).click();
  await editor
    .getByLabel("Arabic Vaccine Name", { exact: true })
    .fill("تطعيم جديد");
  await editor
    .getByLabel("English Vaccine Name", { exact: true })
    .fill("New Vaccine");
  await editor.getByLabel("Arabic Dose / Stage", { exact: true }).fill("أولى");
  await editor
    .getByLabel("English Dose / Stage", { exact: true })
    .fill("First");
  await dose.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(
    dose.getByLabel("English Vaccine Name", { exact: true }),
  ).toBeDisabled();
  expect(f.writes[0].body.value.vaccinationSchedule.rows).toHaveLength(
    original.length + 1,
  );
  expect(
    f.writes[0].body.value.vaccinationSchedule.rows.slice(0, original.length),
  ).toEqual(original);
  expect(
    f.writes[0].body.value.vaccinationSchedule.rows.at(-1).targetAge,
  ).toEqual({ years: 0, months: 0, days: 0 });
});

test("delete-only users remove a vaccine without edit permission", async ({
  page,
}) => {
  const f = await fixture(page, "en", false, true);
  const before = JSON.parse(JSON.stringify(f.settings.clinicalMasterData));
  const dose = page.getByRole("form", { name: "Vaccine Details", exact: true });
  await expect(
    dose.getByRole("button", { name: "Edit", exact: true }),
  ).toBeDisabled();
  await expect(
    dose.getByLabel("English Vaccine Name", { exact: true }),
  ).toBeDisabled();
  await expect(
    dose.getByRole("button", { name: "Delete", exact: true }),
  ).toBeEnabled();
  await dose.getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].body.value).toEqual({
    ...before,
    vaccinationSchedule: {
      ...before.vaccinationSchedule,
      rows: before.vaccinationSchedule.rows.slice(1),
    },
  });
});

for (const existingTable of [false, true])
  test(`an initial ${existingTable ? "default" : "missing"} schedule without rows can save its first vaccine independently`, async ({
    page,
  }) => {
    const f = await fixture(page, "en");
    if (existingTable) {
      f.settings.clinicalMasterData.vaccinationSchedule = {
        nameEn: "Default table",
        nameAr: "جدول",
      };
    } else {
      delete f.settings.clinicalMasterData.vaccinationSchedule;
    }
    f.settings._versions.clinicalMasterData = 0;
    await page.reload();
    await expect(
      page.getByRole("form", {
        name: "Schedule details",
        exact: true,
      }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Add Dose", exact: true }).click();
    const dose = page.getByRole("form", {
      name: "Vaccine Details",
      exact: true,
    });
    await dose.getByLabel("Arabic Vaccine Name", { exact: true }).fill("تطعيم");
    await dose
      .getByLabel("English Vaccine Name", { exact: true })
      .fill("First vaccine");
    await dose.getByLabel("Arabic Dose / Stage", { exact: true }).fill("أولى");
    await dose
      .getByLabel("English Dose / Stage", { exact: true })
      .fill("First");
    await dose.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].body.version).toBe(0);
    expect(f.settings.clinicalMasterData.vaccinationSchedule.nameEn).toBe(
      existingTable ? "Default table" : "",
    );
    expect(f.settings.clinicalMasterData.vaccinationSchedule.rows).toHaveLength(
      1,
    );
    await expect(
      dose.getByLabel("English Vaccine Name", { exact: true }),
    ).toBeDisabled();
  });

test("vaccination visit history and historical review panels are removed without changing retained records", async ({
  page,
}) => {
  const f = await fixture(page, "en");
  f.records.push({
    id: "old-disabled",
    patientId: "p1",
    visitId: "previous-visit",
    kind: "vaccination_administration",
    status: "saved",
    body: {
      scheduleDoseId: "disabled",
      vaccineName: "Saved disabled vaccine",
      vaccineType: "Original brand",
      lotNumber: "ORIGINAL-LOT",
    },
  });
  const retainedRecords = JSON.parse(JSON.stringify(f.records));
  await f.openClinical();
  const panel = page.locator("#clinical-tab-panel");
  await expect(
    panel.getByRole("region", {
      name: "Data from Previous Visits",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(panel.locator('tr[data-dose-id="disabled"]')).toHaveCount(0);
  await expect(
    panel.locator(".vaccination-legacy-recommendations"),
  ).toHaveCount(0);
  await expect(
    panel.getByText("Previous vaccination records to review", { exact: false }),
  ).toHaveCount(0);
  expect(f.records).toEqual(retainedRecords);
  expect(f.writes).toHaveLength(0);
});

test("latest vaccination summary waits for all history pages and hides its record on read failure", async ({
  page,
}) => {
  const f = await fixture(page, "en");
  f.settings.clinicalMasterData.vaccinationSchedule.rows =
    f.settings.clinicalMasterData.vaccinationSchedule.rows.filter((row: any) =>
      ["birth", "two"].includes(row.id),
    );
  let fail = false;
  let releasePage!: () => void;
  let pageRequested!: () => void;
  const pendingPage = new Promise<void>((resolve) => {
    releasePage = resolve;
  });
  const requested = new Promise<void>((resolve) => {
    pageRequested = resolve;
  });
  await page.route("**/api/v1/staff/records?**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (!query.get("kind")?.includes("vaccination")) return route.fallback();
    if (fail)
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: "unavailable",
            message: "Vaccination history unavailable",
          },
        },
      });
    const later = Number(query.get("offset") || 0) > 0;
    if (later) {
      pageRequested();
      await pendingPage;
    }
    return route.fulfill({
      headers: { "X-Has-More": String(!later), "X-Page-Limit": "1" },
      json: {
        data: later
          ? [
              {
                id: "given-two",
                kind: "vaccination_administration",
                status: "saved",
                createdAt: "2026-10-17T09:00:00Z",
                body: { scheduleDoseId: "two" },
              },
            ]
          : [
              {
                id: "old",
                kind: "vaccination_history",
                status: "saved",
                createdAt: "2026-10-16T09:00:00Z",
                body: { scheduleDoseId: "birth" },
              },
            ],
      },
    });
  });
  await f.openClinical(false);
  await requested;
  const summary = page.locator(".clinical-overview-vaccines");
  try {
    await expect(summary.locator(".clinical-summary-preview")).toHaveCount(0);
  } finally {
    releasePage();
  }
  await expect(summary.locator(".clinical-summary-preview")).toContainText(
    "Two month vaccine",
  );
  expect(f.writes).toHaveLength(0);
  fail = true;
  await page.reload();
  await f.openClinical();
  await expect(summary).toContainText("Vaccination history unavailable");
  await expect(summary.locator(".clinical-summary-preview")).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} vaccination printing filters recorded locations and resets the default on every opening`, async ({
    page,
  }) => {
    await page.setViewportSize({
      width: lang === "ar" ? 390 : 1440,
      height: 1000,
    });
    const f = await fixture(page, lang),
      ar = lang === "ar";
    f.records.push(
      {
        id: "clinic-birth",
        kind: "vaccination_administration",
        status: "saved",
        body: { scheduleDoseId: "birth", administrationLocation: "clinic" },
      },
      {
        id: "legacy-clinic",
        kind: "vaccination_administration",
        status: "saved",
        body: JSON.stringify({ scheduleDoseId: "six-a" }),
      },
      {
        id: "outside-dose",
        kind: "vaccination_history",
        status: "saved",
        body: {
          scheduleDoseId: "six-b",
          answers: { administrationLocation: "outside" },
        },
      },
    );
    await f.openClinical();
    await page.evaluate(() => {
      const open = window.open;
      window.open = (...args) => {
        const popup = open.apply(window, args);
        if (popup)
          popup.print = () => {
            popup.document.documentElement.dataset.printed = "true";
          };
        return popup;
      };
    });
    const trigger = page.getByRole("button", {
      name: ar ? "طباعة جدول التطعيمات" : "Print Vaccination Schedule",
      exact: true,
    });
    const dialog = page.getByRole("dialog");
    const clinicOnly = ar ? "داخل العيادة فقط" : "Inside Clinic Only";
    const outsideOnly = ar ? "خارج العيادة فقط" : "Outside Clinic Only";
    for (const [choice, expectedIds] of [
      [clinicOnly, ["birth", "six-a"]],
      [ar ? "الكل" : "All", ["birth", "six-a", "six-b", "two"]],
      [outsideOnly, ["six-b"]],
    ] as const) {
      await trigger.click();
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole("radio", { name: clinicOnly, exact: true }),
      ).toBeChecked();
      if (choice === clinicOnly) {
        expect(
          await dialog.evaluate(
            (element) => element.scrollWidth <= element.clientWidth + 1,
          ),
        ).toBe(true);
        await page.screenshot({
          path: test.info().outputPath("print-options.png"),
        });
      }
      expect(page.context().pages()).toHaveLength(1);
      await dialog.getByRole("radio", { name: choice, exact: true }).check();
      const opened = page.waitForEvent("popup");
      await dialog
        .getByRole("button", { name: ar ? "طباعة" : "Print", exact: true })
        .click();
      const popup = await opened;
      await expect(popup.locator("html")).toHaveAttribute(
        "data-printed",
        "true",
      );
      expect(
        await popup
          .locator("tbody tr")
          .evaluateAll((rows) =>
            rows.map((row) => row.getAttribute("data-dose-id")),
          ),
      ).toEqual(expectedIds);
      await expect(dialog).toHaveCount(0);
      await popup.close();
    }
    await trigger.click();
    await dialog.getByRole("radio", { name: outsideOnly, exact: true }).check();
    await dialog
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(page.context().pages()).toHaveLength(1);
    await trigger.click();
    await expect(
      dialog.getByRole("radio", { name: clinicOnly, exact: true }),
    ).toBeChecked();
    expect(f.writes).toHaveLength(0);
  });
}

test("vaccination printing prevents empty location selections", async ({
  page,
}) => {
  const f = await fixture(page, "en");
  f.records.push({
    id: "unknown-location",
    kind: "vaccination_history",
    status: "saved",
    body: { scheduleDoseId: "birth" },
  });
  await f.openClinical();
  await page
    .getByRole("button", { name: "Print Vaccination Schedule", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("status")).toContainText(
    "No vaccinations match this selection",
  );
  await expect(
    dialog.getByRole("button", { name: "Print", exact: true }),
  ).toBeDisabled();
  await dialog
    .getByRole("radio", { name: "Outside Clinic Only", exact: true })
    .check();
  await expect(
    dialog.getByRole("button", { name: "Print", exact: true }),
  ).toBeDisabled();
  await dialog.getByRole("radio", { name: "All", exact: true }).check();
  await expect(dialog.getByRole("status")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Print", exact: true }),
  ).toBeEnabled();
  expect(page.context().pages()).toHaveLength(1);
  expect(f.writes).toHaveLength(0);
});

test("vaccination printing handles blocked popups without changing records", async ({
  page,
}) => {
  const f = await fixture(page, "en");
  await f.openClinical();
  await page.evaluate(() => {
    window.open = () => null;
  });
  await page
    .getByRole("button", { name: "Print Vaccination Schedule", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "All", exact: true }).check();
  await dialog.getByRole("button", { name: "Print", exact: true }).click();
  await expect(page.locator('.toast.error[role="alert"]')).toContainText(
    "Allow pop-ups",
  );
  await expect(dialog).toBeVisible();
  expect(f.writes).toHaveLength(0);
});

test("vaccination printing requires record print permission", async ({
  page,
}) => {
  const f = await fixture(page, "en", false, false, false);
  await f.openClinical();
  await expect(page.locator(".vaccination-schedule-table")).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Print Vaccination Schedule",
      exact: true,
    }),
  ).toHaveCount(0);
  expect(f.writes).toHaveLength(0);
});

test("vaccination printing is unavailable for an empty schedule", async ({
  page,
}) => {
  const f = await fixture(page, "en");
  f.settings.clinicalMasterData.vaccinationSchedule.rows = [];
  await f.openClinical();
  await expect(
    page.getByRole("button", {
      name: "Print Vaccination Schedule",
      exact: true,
    }),
  ).toBeDisabled();
  expect(f.writes).toHaveLength(0);
});

test("vaccination printing waits for an in-flight catalog refresh", async ({
  page,
}) => {
  const f = await fixture(page, "en");
  await f.openClinical();
  const button = page.getByRole("button", {
    name: "Print Vaccination Schedule",
    exact: true,
  });
  await expect(button).toBeEnabled();
  let release!: () => void, started!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requested = new Promise<void>((resolve) => {
    started = resolve;
  });
  await page.route("**/api/v1/staff/clinical-master-data", async (route) => {
    started();
    await pending;
    return route.fallback();
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await requested;
  try {
    await expect(button).toBeDisabled();
  } finally {
    release();
  }
  await expect(button).toBeEnabled();
  expect(f.writes).toHaveLength(0);
});

test("schedule changes require reviewing a selected dose again while keeping the draft", async ({
  page,
}) => {
  const f = await fixture(page, "en");
  await f.openClinical();
  const row = page.locator('tr[data-dose-id="six-a"]');
  await row.getByRole("button", { name: "Register", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("radio", { name: "Taken Inside the Clinic", exact: true })
    .check();
  await dialog
    .getByLabel("Vaccine Type / Trade Name", { exact: true })
    .fill("Retained brand");
  f.settings._versions.clinicalMasterData++;
  f.settings.clinicalMasterData.vaccinationSchedule.rows[1].nameEn =
    "Reviewed new vaccine name";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(dialog.getByRole("alert")).toContainText("The schedule changed");
  await expect(
    dialog.getByRole("button", { name: "Register", exact: true }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await row.getByRole("button", { name: "Register", exact: true }).click();
  await expect(dialog).toContainText("Reviewed new vaccine name");
  await expect(
    dialog.getByLabel("Vaccine Type / Trade Name", { exact: true }),
  ).toHaveValue("Retained brand");
  expect(f.writes).toHaveLength(0);
});

test("missing birth date leaves ages unmatched while explicit administration remains available", async ({
  page,
}) => {
  const f = await fixture(page, "en");
  f.patient.dob = "";
  await f.openClinical();
  await expect(
    page.locator(".clinical-overview-vaccines .clinical-summary-preview"),
  ).toContainText("No vaccinations have been recorded");
  const panel = page.locator("#clinical-tab-panel");
  await expect(panel).toContainText("Age matching is unavailable");
  await expect(panel.locator("tr[data-current]")).toHaveCount(0);
  await expect(panel.locator('tr[data-dose-id="six-a"] button')).toBeEnabled();
});

test("vaccination history scans every page and a failed read never enables confirmation", async ({
  page,
}) => {
  const f = await fixture(page, "en");
  let fail = false;
  const offsets: number[] = [];
  await page.route("**/api/v1/staff/records?**", async (route) => {
    const url = new URL(route.request().url());
    if (!url.searchParams.get("kind")?.includes("vaccination_administration"))
      return route.fallback();
    if (fail)
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: "unavailable",
            message: "Vaccination history unavailable",
          },
        },
      });
    const offset = Number(url.searchParams.get("offset") || 0);
    offsets.push(offset);
    return route.fulfill({
      headers: { "X-Has-More": String(offset === 0), "X-Page-Limit": "1" },
      json: {
        data:
          offset === 0
            ? [
                {
                  id: "old",
                  status: "saved",
                  kind: "vaccination_history",
                  body: { vaccineName: "Unlinked historical vaccine" },
                },
              ]
            : [
                {
                  id: "saved-dose",
                  patientId: "p1",
                  visitId: "older-visit",
                  status: "saved",
                  kind: "vaccination_administration",
                  body: {
                    scheduleDoseId: "six-a",
                    vaccineType: "Previous product",
                    lotNumber: "OLD",
                  },
                },
              ],
      },
    });
  });
  await f.openClinical();
  await expect(page.locator('tr[data-dose-id="six-a"]')).toHaveAttribute(
    "data-recorded",
    "true",
  );
  expect(offsets).toContain(1);
  await expect(
    page.locator(
      ".vaccination-patient-schedule .vaccination-legacy-recommendations",
    ),
  ).toHaveCount(0);
  await expect(
    page
      .locator('tr[data-dose-id="six-a"]')
      .getByRole("button", { name: "View", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", {
      name: "Print Vaccination Schedule",
      exact: true,
    }),
  ).toBeEnabled();
  fail = true;
  await page.reload();
  await f.openClinical();
  await expect(
    page
      .locator(".vaccination-patient-schedule")
      .getByText("Vaccination history unavailable", { exact: true }),
  ).toBeVisible();
  await expect(page.locator('tr[data-dose-id="six-b"] button')).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "Print Vaccination Schedule",
      exact: true,
    }),
  ).toBeDisabled();
});

for (const width of [390, 1440])
  test(`schedule and confirmation fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const f = await fixture(page, "ar");
    Object.assign(f.settings.clinicalMasterData.vaccinationSchedule.rows[1], {
      doseAmount: 5,
      doseUnit: "mg",
      notes:
        "ملاحظات الجرعة الأولى\n" +
        "تفاصيل مسجلة ضمن جدول التطعيمات. ".repeat(3),
    });
    await expect(page.locator(".vaccination-schedule-settings")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await f.openClinical();
    await expect(page.locator('tr[data-dose-id="six-a"]')).toHaveAttribute(
      "data-current",
      "true",
    );
    expect(
      await page
        .locator(".vaccination-schedule-table button")
        .evaluateAll((buttons) =>
          buttons.every((button) =>
            Array.from(button.childNodes).every((node) => {
              if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim())
                return true;
              const range = document.createRange();
              range.selectNodeContents(node);
              return range.getClientRects().length === 1;
            }),
          ),
        ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`vaccination-schedule-${width}.png`),
      fullPage: true,
    });
    await page.locator('tr[data-dose-id="six-a"] button').click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`vaccination-confirm-${width}.png`),
      fullPage: true,
    });
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("radio", { name: "تم أخذ التطعيم داخل العيادة", exact: true })
      .check();
    await expect(
      dialog.getByLabel("نوع التطعيم / الاسم التجاري", { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByLabel("رقم التشغيلة", { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByLabel("ملاحظات", { exact: true })).toBeVisible();
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await dialog.screenshot({
      path: test
        .info()
        .outputPath(`vaccination-clinic-registration-${width}.png`),
    });
  });
