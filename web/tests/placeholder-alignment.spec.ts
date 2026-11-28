import { expect, test, type Locator } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";
import { expectFieldHints } from "./helpers/field-hint-checks";

test.use({ serviceWorkers: "block" });

async function side(control: Locator) {
  return control.evaluate((element) => {
    const style = getComputedStyle(element);
    if (style.textAlign === "start")
      return style.direction === "rtl" ? "right" : "left";
    if (style.textAlign === "end")
      return style.direction === "rtl" ? "left" : "right";
    return style.textAlign;
  });
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} registration placeholders follow their language while typed phone numbers stay LTR`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await registrationDesignFixture(page, { lang, permissions: ["*"] });
    await page
      .locator(".reception-patient-search")
      .getByRole("button", {
        name: ar ? "مريض جديد" : "New Patient",
        exact: true,
      })
      .click();
    const dialog = page.locator("#reception-registration-dialog");
    await expectFieldHints(page.locator("body"));
    const phone = dialog.locator('input[data-phone-name="phone"]');
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const name of ["name", "phone", "address"])
        await expect
          .poll(() =>
            side(
              dialog.locator(
                `input[name="${name}"]:not([type="hidden"]), input[data-phone-name="${name}"]`,
              ),
            ),
          )
          .toBe(ar ? "right" : "left");
    }
    await phone.fill("01012345678");
    await expect(phone).toHaveValue("01012345678");
    await expect(phone).toHaveCSS("direction", "ltr");
    await expect.poll(() => side(phone)).toBe("left");
    await phone.clear();
    await expect.poll(() => side(phone)).toBe(ar ? "right" : "left");
    const birthDate = dialog.getByLabel(
      ar ? "تاريخ الميلاد" : "Date of Birth",
      { exact: true },
    );
    await expect(birthDate).toHaveValue("");
    await expect(birthDate).toHaveAttribute(
      "placeholder",
      ar ? "YYYY/MM/DD" : "DD/MM/YYYY",
    );
    await expect(birthDate).toHaveAttribute("dir", "ltr");
    await page.screenshot({
      path: test.info().outputPath(`registration-placeholder-${lang}-390.png`),
    });
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
    });
    await page.screenshot({
      path: test
        .info()
        .outputPath(`registration-placeholder-${lang}-390-dark.png`),
    });
  });

test("dynamic placeholders follow text across languages without changing value direction or focus", async ({
  page,
}) => {
  await registrationDesignFixture(page, { lang: "ar", permissions: ["*"] });
  await page.evaluate(() => {
    const host = document.createElement("section");
    host.id = "placeholder-review";
    host.dir = "rtl";
    const email = document.createElement("input");
    email.type = "email";
    email.placeholder = "name@example.com";
    email.id = "placeholder-email";
    const count = document.createElement("input");
    count.type = "number";
    count.lang = "en";
    count.placeholder = "بلا حد";
    count.id = "placeholder-count";
    const note = document.createElement("textarea");
    note.placeholder = "… 123 Enter a note";
    note.id = "placeholder-note";
    host.append(email, count, note);
    document.body.append(host);
  });
  const email = page.locator("#placeholder-email"),
    count = page.locator("#placeholder-count"),
    note = page.locator("#placeholder-note");
  await expect.poll(() => side(email)).toBe("left");
  await expect.poll(() => side(count)).toBe("right");
  await expect.poll(() => side(note)).toBe("left");
  await note.focus();
  await note.evaluate((element) =>
    element.setAttribute("placeholder", "… 123 أضف ملاحظة"),
  );
  await expect.poll(() => side(note)).toBe("right");
  await expect(note).toBeFocused();
  await count.fill("12");
  await expect(count).toHaveValue("12");
  await expect(count).toHaveCSS("direction", "ltr");
  await expect.poll(() => side(count)).toBe("left");
  await count.clear();
  await expect.poll(() => side(count)).toBe("right");
});
