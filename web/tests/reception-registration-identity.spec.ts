import { expect, test } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

for (const width of [1280, 390]) {
  test(`duplicate review expands without moving save actions and preserves national ID confirmation at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await registrationDesignFixture(page, {
      lang: "ar",
      patientOnly: true,
      extraPermissions: ["patients.read"],
    });
    const writes: { body: any; key?: string }[] = [];
    await page.route("**/api/v1/staff/patients", (route) => {
      const req = route.request(),
        body = req.postDataJSON();
      writes.push({ body, key: req.headers()["idempotency-key"] });
      return body.duplicateConfirmed
        ? route.fulfill({
            json: { data: { ...body, id: "created-after-review", version: 1 } },
          })
        : route.fulfill({
            status: 409,
            json: {
              error: {
                code: "possible_duplicate",
                message: "يوجد سجل محتمل التكرار.",
                details: {
                  matches: [
                    {
                      id: "existing-child",
                      patientNumber: "2046",
                      nationalId: "32305010112347",
                      name: "سجل محتمل مطابق",
                      dob: "2023-05-01",
                      gender: "female",
                      phone: "01011111111",
                      address: "عنوان اصطناعي",
                      contacts: [
                        {
                          name: "جهة اتصال تجريبية",
                          relationship: "الأم",
                          phone: "01022222222",
                        },
                      ],
                    },
                    {
                      id: "another-child",
                      patientNumber: "2047",
                      name: "سجل آخر محتمل",
                      dob: "2022-02-14",
                      gender: "male",
                      phone: "01011111111",
                    },
                  ],
                },
              },
            },
          });
    });
    await page.getByRole("button", { name: "مريض جديد", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("الاسم", { exact: true }).fill("طفل جديد للاختبار");
    const nationalId = dialog.getByLabel("الرقم القومى", { exact: true });
    const name = dialog.getByLabel("الاسم", { exact: true });
    expect(
      await nationalId.evaluate(
        (el) =>
          el.compareDocumentPosition(
            el.form?.querySelector('[name="name"]') ||
              document.querySelector(
                '#registration-new-patient-fields [name="name"]',
              )!,
          ) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBeTruthy();
    expect((await nationalId.boundingBox())!.y).toBeLessThan(
      (await name.boundingBox())!.y,
    );
    await expect(nationalId).not.toHaveAttribute("required");
    await nationalId.fill("٣٢٣٠٥٠١٠١١٢٣٤٧");
    await expect(dialog.locator('input[name="dob"]')).toHaveValue("2023-05-01");
    await expect(
      dialog.getByRole("radio", { name: "أنثى", exact: true }),
    ).toBeChecked();
    await dialog.getByLabel("الهاتف", { exact: true }).fill("01011111111");
    const save = dialog.getByRole("button", { name: "حفظ", exact: true });
    const actions = dialog.locator(".registration-footer-actions button");
    const initialPositions = await actions.evaluateAll((buttons) =>
      buttons.map((button) => {
        const { x, y } = button.getBoundingClientRect();
        return { x, y };
      }),
    );
    const expectStableActions = async () => {
      const positions = await actions.evaluateAll((buttons) =>
        buttons.map((button) => {
          const { x, y } = button.getBoundingClientRect();
          return { x, y };
        }),
      );
      expect(positions).toHaveLength(initialPositions.length);
      for (const [index, position] of positions.entries()) {
        expect(Math.abs(position.x - initialPositions[index].x)).toBeLessThan(
          2,
        );
        expect(Math.abs(position.y - initialPositions[index].y)).toBeLessThan(
          2,
        );
      }
    };
    await save.click();
    const notice = dialog.locator(".patient-duplicate-notice");
    await expect(
      notice.getByText("يوجد سجل محتمل التكرار.", { exact: true }),
    ).toBeVisible();
    await expect(
      notice.getByText("سجل محتمل مطابق", { exact: true }),
    ).toBeHidden();
    const toggle = notice.getByRole("button", {
      name: "يوجد سجل محتمل التكرار.",
      exact: true,
    });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expectStableActions();
    await dialog.screenshot({
      path: test.info().outputPath("duplicate-collapsed.png"),
    });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const record = notice.locator(".patient-duplicate-record").first();
    await expect(record.locator(".patient-national-id-badge")).toContainText(
      "32305010112347",
    );
    await expect(
      record.getByText("سجل محتمل مطابق", { exact: true }),
    ).toBeVisible();
    for (const [field, value] of Object.entries({
      file: "2046",
      dob: "01/05/2023",
      gender: "أنثى",
      phone: "01011111111",
      address: "عنوان اصطناعي",
    })) {
      await expect(
        record.locator(`.patient-search-result-detail[data-field="${field}"]`),
      ).toContainText(value);
    }
    await expect(
      record.getByText("جهة اتصال تجريبية", { exact: true }),
    ).toBeVisible();
    await expect(notice.locator(".patient-duplicate-record")).toHaveCount(2);
    await expectStableActions();
    expect(
      await notice.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    expect(writes).toHaveLength(1);
    await dialog.screenshot({
      path: test.info().outputPath("duplicate-review.png"),
    });
    await toggle.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(record).toBeHidden();
    await expectStableActions();
    await save.click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(2);
    expect(writes[1].body).toMatchObject({
      nationalId: "32305010112347",
      dob: "2023-05-01",
      gender: "female",
      duplicateConfirmed: true,
    });
    expect(writes[1].key).not.toBe(writes[0].key);
  });
}

test("combined registration keeps a long duplicate list scrollable and supports reduced motion and keyboard disclosure", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await registrationDesignFixture(page, { lang: "en" });
  let writes = 0;
  await page.route("**/api/v1/staff/patients", (route) => {
    writes++;
    return route.fulfill({
      status: 409,
      json: {
        error: {
          code: "possible_duplicate",
          details: {
            matches: Array.from({ length: 20 }, (_, index) => ({
              id: `duplicate-${index}`,
              patientNumber: `${3000 + index}`,
              name: `Synthetic matching patient ${index + 1}`,
              dob: "2023-05-01",
              gender: "female",
              phone: "01011111111",
              address: "Synthetic matching address",
            })),
          },
        },
      },
    });
  });
  await page
    .locator(".reception-patient-search")
    .getByRole("combobox")
    .fill("Unmatched synthetic patient");
  await page
    .getByRole("option")
    .filter({ hasText: "Register new patient" })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .locator('input[name="name"]')
    .fill("Synthetic duplicate registration");
  await dialog.locator('input[name="nationalId"]').fill("32305010112347");
  await dialog.locator('input[name="phone"]').fill("01011111111");
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  const initialPosition = await save.boundingBox();
  await save.click();
  const notice = dialog.locator(".patient-duplicate-notice");
  const toggle = notice.getByRole("button", {
    name: "A possible duplicate record exists.",
    exact: true,
  });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.focus();
  await toggle.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const records = notice.locator(".patient-duplicate-records");
  await expect(records).toBeVisible();
  expect(
    await records.evaluate(
      (element) => element.scrollHeight > element.clientHeight,
    ),
  ).toBe(true);
  await records.locator("li").last().scrollIntoViewIfNeeded();
  await expect(
    records.getByText("Synthetic matching patient 20", { exact: true }),
  ).toBeVisible();
  const finalPosition = await save.boundingBox();
  expect(Math.abs(finalPosition!.x - initialPosition!.x)).toBeLessThan(2);
  expect(Math.abs(finalPosition!.y - initialPosition!.y)).toBeLessThan(2);
  await expect(save).toBeInViewport();
  expect(writes).toBe(1);
  await dialog.screenshot({
    path: test.info().outputPath("combined-duplicate-review.png"),
  });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toBe(1);
});

test("duplicate warning without patient-read access reveals no records and still permits the second save", async ({
  page,
}) => {
  await registrationDesignFixture(page, { lang: "en", patientOnly: true });
  const writes: any[] = [];
  await page.route("**/api/v1/staff/patients", (route) => {
    const body = route.request().postDataJSON();
    writes.push(body);
    return body.duplicateConfirmed
      ? route.fulfill({
          json: { data: { ...body, id: "limited-created", version: 1 } },
        })
      : route.fulfill({
          status: 409,
          json: {
            error: {
              code: "possible_duplicate",
              details: {
                matches: [
                  { id: "private-record", name: "Private patient details" },
                ],
              },
            },
          },
        });
  });
  await page.getByRole("button", { name: "New patient", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .locator('input[name="name"]')
    .fill("Synthetic limited registration");
  await dialog.locator('input[name="nationalId"]').fill("32305010112347");
  await dialog.locator('input[name="phone"]').fill("01011111111");
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  await save.click();
  const notice = dialog.locator(".patient-duplicate-notice");
  await expect(notice.getByRole("alert")).toHaveText(
    "A possible duplicate record exists.",
  );
  await expect(notice.getByRole("button")).toHaveCount(0);
  await expect(notice.getByText("Private patient details")).toHaveCount(0);
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1].duplicateConfirmed).toBe(true);
});

test("visit fee follows visit type and priority including an explicitly free urgent visit", async ({
  page,
}) => {
  await registrationDesignFixture(page, { lang: "ar" });
  await page.route("**/api/v1/public/clinic", (route) =>
    route.fulfill({
      json: {
        data: {
          clinic: { nameAr: "عيادة اختبار" },
          visitTypes: [
            {
              id: "exam",
              nameAr: "كشف",
              nameEn: "Examination",
              enabled: true,
              priceMinor: 25000,
              urgentPriceMinor: 35000,
            },
            {
              id: "follow",
              nameAr: "متابعة",
              nameEn: "Follow-up",
              enabled: true,
              priceMinor: 10000,
              urgentPriceMinor: 0,
            },
          ],
          policies: [],
        },
      },
    }),
  );
  await page.reload();
  await page
    .getByRole("button", { name: "تسجيل/حجز زيارة", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: "البحث عن المريض", exact: true })
    .fill("Nour");
  await dialog.getByRole("listbox").getByRole("option").first().click();
  const fee = dialog.getByRole("status", { name: "سعر الكشف", exact: true });
  await expect(fee).toContainText("250");
  await dialog.getByLabel("الأولوية", { exact: true }).selectOption("urgent");
  await expect(fee).toContainText("350");
  await dialog
    .getByLabel("نوع الزيارة", { exact: true })
    .selectOption("follow");
  await expect(fee).toContainText("0.00");
  await dialog.getByLabel("الأولوية", { exact: true }).selectOption("normal");
  await expect(fee).toContainText("100");
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const payment = dialog.getByLabel("طريقة الدفع", { exact: true });
    await payment.selectOption("transfer");
    await dialog
      .getByLabel("نوع التحويل", { exact: true })
      .selectOption("wallet");
    const priceBox = await fee.boundingBox();
    const paymentBox = await payment.locator("..").boundingBox();
    const transferBox = await dialog
      .getByLabel("نوع التحويل", { exact: true })
      .locator("..")
      .boundingBox();
    expect(Math.abs(paymentBox!.y - transferBox!.y)).toBeLessThan(4);
    if (width > 600)
      expect(Math.abs(priceBox!.y - paymentBox!.y)).toBeLessThan(4);
    else
      expect(priceBox!.y + priceBox!.height).toBeLessThanOrEqual(paymentBox!.y);
    const valueBox = await fee.locator("strong").boundingBox();
    const selectBox = await payment.boundingBox();
    expect(Math.abs(valueBox!.height - selectBox!.height)).toBeLessThanOrEqual(
      1,
    );
    expect(priceBox!.x + priceBox!.width).toBeGreaterThan(paymentBox!.x);
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    await dialog
      .locator(".registration-payment")
      .screenshot({ path: test.info().outputPath(`fee-payment-${width}.png`) });
  }
});
