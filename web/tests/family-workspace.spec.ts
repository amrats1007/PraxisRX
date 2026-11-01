import { test, expect } from "@playwright/test";
import {
  child,
  guardianWorkspaceFixture,
} from "./helpers/guardian-workspace-fixture";

test.use({ serviceWorkers: "block" });

test("Back restores an empty records patient selection", async ({ page }) => {
  const patientsLoaded = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/guardian/children" &&
      response.request().method() === "GET",
  );
  await guardianWorkspaceFixture(page, { path: "/guardian/records" });
  await patientsLoaded;
  const patient = page.getByLabel("Patient", { exact: true });
  await expect(patient).toHaveValue("");
  await page
    .locator(".sidebar nav")
    .getByRole("button", { name: "Medical records", exact: true })
    .click();
  await patient.selectOption(child.id);
  await expect(patient).toHaveValue(child.id);
  await page.goBack();
  await expect(patient).toHaveValue("");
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
      else if (path === "chat")
        data = [
          {
            id: "preview-thread",
            patientId: child.id,
            title: lang === "ar" ? "متابعة الرعاية" : "Care follow-up",
            createdAt: "2026-10-11T10:00:00Z",
          },
        ];
      else if (path === "chat/preview-thread/messages")
        data = [
          {
            id: "preview-message",
            actorId: "synthetic-staff",
            body:
              lang === "ar"
                ? "مرحبًا، يمكنكم متابعة تعليمات الزيارة من السجل الطبي."
                : "Hello, you can review your visit instructions in the medical records.",
            createdAt: "2026-10-11T10:00:00Z",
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
      "chat",
      "profile",
    ]) {
      await page.goto(`/guardian/${area}`);
      await expect(page.locator(".family-workspace")).toBeVisible();
      if (["appointments", "records", "documents", "finance"].includes(area)) {
        await page
          .getByLabel(lang === "ar" ? "المريض" : "Patient", { exact: true })
          .selectOption(child.id);
      }
      if (area === "chat") await page.locator(".thread").first().click();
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

test("family home opens issued documents for the chosen patient", async ({
  page,
}) => {
  await guardianWorkspaceFixture(page);
  await page
    .getByRole("button", { name: `Documents for ${child.name}`, exact: true })
    .click();
  await expect(page).toHaveURL(/\/guardian\/documents$/);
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
  await page
    .getByRole("button", {
      name: `Medical records for ${child.name}`,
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
