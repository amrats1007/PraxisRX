import { test, expect } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const)
  test(`${lang} new patient validation is announced only by a toast that names the problem`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
    const f = await registrationDesignFixture(page, {
      lang,
      patientOnly: true,
    });
    const ar = lang === "ar";
    await page
      .locator(".reception-heading-actions")
      .getByRole("button", {
        name: ar ? "مريض جديد" : "New Patient",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.locator('[name="name"]').fill("Synthetic validation patient");
    await dialog.locator('input[name="gender"][value="male"]').check();
    const phone = dialog.locator('[name="phone"]');
    await phone.fill("456456");
    const save = dialog.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    });
    const alerts = dialog.getByRole("alert");

    await save.click();
    await expect(alerts).toHaveCount(1);
    await expect(alerts).toHaveClass(/\btoast\b/);
    await expect(alerts).toHaveText(
      ar ? "«السنوات»: هذا الحقل مطلوب." : "Years: This field is required.",
    );
    await expect(dialog.locator(".registration-feedback")).toHaveCount(0);
    await expect(dialog.locator('[name="ageYears"]')).toBeFocused();

    await dialog.locator('[name="ageYears"]').fill("5");
    await save.click();
    await expect(alerts).toHaveCount(1);
    await expect(alerts).toHaveText(
      ar
        ? "«الهاتف»: أدخل رقم هاتف من 8 إلى 15 رقمًا، ويمكن أن يبدأ بعلامة +."
        : "Phone: Enter a phone number of 8 to 15 digits; it may start with +.",
    );
    await expect(phone).toBeFocused();
    await expect(dialog.locator(".registration-feedback")).toHaveCount(0);
    expect(
      f.mutations.filter((write: { path?: string }) =>
        String(write.path || "").includes("/staff/patients"),
      ),
    ).toHaveLength(0);
  });
