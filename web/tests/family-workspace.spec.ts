import { test, expect } from "@playwright/test";
import {
  child,
  guardianWorkspaceFixture,
} from "./helpers/guardian-workspace-fixture";

test.use({ serviceWorkers: "block" });

test("records open only from a patient's button and Change Patient returns to the patients page", async ({
  page,
}) => {
  await guardianWorkspaceFixture(page, { path: "/guardian/records" });
  await expect(
    page.getByRole("heading", { name: "No Patient Selected", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Patient", { exact: true })).toHaveCount(0);
  await expect(page.locator(".guardian-selection-empty button")).toHaveCount(0);
  await page
    .locator(".sidebar nav")
    .getByRole("button", { name: "Patients", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: `Medical Records for ${child.name}`,
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/guardian\/records$/);
  await expect(page.locator(".guardian-patient-summary")).toContainText(
    child.name,
  );
  await page
    .getByRole("button", { name: "Change Patient", exact: true })
    .click();
  await expect(page).toHaveURL(/\/guardian\/children$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/guardian\/records$/);
  await expect(page.locator(".guardian-patient-summary")).toContainText(
    child.name,
  );
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} family pages reflow at phone tablet and desktop widths`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(180000);
    await guardianWorkspaceFixture(page, { lang, twoChildren: true });
    await page.route("**/api/v1/guardian/**", async (route) => {
      const path = new URL(route.request().url()).pathname.replace(
        "/api/v1/guardian/",
        "",
      );
      let data: unknown;
      if (path === "profile")
        data = {
          id: "synthetic-guardian",
          name: "Synthetic Guardian",
          username: "family.preview",
          phone: "+201000000001",
          address: "Synthetic address",
          version: 1,
        };
      else if (path === "records")
        data = [
          {
            id: "preview-note",
            patientId: child.id,
            kind: "note",
            status: "saved",
            version: 2,
            createdAt: "2026-10-11T10:00:00Z",
            body: {
              diagnosis:
                lang === "ar"
                  ? "متابعة دورية — بيانات اصطناعية"
                  : "Routine follow-up — synthetic data",
              instructions:
                lang === "ar"
                  ? "تعليمات العناية المسجلة في العيادة."
                  : "Care instructions recorded by the clinic.",
            },
          },
        ];
      else if (path === "print-artifacts")
        data = [
          {
            id: "preview-pdf",
            patientId: child.id,
            recordId: "preview-note",
            recordVersion: 2,
            templateVersion: 3,
            createdAt: "2026-10-11T10:00:00Z",
          },
        ];
      else if (path === "test-orders")
        data = [
          {
            id: "preview-test",
            patientId: child.id,
            name: lang === "ar" ? "فحص اصطناعي" : "Synthetic test",
            status: "resulted",
            result: {
              text:
                lang === "ar"
                  ? "نتيجة مسجلة للمعاينة."
                  : "Recorded result for preview.",
            },
          },
        ];
      else return route.fallback();
      return route.fulfill({ json: { data } });
    });
    for (const area of [
      "home",
      "children",
      "appointments",
      "records",
      "documents",
      "finance",
      "profile",
    ]) {
      await page.goto(`/guardian/${area === "records" ? "children" : area}`);
      await expect(page.locator(".family-workspace")).toBeVisible();
      if (area === "records") {
        await page
          .locator(".guardian-children .guardian-child-card", {
            hasText: child.name,
          })
          .locator(".guardian-child-actions button.primary")
          .click();
        await expect(page.locator(".guardian-patient-summary")).toBeVisible();
      } else if (["appointments", "documents", "finance"].includes(area)) {
        await page
          .getByLabel(lang === "ar" ? "المريض" : "Patient", { exact: true })
          .selectOption(child.id);
      }
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.screenshot({
          path: testInfo.outputPath(`${lang}-${area}-${width}.png`),
          fullPage: true,
          animations: "disabled",
        });
        await expect
          .poll(
            () =>
              page.evaluate(
                () =>
                  document.documentElement.scrollWidth <= window.innerWidth + 1,
              ),
            { message: `${lang} ${area} at ${width}px must fit the viewport` },
          )
          .toBe(true);
      }
      await page.evaluate(() => {
        document.documentElement.dataset.theme = "dark";
      });
      await page.screenshot({
        path: testInfo.outputPath(`${lang}-${area}-dark.png`),
        fullPage: true,
        animations: "disabled",
      });
      await page.evaluate(() => {
        document.documentElement.dataset.theme = "light";
      });
    }
  });
}

test("family documents page can be scoped to the chosen patient", async ({
  page,
}) => {
  await guardianWorkspaceFixture(page, { path: "/guardian/documents" });
  await page.getByLabel("Patient", { exact: true }).selectOption(child.id);
  await expect(page.getByLabel("Patient", { exact: true })).toHaveValue(
    child.id,
  );
});

test("family test results preserve zero values and display structured fields without JSON", async ({
  page,
}) => {
  await guardianWorkspaceFixture(page);
  await page.route("**/api/v1/guardian/test-orders?*", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "structured-result",
            patientId: child.id,
            name: "Synthetic CRP",
            status: "resulted",
            result: {
              value: 0,
              unit: "mg/L",
              referenceRange: "0–5",
              comment: "Synthetic structured result",
            },
          },
        ],
      },
    }),
  );
  await page.goto("/guardian/children");
  await page
    .getByRole("button", {
      name: `Medical Records for ${child.name}`,
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: "Tests", exact: true }).click();
  const result = page.getByRole("region", { name: "Result", exact: true });
  await expect(result.getByText("Value", { exact: true })).toBeVisible();
  await expect(result.getByText("0", { exact: true })).toBeVisible();
  await expect(result.getByText("mg/L", { exact: true })).toBeVisible();
  await expect(
    result.getByText("Synthetic structured result", { exact: true }),
  ).toBeVisible();
  await expect(result).not.toContainText('"value":');
});
