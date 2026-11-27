import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} visit edit saves visit details and payment method together at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 });
      const ar = lang === "ar";
      const f = await receptionFixture(page, { permissions: ["*"], lang });
      let current = {
        ...f.day().rows[0],
        version: 7,
        source: "Custom clinic source",
        notes: "Saved visit notes",
        paymentMode: "later",
      };
      f.setDay({ ...f.day(), rows: [current] });
      await page.route("**/api/v1/public/clinic", (route) =>
        route.fulfill({
          json: {
            data: {
              clinic: { nameAr: "عيادة تجريبية", nameEn: "Test clinic" },
              visitTypes: [
                {
                  id: "exam",
                  nameAr: "كشف",
                  nameEn: "Examination",
                  enabled: true,
                },
                {
                  id: "followup",
                  nameAr: "متابعة",
                  nameEn: "Follow-Up",
                  enabled: true,
                },
              ],
              policies: [],
            },
          },
        }),
      );
      await page.route(
        "**/api/v1/staff/reception/visits/v1/preparation",
        (route) => route.fulfill({ json: { data: { visit: current } } }),
      );
      const writes: { body: any; key: string | undefined }[] = [];
      await page.route(
        "**/api/v1/staff/visits/v1/registration",
        async (route) => {
          const body = route.request().postDataJSON();
          writes.push({
            body,
            key: route.request().headers()["idempotency-key"],
          });
          if (writes.length === 1)
            return route.fulfill({
              status: 400,
              json: {
                error: {
                  code: "invalid_input",
                  message: "Synthetic save rejection",
                },
              },
            });
          current = { ...current, ...body, version: 8 };
          f.setDay({ ...f.day(), rows: [current] });
          await route.fulfill({ json: { data: current } });
        },
      );
      await page.reload();
      const open = async () => {
        const row = page.locator(".reception-queue-panel tbody tr").first();
        await row.locator("details.reception-action-menu > summary").click();
        const menu = page.locator(".reception-action-menu-items");
        await expect(
          menu.getByRole("button", {
            name: ar ? "طريقة الدفع" : "Payment Method",
            exact: true,
          }),
        ).toHaveCount(0);
        await expect(
          menu.getByRole("button", {
            name: ar ? "ملف المريض" : "Patient File",
            exact: true,
          }),
        ).toHaveCount(0);
        await menu
          .getByRole("button", {
            name: ar ? "تعديل الزيارة" : "Edit Visit",
            exact: true,
          })
          .click();
        return page.getByRole("dialog", {
          name: ar ? "تعديل الزيارة" : "Edit Visit",
          exact: true,
        });
      };
      let dialog = await open();
      const controls = dialog.locator("input,select,textarea");
      await expect(controls).toHaveCount(6);
      expect(
        await controls.evaluateAll((elements) =>
          elements.map((el) => el.getAttribute("name")),
        ),
      ).toEqual([
        "visitType",
        "priority",
        "source",
        "paymentMode",
        "notes",
        "doctorNote",
      ]);
      for (const control of await controls.all())
        await expect(control).toBeDisabled();
      await expect(
        dialog.locator("details,[data-readiness],.reception-dialog-identity"),
      ).toHaveCount(0);
      await expect(dialog.locator("[name=source]")).toHaveValue(
        "Custom clinic source",
      );
      await expect(dialog.locator("[name=notes]")).toHaveValue(
        "Saved visit notes",
      );
      await expect(
        dialog.locator(".reception-preparation-footer"),
      ).toBeInViewport();
      await dialog.screenshot({
        path: test.info().outputPath(`visit-view-${lang}-${width}.png`),
      });
      await expect(
        dialog.getByRole("button", {
          name: ar ? "إلغاء" : "Cancel",
          exact: true,
        }),
      ).toHaveCount(0);
      await dialog.locator(".modal-close").click();
      await expect(dialog).toHaveCount(0);
      expect(writes).toHaveLength(0);

      dialog = await open();
      await dialog
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
        .click();
      const paymentMethod = dialog.getByRole("combobox", {
        name: ar ? "طريقة الدفع" : "Payment Method",
        exact: true,
      });
      await paymentMethod.selectOption("transfer");
      const paymentOption = dialog.getByRole("combobox", {
        name: ar ? "وسيلة الدفع" : "Payment Option",
        exact: true,
      });
      await expect(paymentOption).toHaveValue("");
      const methodBox = (await paymentMethod.boundingBox())!;
      const optionBox = (await paymentOption.boundingBox())!;
      expect(Math.abs(methodBox.y - optionBox.y)).toBeLessThanOrEqual(2);
      if (ar) expect(optionBox.x + optionBox.width).toBeLessThan(methodBox.x);
      else expect(methodBox.x + methodBox.width).toBeLessThan(optionBox.x);
      await paymentOption.selectOption("instapay");
      await dialog.screenshot({
        path: test.info().outputPath(`visit-payment-${lang}-${width}.png`),
      });
      await dialog.locator("[name=paymentMode]").selectOption("cash");
      await dialog.locator("[name=notes]").fill("Cancelled visit draft");
      await dialog
        .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
        .click();
      await expect(dialog.locator("[name=notes]")).toHaveValue(
        "Saved visit notes",
      );
      await expect(dialog.locator("[name=paymentMode]")).toHaveValue("later");
      await expect(dialog.locator("[name=transferType]")).toHaveCount(0);
      expect(writes).toHaveLength(0);
      await dialog
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
        .click();
      await dialog.locator("[name=visitType]").selectOption("followup");
      await dialog.locator("[name=priority]").selectOption("urgent");
      await dialog.locator("[name=source]").selectOption("phone");
      await dialog.locator("[name=paymentMode]").selectOption("cash");
      await dialog.locator("[name=notes]").fill("Updated visit notes");
      await expect(dialog).toContainText(current.patientName);
      expect(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
      await dialog.screenshot({
        path: test.info().outputPath(`visit-edit-${lang}-${width}.png`),
      });
      const save = dialog.getByRole("button", {
        name: ar ? "حفظ" : "Save",
        exact: true,
      });
      await expect(save).toBeInViewport();
      await save.click();
      await expect(dialog.getByRole("alert")).toHaveText(
        "Synthetic save rejection",
      );
      await expect(dialog.locator("[name=notes]")).toHaveValue(
        "Updated visit notes",
      );
      await expect(dialog.locator("[name=source]")).toHaveValue("phone");
      await expect(dialog.locator("[name=paymentMode]")).toHaveValue("cash");
      await expect(dialog.locator("[name=transferType]")).toHaveCount(0);
      await save.click();
      await expect(dialog).toHaveCount(0);
      expect(writes).toHaveLength(2);
      for (const write of writes) {
        expect(write.key).toBeTruthy();
        expect(write.body).toEqual({
          version: 7,
          visitType: "followup",
          priority: "urgent",
          source: "phone",
          notes: "Updated visit notes",
          doctorNote: "",
          paymentMode: "cash",
          reason: ar ? "تعديل بيانات الزيارة" : "Visit details updated",
        });
      }
      expect(f.mutations).toEqual([]);
      expect(f.requests.some((path) => /\/staff\/patients\//.test(path))).toBe(
        false,
      );
      dialog = await open();
      await expect(dialog.locator("[name=visitType]")).toHaveValue("followup");
      await expect(dialog.locator("[name=priority]")).toHaveValue("urgent");
      await expect(dialog.locator("[name=source]")).toHaveValue("phone");
      await expect(dialog.locator("[name=notes]")).toHaveValue(
        "Updated visit notes",
      );
      await expect(dialog.locator("[name=paymentMode]")).toHaveValue("cash");
      await expect(dialog.locator("[name=transferType]")).toHaveCount(0);
      for (const control of await dialog.locator("input,select,textarea").all())
        await expect(control).toBeDisabled();
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} visit edit shows a visit type disabled after booking`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await receptionFixture(page, { permissions: ["*"], lang });
    const current = {
      ...f.day().rows[0],
      visitType: "3a572d2d-8ccd-449f-ad28-71861d19b5a3",
      visitTypeNameAr: "متابعة موقوفة",
      visitTypeNameEn: "Retired follow-up",
    };
    f.setDay({ ...f.day(), rows: [current] });
    await page.route(
      "**/api/v1/staff/reception/visits/v1/preparation",
      (route) => route.fulfill({ json: { data: { visit: current } } }),
    );
    await page.reload();
    const row = page.locator(".reception-queue-panel tbody tr").first();
    await row.locator("details.reception-action-menu > summary").click();
    await page
      .locator(".reception-action-menu-items")
      .getByRole("button", {
        name: ar ? "تعديل الزيارة" : "Edit Visit",
        exact: true,
      })
      .click();
    const type = page
      .getByRole("dialog", {
        name: ar ? "تعديل الزيارة" : "Edit Visit",
        exact: true,
      })
      .locator("[name=visitType]");
    await expect(type).toHaveValue("3a572d2d-8ccd-449f-ad28-71861d19b5a3");
    await expect(type.locator("option:checked")).toHaveText(
      ar ? "متابعة موقوفة" : "Retired follow-up",
    );
    await expect(type.locator('option:not([value=""])')).toHaveText(
      ar ? ["كشف", "متابعة موقوفة"] : ["Examination", "Retired follow-up"],
    );
  });
