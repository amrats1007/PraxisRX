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

for (const lang of ["ar", "en"] as const) {
  test(`${lang} guardian visit details group vaccination, prescription, requested tests and follow-up`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const testReads: string[] = [];
    await guardianWorkspaceFixture(page, { lang });
    await page.route("**/api/v1/guardian/visits?**", (route) =>
      route.fulfill({ json: { data: [visit] } }),
    );
    await page.route("**/api/v1/guardian/records?**", (route) =>
      route.fulfill({
        json: {
          data: [
            record("vac", "vaccination", {
              vaccineName: "Sentinel Vaccine",
              doseAmount: 1,
              doseUnit: "ml",
            }),
            record("rx", "prescription", {
              medicines: [
                { name: "Sentinel Syrup", amount: 5, unit: "ml", schedule: "daily" },
              ],
              instructions: "Sentinel instructions",
            }),
            record("fu", "followup", {
              type: "Sentinel follow-up",
              targetDate: "2026-10-20",
            }),
          ],
        },
      }),
    );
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
                  visitId: visit.id,
                  name: "Sentinel CBC",
                  category: "laboratory",
                  status: "ordered",
                  createdAt: "2026-10-12T08:12:00Z",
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

    const section = (name: string) =>
      page.locator(".guardian-visit-section").filter({
        has: page.locator(".guardian-visit-section-title", { hasText: name }),
      });
    await expect(
      section(ar ? "التطعيمات" : "Vaccinations").getByText("Sentinel Vaccine"),
    ).toBeVisible();
    const prescription = section(ar ? "الروشتة" : "Prescription");
    await expect(prescription.getByText("Sentinel Syrup")).toBeVisible();
    // Requested tests have their own section instead of repeating inside it.
    await expect(prescription.getByText("Sentinel CBC")).toHaveCount(0);
    const requested = section(ar ? "الفحوصات المطلوبة" : "Requested Tests");
    await expect(requested.getByText("Sentinel CBC")).toBeVisible();
    await expect(
      requested.getByText(ar ? "في انتظار النتيجة" : "Awaiting Result"),
    ).toBeVisible();
    await expect(
      section(ar ? "المتابعة" : "Follow-up").getByText("Sentinel follow-up"),
    ).toBeVisible();
    expect(testReads.some((query) => query.includes("requested=1"))).toBe(true);
    await expect(
      page.locator(".guardian-visit-section-title", {
        hasText: ar
          ? /سجلات طبية أخرى|رسوم الزيارة|نتائج الفحوصات/
          : /Other Medical Records|Visit Charges|Test Results/,
      }),
    ).toHaveCount(0);
  });
}
