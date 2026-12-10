import { test, expect } from "@playwright/test";
import {
  child,
  guardianWorkspaceFixture,
} from "./helpers/guardian-workspace-fixture";

test.use({ serviceWorkers: "block" });

const visit = {
  id: "sections-visit",
  patientId: child.id,
  patientName: child.name,
  bookingOrder: 5,
  visitType: "consultation",
  priority: "normal",
  status: "post_consultation",
  arrivedAt: "2026-10-12T08:00:00Z",
  visitDate: "2026-10-12",
};
const record = (id: string, kind: string, body: object) => ({
  id,
  patientId: child.id,
  visitId: visit.id,
  kind,
  status: "saved",
  version: 1,
  createdAt: "2026-10-12T08:10:00Z",
  body: JSON.stringify(body),
});

test.describe("on a phone", () => {
  test.use({
    viewport: { width: 375, height: 760 },
    screen: { width: 375, height: 760 },
    hasTouch: true,
    isMobile: true,
  });
  test("a long patient name keeps whole words, with the visit tags below it", async ({
    page,
  }) => {
    const name = "يوسف أحمد محمد عبد الرحمن";
    await guardianWorkspaceFixture(page, { lang: "ar" });
    await page.route("**/api/v1/guardian/visits?**", (route) =>
      route.fulfill({ json: { data: [{ ...visit, patientName: name }] } }),
    );
    await page.goto("/guardian/visits");
    await expect(page.locator("html")).toHaveAttribute("data-device", "phone");
    // Each detail is its own tile on a phone.
    await expect(
      page.locator(".patient-visit-details tr").first().locator("td"),
    ).toHaveCount(1);
    await page.getByRole("button", { name: /^تفاصيل زيارة / }).click();
    const summary = page.getByRole("region", { name: "ملخص الزيارة" });
    const box = async (selector: string) =>
      (await summary.locator(selector).first().boundingBox())!;
    const heading = await box("h2");
    const tags = await box(".guardian-booking-tags");
    expect(heading.height).toBeLessThan(40);
    expect(tags.y).toBeGreaterThanOrEqual(heading.y + heading.height);
    const back = (await page.locator(".guardian-visit-back").boundingBox())!;
    expect(back.height).toBeGreaterThanOrEqual(44);
    expect(back.y + back.height).toBeLessThan((await summary.boundingBox())!.y);
  });
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} guardian visit summary aligns its back button, patient name and badges`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await guardianWorkspaceFixture(page, { lang });
    await page.route("**/api/v1/guardian/visits?**", (route) =>
      route.fulfill({ json: { data: [visit] } }),
    );
    await page.goto("/guardian/visits");
    await page
      .getByRole("button", { name: ar ? /^تفاصيل زيارة / : /^Visit Details / })
      .click();

    const summary = page.getByRole("region", {
      name: ar ? "ملخص الزيارة" : "Visit Summary",
    });
    await expect(
      summary.getByRole("heading", { name: child.name }),
    ).toBeVisible();
    await expect(summary.locator(".guardian-booking-tag")).toHaveText(
      ar
        ? ["2026/10/12", "كشف", "عادية"]
        : ["12/10/2026", "Consultation", "Normal"],
    );
    const back = page.getByRole("button", {
      name: ar ? "كل الزيارات" : "All Visits",
      exact: true,
    });
    await expect(back).toBeVisible();
    const viewport = page.viewportSize()!;
    for (const width of [viewport.width, 390]) {
      await page.setViewportSize({ ...viewport, width });
      const layout = await summary.evaluate(async (card) => {
        await document.fonts.ready;
        return {
          summaryCard: card.getBoundingClientRect().toJSON(),
          backButton: card
            .closest(".guardian-visit-details-header")!
            .querySelector(".guardian-visit-back")!
            .getBoundingClientRect()
            .toJSON(),
          name: card.querySelector("h2")!.getBoundingClientRect().toJSON(),
          badges: card
            .querySelector(".guardian-booking-tags")!
            .getBoundingClientRect()
            .toJSON(),
          tags: [...card.querySelectorAll(".guardian-booking-tag")].map(
            (tag) => ({
              date: tag.classList.contains("guardian-visit-date"),
              rect: tag.getBoundingClientRect().toJSON(),
            }),
          ),
        };
      });
      const { name, badges, tags, summaryCard, backButton } = layout;
      if (width === 390) {
        // A phone stacks the back button, the name and the badges.
        expect(backButton.bottom).toBeLessThan(summaryCard.top);
        expect(name.bottom).toBeLessThanOrEqual(badges.top);
        expect(ar ? tags[0].rect.right : tags[0].rect.left).toBeCloseTo(
          ar ? name.right : name.left,
          0,
        );
        continue;
      }
      const date = tags[0].rect;
      expect(tags[0].date).toBe(true);
      const last = tags[tags.length - 1].rect;
      const centerDifference =
        name.y + name.height / 2 - badges.y - badges.height / 2;
      expect(Math.abs(centerDifference)).toBeLessThan(1);
      if (ar) expect(badges.right).toBeLessThan(name.left);
      else expect(name.right).toBeLessThan(badges.left);
      // Reading order: date, then visit type, then priority; the run ends
      // at the card's far edge.
      for (let i = 1; i < tags.length; i++) {
        if (tags[i].rect.top !== tags[i - 1].rect.top) continue;
        if (ar) expect(tags[i].rect.right).toBeLessThan(tags[i - 1].rect.left);
        else expect(tags[i].rect.left).toBeGreaterThan(tags[i - 1].rect.right);
      }
      expect(date.width).toBeGreaterThan(0);
      expect(ar ? last.left : last.right).toBeCloseTo(
        ar ? badges.left : badges.right,
        0,
      );
      const cardCenter = summaryCard.top + summaryCard.height / 2;
      const backCenter = backButton.top + backButton.height / 2;
      expect(Math.abs(cardCenter - backCenter)).toBeLessThan(1);
      if (ar) expect(backButton.left).toBeGreaterThan(summaryCard.right);
      else expect(backButton.right).toBeLessThan(summaryCard.left);
    }
    await back.click();
    await expect(summary).toBeHidden();
    await expect(
      page.getByRole("button", {
        name: ar ? /^تفاصيل زيارة / : /^Visit Details /,
      }),
    ).toBeVisible();
  });

  test(`${lang} guardian visit details show prescription, requested tests, vaccination and follow-up in order`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const testReads: string[] = [];
    const visitRecordKinds: string[] = [];
    let submittedResult = "";
    let revision = "";
    const report = { id: "report", name: "report.pdf" };
    let attachments: (typeof report)[] = [];
    await guardianWorkspaceFixture(page, { lang });
    await page.route("**/api/v1/guardian/visits?**", (route) =>
      route.fulfill({ json: { data: [visit] } }),
    );
    await page.route("**/api/v1/guardian/records?**", (route) => {
      const kinds = new URL(route.request().url()).searchParams.get("kind");
      if (kinds) visitRecordKinds.push(kinds);
      return route.fulfill({
        json: {
          data: [
            record("vac", "vaccination", {
              vaccineName: "Sentinel Vaccine",
              doseAmount: 1,
              doseUnit: "ml",
              administeredDate: "2026-10-12",
            }),
            record("scheduled-vac", "vaccination_administration", {
              scheduleDose: {
                nameAr: "لقاح تجريبي",
                nameEn: "Scheduled Vaccine",
                doseAr: "الجرعة الأولى",
                doseEn: "First Dose",
                doseAmount: 0.5,
                doseUnit: "ml",
                targetAge: { months: 2 },
              },
              fields: [],
              answers: {
                administeredAt: "2026-10-11T22:00:00Z",
                vaccineType: "Scheduled Brand",
                lotNumber: "SCHEDULED-LOT",
              },
            }),
            record("past-vac", "vaccination_history", {
              fields: [],
              answers: {
                vaccineName: "Previously Received Vaccine",
                administrationLocation: "outside",
              },
            }),
            record("outside-legacy", "vaccination", {
              vaccineName: "Outside Legacy Vaccine",
              administrationLocation: "outside",
            }),
            record("rx", "prescription", {
              medicines: [
                {
                  name: "Sentinel Syrup",
                  amount: 5,
                  unit: "ml",
                  schedule: "daily",
                },
                { name: "Second Medicine", dose: "One dose" },
              ],
              instructions: "Sentinel instructions",
            }),
            record("fu", "followup", {
              type: "Sentinel follow-up",
              targetDate: "2026-10-20",
            }),
          ],
        },
      });
    });
    await page.route("**/api/v1/guardian/test-orders?**", (route) => {
      const url = new URL(route.request().url());
      testReads.push(url.search);
      const requested = url.searchParams.get("requested") === "1";
      route.fulfill({
        json: {
          data: requested
            ? [
                {
                  id: "cbc",
                  patientId: visit.patientId,
                  visitId: visit.id,
                  name: "Sentinel CBC",
                  category: "laboratory",
                  instructions: "Sentinel test notes",
                  status: "ordered",
                  guardianResultSubmitted: !!revision,
                  guardianResultRevision: revision,
                  guardianReportedResult: submittedResult,
                  guardianResultAttachments: attachments,
                  createdAt: "2026-10-12T08:12:00Z",
                },
                {
                  id: "esr",
                  patientId: visit.patientId,
                  name: "Sentinel ESR",
                  status: "ordered",
                },
              ]
            : [],
        },
      });
    });
    await page.route(
      "**/api/v1/guardian/test-orders/cbc/submission-files",
      (route) => {
        expect(route.request().method()).toBe("POST");
        return route.fulfill({ json: { data: report } });
      },
    );
    await page.route(
      "**/api/v1/guardian/test-orders/cbc/submit-result",
      (route) => {
        expect(route.request().method()).toBe("POST");
        const input = route.request().postDataJSON();
        expect(input.revision).toBe(revision);
        submittedResult = input.result;
        revision = revision ? "second" : "first";
        attachments = input.attachmentIds.includes(report.id) ? [report] : [];
        return route.fulfill({
          json: {
            data: {
              submitted: true,
              revision,
              guardianResultAttachments: attachments,
            },
          },
        });
      },
    );
    await page.goto("/guardian/visits");
    await page
      .getByRole("button", { name: ar ? /^تفاصيل زيارة / : /^Visit Details / })
      .click();

    const vaccinationTitle = ar ? "التطعيم" : "Vaccinations";
    await expect(page.locator(".guardian-visit-section-title")).toHaveText([
      ar ? "الروشتة" : "Prescription",
      ar ? "خطة العلاج" : "Treatment Plan",
      ar ? "الفحوصات المطلوبة" : "Requested Tests",
      vaccinationTitle,
      ar ? "المتابعة" : "Follow-up",
    ]);
    const section = (name: string) =>
      page.locator(".guardian-visit-section").filter({
        has: page.locator(".guardian-visit-section-title", { hasText: name }),
      });
    const vaccination = section(vaccinationTitle);
    await expect(
      vaccination.getByRole("heading", { name: "Sentinel Vaccine" }),
    ).toBeVisible();
    await expect(
      vaccination.getByRole("heading", {
        name: ar ? "لقاح تجريبي" : "Scheduled Vaccine",
      }),
    ).toBeVisible();
    await expect(
      vaccination.locator(
        '[data-record-kind="vaccination_administration"] > header',
      ),
    ).toHaveCount(0);
    await expect(
      vaccination.locator(".guardian-visit-records > article"),
    ).toHaveCount(2);
    expect(visitRecordKinds).toContain(
      "vaccination,vaccination_administration,prescription,treatment_plan,followup",
    );
    await expect(
      vaccination.getByText(ar ? "2023/07/02" : "02/07/2023"),
    ).toHaveCount(0);
    const scheduled = vaccination.locator(
      '[data-record-kind="vaccination_administration"]',
    );
    await expect(
      scheduled.locator(".vaccination-record-section-title"),
    ).toHaveText(
      ar
        ? ["بيانات الجرعة", "بيانات الإعطاء"]
        : ["Dose Details", "Administration Details"],
    );
    const scheduledDose = scheduled.getByRole("region", {
      name: ar ? "بيانات الجرعة" : "Dose Details",
    });
    await expect(scheduledDose.locator("dt")).toHaveText(
      ar
        ? ["التطعيم", "الجرعة", "العمر المستهدف"]
        : ["Vaccine", "Dose", "Target Age"],
    );
    const scheduledAdministration = scheduled.getByRole("region", {
      name: ar ? "بيانات الإعطاء" : "Administration Details",
    });
    await expect(scheduledAdministration.locator("dt")).toHaveText(
      ar ? ["نوع التطعيم", "رقم التشغيلة"] : ["Vaccine Type", "Lot Number"],
    );
    await expect(scheduledAdministration.locator("dd")).toHaveText([
      "Scheduled Brand",
      "SCHEDULED-LOT",
    ]);
    await expect(
      vaccination.getByText(ar ? "2026/10/12" : "12/10/2026", { exact: true }),
    ).toHaveCount(0);
    await expect(
      vaccination.locator('[data-field-id="dose.administeredDate"]'),
    ).toHaveCount(0);
    const prescription = section(ar ? "الروشتة" : "Prescription");
    const medicines = prescription.getByRole("region", {
      name: ar ? "أدوية الروشتة" : "Prescription Medicines",
    });
    await expect(medicines).toHaveCSS("border-top-style", "solid");
    await expect(medicines).toHaveCSS("border-top-left-radius", "10px");
    const table = medicines.getByRole("table");
    await expect(
      table.getByRole("cell", { name: "Sentinel Syrup" }),
    ).toBeVisible();
    await expect(
      table.getByRole("cell", { name: "Second Medicine" }),
    ).toHaveCSS("padding", "14px 16px");
    const [firstRow, secondRow] = await table
      .locator("tbody tr")
      .evaluateAll((rows) =>
        rows.map((row) => getComputedStyle(row).backgroundColor),
      );
    expect(secondRow).not.toBe(firstRow);
    await expect(prescription.getByText("Sentinel instructions")).toBeVisible();
    // Requested tests have their own section instead of repeating inside it.
    await expect(prescription.getByText("Sentinel CBC")).toHaveCount(0);
    const requested = section(ar ? "الفحوصات المطلوبة" : "Requested Tests");
    const cbc = requested
      .locator("details")
      .filter({ hasText: "Sentinel CBC" });
    const esr = requested
      .locator("details")
      .filter({ hasText: "Sentinel ESR" });
    await expect(
      cbc.getByRole("heading", { name: "Sentinel CBC", exact: true }),
    ).toBeVisible();
    await expect(
      requested.getByText("Sentinel test notes", { exact: true }),
    ).toBeVisible();
    await expect(
      cbc.getByText(ar ? "في انتظار النتيجة" : "Awaiting Result"),
    ).toBeVisible();
    await expect(
      requested.getByRole("button", {
        name: ar ? "إدخال النتيجة" : "Enter Result",
      }),
    ).toHaveCount(0);
    const result = cbc.getByRole("textbox", {
      name: ar ? "النتيجة" : "Result",
    });
    await expect(result).toBeHidden();
    await cbc.locator("summary").click();
    await esr.locator("summary").click();
    await expect(result).toBeVisible();
    await expect(esr.getByRole("textbox")).toBeVisible();
    await esr.locator("summary").click();
    await expect(esr.getByRole("textbox")).toBeHidden();
    await result.fill("Synthetic result");
    await cbc.getByLabel(ar ? "المرفقات" : "Attachments").setInputFiles({
      name: report.name,
      mimeType: "application/pdf",
      buffer: Buffer.from("mock report"),
    });
    const save = cbc.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    });
    await save.click();
    await expect(cbc.getByText(report.name)).toBeVisible();
    expect(submittedResult).toBe("Synthetic result");
    await expect(
      requested.getByText(
        ar ? "أُرسلت النتيجة للعيادة" : "Result Sent to the Clinic",
      ),
    ).toBeVisible();
    await cbc
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await expect(result).toHaveValue("Synthetic result");
    await result.fill("Updated result");
    await cbc
      .getByRole("button", { name: ar ? "حذف المرفق" : "Delete Attachment" })
      .click();
    await save.click();
    await expect(
      cbc.getByText("Updated result", { exact: true }),
    ).toBeVisible();
    await expect(cbc.getByText(report.name)).toHaveCount(0);
    await page.reload();
    await page
      .getByRole("button", { name: ar ? /^تفاصيل زيارة / : /^Visit Details / })
      .click();
    await cbc.locator("summary").click();
    await expect(
      cbc.getByText("Updated result", { exact: true }),
    ).toBeVisible();
    const followup = section(ar ? "المتابعة" : "Follow-up");
    await expect(followup.getByText("Sentinel follow-up")).toBeVisible();
    await expect(followup.locator('[data-record-field="notes"]')).toHaveCount(
      0,
    );
    await expect(followup.locator(".record-body")).toHaveCSS(
      "margin-block-start",
      "0px",
    );
    const innerFrame = (card: ReturnType<typeof section>) =>
      card.locator(".guardian-visit-records > *");
    const frameStyle = (card: ReturnType<typeof section>) =>
      innerFrame(card)
        .first()
        .evaluate((frame) => {
          const { border, borderRadius, padding } = getComputedStyle(frame);
          return { border, borderRadius, padding };
        });
    const vaccinationFrame = await frameStyle(vaccination);
    for (const card of [prescription, requested, followup])
      expect(await frameStyle(card)).toEqual(vaccinationFrame);
    expect(testReads.some((query) => query.includes("requested=1"))).toBe(true);
    await expect(
      page.locator(".guardian-visit-section-title", {
        hasText: ar
          ? /سجلات طبية أخرى|رسوم الزيارة|نتائج الفحوصات/
          : /Other Medical Records|Visit Charges|Test Results/,
      }),
    ).toHaveCount(0);
  });

  test(`${lang} guardian requested tests show test names without a test label prefix`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await guardianWorkspaceFixture(page, { lang });
    await page.route("**/api/v1/guardian/visits?**", (route) =>
      route.fulfill({ json: { data: [visit] } }),
    );
    await page.route("**/api/v1/guardian/test-orders?**", (route) => {
      const requested =
        new URL(route.request().url()).searchParams.get("requested") === "1";
      return route.fulfill({
        json: {
          data: requested
            ? [
                {
                  id: "crp",
                  patientId: visit.patientId,
                  visitId: visit.id,
                  name: "Sentinel CRP",
                  category: "laboratory",
                  instructions: "Sentinel resulted notes",
                  status: "resulted",
                  result: { text: "CRP normal" },
                  createdAt: "2026-10-12T08:11:00Z",
                },
                {
                  id: "esr",
                  patientId: visit.patientId,
                  visitId: visit.id,
                  name: "Sentinel ESR",
                  category: "laboratory",
                  instructions: "Sentinel pending notes",
                  status: "ordered",
                  createdAt: "2026-10-12T08:12:00Z",
                },
                {
                  id: "cbc",
                  patientId: visit.patientId,
                  visitId: visit.id,
                  name: "Sentinel CBC",
                  category: "laboratory",
                  instructions: "Sentinel submitted notes",
                  status: "ordered",
                  guardianResultSubmitted: true,
                  guardianResultRevision: "rev-1",
                  guardianReportedResult: "Guardian submitted result",
                  guardianResultAttachments: [],
                  createdAt: "2026-10-12T08:13:00Z",
                },
              ]
            : [],
        },
      });
    });
    await page.goto("/guardian/visits");
    await page
      .getByRole("button", { name: ar ? /^تفاصيل زيارة / : /^Visit Details / })
      .click();

    const requested = page.locator(".guardian-visit-section").filter({
      has: page.locator(".guardian-visit-section-title", {
        hasText: ar ? "الفحوصات المطلوبة" : "Requested Tests",
      }),
    });
    for (const name of ["Sentinel CRP", "Sentinel ESR", "Sentinel CBC"]) {
      const card = requested.locator("details").filter({ hasText: name });
      await expect(
        card.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
    }
    await expect(requested).not.toContainText(ar ? "الفحص:" : "Test:");
    expect(
      await requested
        .locator(".external-result-category")
        .evaluateAll((nodes) =>
          nodes.map((node) => getComputedStyle(node, "::before").content),
        ),
    ).toEqual(['"·"', '"·"']);
    const crp = requested
      .locator("details")
      .filter({ hasText: "Sentinel CRP" });
    await crp.locator("summary").click();
    await expect(crp.getByText("CRP normal", { exact: true })).toBeVisible();
  });
}
