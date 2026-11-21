import { expect, test } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

for (const lang of ["ar", "en"] as const)
  for (const entry of ["patient-only", "bound"] as const)
    test(`${lang} ${entry} Clear empties repeated drafts inside the same open dialog`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
      const f = await registrationDesignFixture(page, {
        lang,
        patientOnly: entry === "patient-only",
        extraPermissions: ["*"],
      });
      if (entry === "patient-only")
        await page
          .locator(".reception-heading-actions")
          .getByRole("button", {
            name: ar ? "مريض جديد" : "New Patient",
            exact: true,
          })
          .click();
      else {
        const search = page.locator(".reception-patient-search");
        await search.getByRole("combobox").fill("Nour");
        await search
          .getByRole("option")
          .filter({ hasText: f.patient.name })
          .click();
      }
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const originalDialog = (await dialog.elementHandle())!;
      const clear = dialog.getByRole("button", {
        name: ar ? "تفريغ" : "Clear",
        exact: true,
      });
      for (let attempt = 0; attempt < 2; attempt++) {
        const field =
          entry === "patient-only"
            ? dialog.locator('[name="name"]')
            : dialog.getByLabel(ar ? "ملاحظة للطبيب" : "Note to Doctor", {
                exact: true,
              });
        await field.fill(`Synthetic draft ${attempt + 1}`);
        await clear.click();
        await expect(field).toHaveValue("");
        expect(await originalDialog.evaluate((node) => node.isConnected)).toBe(
          true,
        );
        await expect(dialog).toBeVisible();
        await expect(dialog).toHaveAttribute("open", "");
        if (entry === "bound")
          await expect(
            dialog.locator(".reception-registration-identity"),
          ).toContainText(f.patient.name);
      }
      expect(f.mutations).toEqual([]);
    });
