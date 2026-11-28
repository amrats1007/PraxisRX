import { expect, test } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} registered national ID warns before saving and editing it clears the rejection`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await registrationDesignFixture(page, { lang, patientOnly: true });
    await page.route(
      "**/api/v1/staff/patients/national-id-check",
      async (route) => {
        const used =
          route.request().postDataJSON().nationalId === "32305010112347";
        await route.fulfill(
          used
            ? {
                status: 409,
                json: {
                  error: {
                    code: "duplicate_national_id",
                    message: ar
                      ? "الرقم القومي مسجل لمريض آخر."
                      : "National ID is already registered to another patient.",
                  },
                },
              }
            : { json: { data: { available: true } } },
        );
      },
    );
    let saves = 0;
    await page.route("**/api/v1/staff/patients", async (route) => {
      saves++;
      await route.fulfill({
        json: {
          data: {
            ...route.request().postDataJSON(),
            id: "new-synthetic-child",
            version: 1,
          },
        },
      });
    });
    await page
      .getByRole("button", {
        name: ar ? "مريض جديد" : "New Patient",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.locator('input[name="name"]').fill("Synthetic new child");
    await dialog.locator('input[data-phone-name="phone"]').fill("01099999999");
    const national = dialog.getByLabel(ar ? "الرقم القومى" : "National ID", {
      exact: true,
    });
    await national.fill("٣٢٣٠٥٠١٠١١٢٣٤٧");
    await expect(national).toHaveAttribute("aria-invalid", "true");
    const identityAlert = dialog.locator(
      '.patient-national-id-field [role="alert"]',
    );
    await expect(identityAlert).toHaveCount(0);
    await expect
      .poll(() =>
        national.evaluate((input: HTMLInputElement) => input.validationMessage),
      )
      .toContain(ar ? "مسجل لمريض آخر" : "registered to another patient");
    const save = dialog.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    });
    await save.click();
    await expect(dialog).toBeVisible();
    expect(saves).toBe(0);
    await national.fill("32305010112357");
    await expect(national).not.toHaveAttribute("aria-invalid", "true");
    await expect(identityAlert).toHaveCount(0);
    await expect(national).toHaveJSProperty("validationMessage", "");
    await save.click();
    await expect(dialog).toHaveCount(0);
    expect(saves).toBe(1);
  });
}
