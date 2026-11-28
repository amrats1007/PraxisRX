import { expect, test, type Locator, type Page } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

async function openSearch(page: Page, ar = true) {
  await page
    .locator(".reception-heading-actions")
    .getByRole("button", {
      name: ar ? "تسجيل/حجز زيارة" : "Register / Book Visit",
      exact: true,
    })
    .click();
  return page.getByRole("dialog");
}

async function openCreation(page: Page, patientOnly: boolean, ar = true) {
  if (patientOnly) {
    await page
      .locator(".reception-heading-actions")
      .getByRole("button", {
        name: ar ? "مريض جديد" : "New Patient",
        exact: true,
      })
      .click();
  } else {
    const search = page.locator(".reception-patient-search");
    await search.getByRole("combobox").fill("No matching patient");
    await search
      .getByRole("option", {
        name: ar ? "تسجيل مريض جديد" : "Register New Patient",
        exact: true,
      })
      .click();
  }
  const dialog = page.getByRole("dialog", {
    name: patientOnly
      ? ar
        ? "تسجيل مريض"
        : "Register Patient"
      : ar
        ? "حجز وتسجيل"
        : "Booking and Registration",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function expectReachable(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  // Fractional scroll positions can clip a subpixel at an input border.
  await expect(control).toBeInViewport({ ratio: 0.99 });
  // Visibility alone does not detect a sticky footer covering the field/action.
  expect(
    await control.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2,
      );
      return hit === element || (!!hit && element.contains(hit));
    }),
  ).toBe(true);
}

async function expectNoDialogOverflow(dialog: Locator) {
  const widths = await dialog.evaluate((element) => {
    const content = element.querySelector(".modal-content") as HTMLElement;
    return {
      dialog: element.scrollWidth - element.clientWidth,
      content: content.scrollWidth - content.clientWidth,
      viewport: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  expect(widths.dialog).toBeLessThanOrEqual(1);
  expect(widths.content).toBeLessThanOrEqual(1);
  expect(widths.viewport).toBeLessThanOrEqual(1);
}

async function expectPaymentFieldsTogether(dialog: Locator, ar: boolean) {
  const method = dialog.getByRole("combobox", {
    name: ar ? "طريقة الدفع" : "Payment Method",
    exact: true,
  });
  await method.selectOption("transfer");
  const option = dialog.getByRole("combobox", {
    name: ar ? "وسيلة الدفع" : "Payment Option",
    exact: true,
  });
  await expect(option).toHaveValue("");
  await expect(
    option.getByRole("option", {
      name: ar ? "بدون طريقة فرعية" : "No submethod",
      exact: true,
    }),
  ).toHaveCount(0);
  await expectReachable(method);
  await expectReachable(option);
  const methodBox = (await method.boundingBox())!;
  const optionBox = (await option.boundingBox())!;
  expect(Math.abs(methodBox.y - optionBox.y)).toBeLessThanOrEqual(2);
  if (ar) expect(optionBox.x + optionBox.width).toBeLessThan(methodBox.x);
  else expect(methodBox.x + methodBox.width).toBeLessThan(optionBox.x);
  await option.selectOption("instapay");
  await expect(option).toHaveValue("instapay");
}

for (const lang of ["ar", "en"] as const) {
  for (const width of [1440, 390]) {
    test(`${lang} payment fields at ${width}px stay adjacent without an empty payment choice`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const { ar, mutations } = await registrationDesignFixture(page, { lang });
      const dialog = await openCreation(page, false, ar);
      await expectPaymentFieldsTogether(dialog, ar);
      await expectNoDialogOverflow(dialog);
      await dialog.locator(".registration-payment").screenshot({
        path: test.info().outputPath(`payment-${lang}-${width}.png`),
      });
      expect(mutations).toEqual([]);
    });
  }

  test(`${lang} search-first registration explains the next action and cannot save without a patient`, async ({
    page,
  }) => {
    const { ar, patient, mutations } = await registrationDesignFixture(page, {
      lang,
    });
    const dialog = await openSearch(page, ar);
    const empty = dialog.getByText(
      ar
        ? "اختر المريض لاستكمال التسجيل"
        : "Select a patient to continue registration",
      { exact: true },
    );
    await expect(empty).toBeVisible();
    await expect(dialog.locator(".registration-save")).toBeDisabled();
    const search = dialog.getByRole("combobox", {
      name: ar ? "البحث عن المريض" : "Search Patient",
      exact: true,
    });
    await expect(search).toBeVisible();
    await expect(dialog.locator('input[name="name"]')).toHaveCount(0);
    await search.fill("Nour");
    await dialog.getByRole("option").filter({ hasText: patient.name }).click();
    await expect(
      dialog.getByRole("heading", { name: patient.name, exact: true }),
    ).toBeVisible();
    await expect(empty).toHaveCount(0);
    await expect(search).toBeVisible();
    await expect(
      dialog.locator(
        ".registration-search-section .reception-registration-identity",
      ),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", {
        name: ar ? "تعديل بيانات المريض" : "Edit Patient Details",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(dialog.locator(".registration-patient-edit")).toHaveCount(0);
    await expect(
      dialog.getByRole("combobox", {
        name: ar ? "نوع الزيارة" : "Visit Type",
        exact: true,
      }),
    ).toBeVisible();
    await expect(dialog.locator(".registration-save")).toBeEnabled();
    expect(mutations).toEqual([]);
  });
}

for (const viewport of [
  { width: 1440, height: 1024 },
  { width: 390, height: 844 },
]) {
  for (const patientOnly of [false, true]) {
    test(`Arabic ${patientOnly ? "patient-only" : "new patient with visit"} at ${viewport.width}px keeps contact fields usable and save reachable`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await registrationDesignFixture(page, {
        patientOnly,
        extraPermissions: patientOnly
          ? []
          : ["visits.intake", "visits.intake.create"],
      });
      const dialog = await openCreation(page, patientOnly);
      const fields = dialog.locator("#registration-new-patient-fields");
      const phone = fields.locator('input[data-phone-name="phone"]');
      const address = fields.locator('input[name="address"]');
      await fields.locator('input[name="name"]').fill("مريض تصميم اصطناعي");
      await phone.fill("01011111111");
      await address.fill("عنوان اصطناعي لاختبار وضوح الحقول");
      await address.scrollIntoViewIfNeeded();
      const phoneBox = await phone.boundingBox();
      const addressBox = await address.boundingBox();
      expect(phoneBox).not.toBeNull();
      expect(addressBox).not.toBeNull();
      if (viewport.width > 600) {
        expect(Math.abs(phoneBox!.y - addressBox!.y)).toBeLessThanOrEqual(2);
        expect(
          Math.min(
            phoneBox!.x + phoneBox!.width,
            addressBox!.x + addressBox!.width,
          ) - Math.max(phoneBox!.x, addressBox!.x),
        ).toBeLessThanOrEqual(1);
      } else {
        expect(addressBox!.y).toBeGreaterThanOrEqual(
          phoneBox!.y + phoneBox!.height,
        );
      }
      const visitType = dialog.getByRole("combobox", {
        name: "نوع الزيارة",
        exact: true,
      });
      if (patientOnly) {
        await expect(visitType).toHaveCount(0);
        await expect(
          dialog.getByRole("button", { name: "تسجيل زيارة", exact: true }),
        ).toHaveCount(0);
        await expect(
          dialog.getByRole("button", { name: "حجز زيارة", exact: true }),
        ).toHaveCount(0);
        await expect(
          dialog.locator(
            ".visit-payment-choice, .registration-intake-details, .registration-results-details",
          ),
        ).toHaveCount(0);
        const female = fields.getByRole("radio", { name: "أنثى", exact: true });
        const male = fields.getByRole("radio", { name: "ذكر", exact: true });
        await expect(female).not.toBeChecked();
        await expect(male).not.toBeChecked();
        await female.focus();
        await female.press("Space");
        await expect(female).toBeChecked();
        await male.check();
        await expect(male).toBeChecked();
        await expect(female).not.toBeChecked();
      } else {
        await expect(visitType).toBeVisible();
        await fields.locator(`input[name="gender"][value="female"]`).check();
        await expect(
          fields.locator('input[name="gender"][value="female"]'),
        ).toBeChecked();
        await dialog.locator(".registration-intake-details > summary").click();
        const complaint = dialog.getByLabel("الشكوى الرئيسية", { exact: true });
        const text =
          "شكوى الطفل كما أفاد بها ولي الأمر\nتفاصيل إضافية في سطر مستقل";
        await complaint.fill(text);
        await expect(complaint).toHaveValue(text);
        await expectReachable(complaint);
        expect((await complaint.boundingBox())!.height).toBeGreaterThanOrEqual(
          112,
        );
      }
      const contacts = dialog.locator(".registration-contact-details");
      await expect(contacts).toHaveAttribute("open", "");
      await contacts
        .getByLabel("الاسم 1", { exact: true })
        .fill("قريب اصطناعي");
      await contacts.getByLabel("صلة القرابة 1", { exact: true }).fill("خالة");
      await contacts
        .getByLabel("الهاتف 1", { exact: true })
        .fill("01022222222");
      await contacts
        .getByLabel("العنوان 1", { exact: true })
        .fill("عنوان جهة الاتصال");
      await contacts.locator("summary").click();
      await contacts.locator("summary").click();
      await expect(contacts.getByLabel("الاسم 1", { exact: true })).toHaveValue(
        "قريب اصطناعي",
      );
      await expect(
        contacts.getByLabel("العنوان 1", { exact: true }),
      ).toHaveValue("عنوان جهة الاتصال");
      await contacts
        .getByRole("button", { name: "إضافة جهة اتصال", exact: true })
        .click();
      const lastAddress = contacts.getByLabel("العنوان 2", { exact: true });
      await lastAddress.fill("آخر حقل في القسم الموسّع");
      await expectReachable(lastAddress);
      await expectReachable(dialog.locator(".registration-save"));
      await expectNoDialogOverflow(dialog);
      await expect(
        fields.getByText(/سجلات مشابهة|Similar records/),
      ).toHaveCount(0);
      await expect(
        fields.locator(
          '.registration-duplicates, input[name="duplicateReason"]',
        ),
      ).toHaveCount(0);
    });
  }

  test(`Arabic search-first at ${viewport.width}px keeps search and disabled save reachable`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await registrationDesignFixture(page);
    const dialog = await openSearch(page);
    await expect(
      dialog.getByText("اختر المريض لاستكمال التسجيل", { exact: true }),
    ).toBeVisible();
    await expectReachable(
      dialog.getByRole("combobox", { name: "البحث عن المريض", exact: true }),
    );
    await expectReachable(dialog.locator(".registration-save"));
    await expect(dialog.locator(".registration-save")).toBeDisabled();
    await expectNoDialogOverflow(dialog);
  });

  test(`Arabic desk-selected patient at ${viewport.width}px retains identity while booking`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const { patient, mutations } = await registrationDesignFixture(page);
    const deskSearch = page.locator(".reception-patient-search");
    await deskSearch
      .getByRole("combobox", { name: "ابحث عن المريض أولًا", exact: true })
      .fill("Nour");
    await deskSearch
      .getByRole("option")
      .filter({ hasText: patient.name })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "تسجيل/حجز زيارة",
      exact: true,
    });
    const selection = dialog.locator(".registration-search-section");
    const identity = selection.locator(".reception-registration-identity");
    await expect(
      identity.getByRole("button", {
        name: "تعديل بيانات المريض",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(dialog.locator(".registration-patient-edit")).toHaveCount(0);
    await expect(
      selection.getByRole("combobox", { name: "البحث عن المريض", exact: true }),
    ).toHaveCount(0);
    if (viewport.width === 1440)
      expect((await identity.boundingBox())!.height).toBeLessThanOrEqual(130);
    await expect(
      identity.getByRole("heading", { name: patient.name, exact: true }),
    ).toBeVisible();
    await expect(
      identity.getByText(patient.phone, { exact: true }),
    ).toBeVisible();
    await expect(
      identity.getByText(patient.dob, { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByText("اختر المريض لاستكمال التسجيل", { exact: true }),
    ).toHaveCount(0);
    await expect(
      dialog.locator("#registration-new-patient-fields"),
    ).toHaveCount(0);
    await expect(
      dialog.getByRole("button", { name: "تسجيل زيارة", exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("combobox", { name: "نوع الزيارة", exact: true }),
    ).toBeVisible();
    await expectReachable(dialog.locator(".registration-save"));
    await dialog
      .getByRole("button", { name: "حجز زيارة", exact: true })
      .click();
    await dialog.getByLabel("التاريخ", { exact: true }).fill("2026-10-20");
    await dialog.getByLabel("الدور", { exact: true }).fill("2");
    await expect(dialog.getByLabel("التاريخ", { exact: true })).toHaveValue(
      "2026-10-20",
    );
    await expect(dialog.getByLabel("الدور", { exact: true })).toHaveValue("2");
    await expect(
      identity.getByRole("heading", { name: patient.name, exact: true }),
    ).toBeVisible();
    await expect(
      identity.getByText(patient.phone, { exact: true }),
    ).toBeVisible();
    await expect(
      identity.getByText(patient.dob, { exact: true }),
    ).toBeVisible();
    await expectReachable(
      dialog.getByRole("button", { name: "حفظ", exact: true }),
    );
    await expectNoDialogOverflow(dialog);
    expect(mutations).toEqual([]);
  });

  test(`Arabic compact selected patient at ${viewport.width}px replaces the empty state below persistent search`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const { patient, mutations } = await registrationDesignFixture(page);
    const dialog = await openSearch(page);
    const search = dialog.getByRole("combobox", {
      name: "البحث عن المريض",
      exact: true,
    });
    await search.fill("Nour");
    await dialog.getByRole("option").filter({ hasText: patient.name }).click();
    const identity = dialog.locator(".reception-registration-identity");
    await expect(identity).toBeVisible();
    if (viewport.width === 1440) {
      expect(
        (await identity.boundingBox())!.height,
        "The chosen patient should fit in a compact summary",
      ).toBeLessThanOrEqual(130);
    }
    const selection = dialog.locator(".registration-search-section");
    await expect(
      selection.locator(".reception-registration-identity"),
    ).toBeVisible();
    await expect(
      selection.getByRole("combobox", { name: "البحث عن المريض", exact: true }),
    ).toBeVisible();
    await expect(
      selection.getByText("اختر المريض لاستكمال التسجيل", { exact: true }),
    ).toHaveCount(0);
    await expect(
      identity.getByRole("heading", { name: patient.name, exact: true }),
    ).toBeVisible();
    for (const value of [patient.phone, patient.patientNumber, patient.dob])
      await expect(identity.getByText(value, { exact: true })).toBeVisible();
    await expect(
      identity.getByRole("button", {
        name: "تعديل بيانات المريض",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(dialog.locator(".registration-patient-edit")).toHaveCount(0);
    await search.fill("Nour");
    await selection
      .getByRole("option")
      .filter({ hasText: patient.name })
      .click();
    await expect(
      identity.getByRole("heading", { name: patient.name, exact: true }),
    ).toBeVisible();
    await expect(search).toBeVisible();
    await expectReachable(dialog.locator(".registration-save"));
    await expectNoDialogOverflow(dialog);
    expect(mutations).toEqual([]);
  });
}

for (const patientOnly of [false, true]) {
  test(`${patientOnly ? "patient-only" : "combined"} birth entry switches between date and age without losing entered values`, async ({
    page,
  }) => {
    await registrationDesignFixture(page, { patientOnly, lang: "en" });
    const dialog = await openCreation(page, patientOnly, false);
    await dialog
      .getByRole("radio", { name: "Use Date of Birth", exact: true })
      .check();
    await dialog.locator('input[name="dob"]').fill("2023-05-01");
    await dialog.getByRole("radio", { name: "Enter Age", exact: true }).check();
    await dialog.getByLabel("Years", { exact: true }).fill("3");
    await dialog.getByLabel("Months", { exact: true }).fill("4");
    await dialog.getByLabel("Days", { exact: true }).fill("5");
    await expect(dialog.locator('input[name="dob"]')).toHaveCount(0);
    await dialog
      .getByRole("radio", { name: "Use Date of Birth", exact: true })
      .check();
    await expect(dialog.locator('input[name="dob"]')).toHaveValue("2023-05-01");
    await dialog.getByRole("radio", { name: "Enter Age", exact: true }).check();
    await expect(dialog.getByLabel("Years", { exact: true })).toHaveValue("3");
    await expect(dialog.getByLabel("Months", { exact: true })).toHaveValue("4");
    await expect(dialog.getByLabel("Days", { exact: true })).toHaveValue("5");
  });
}

for (const lang of ["ar", "en"] as const) {
  for (const width of [1440, 390]) {
    test(`${lang} compact age entry at ${width}px keeps patient fields aligned and units accessible`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width,
        height: width === 1440 ? 1024 : 844,
      });
      const { ar } = await registrationDesignFixture(page, { lang });
      const dialog = await openCreation(page, false, ar);
      const fields = dialog.locator("#registration-new-patient-fields");
      await page.evaluate(() => document.fonts.ready);
      const name = fields.locator('input[name="name"]');
      // Age is the default; measure the date layout after choosing it.
      await fields
        .getByRole("radio", {
          name: ar ? "استخدام تاريخ الميلاد" : "Use Date of Birth",
          exact: true,
        })
        .check();
      const dob = fields.locator('input[name="dob"]');
      const dateNameBox = (await name.boundingBox())!;
      const dateBox = (await dob.boundingBox())!;
      if (width === 1440) {
        expect(
          Math.abs(dateBox.y - dateNameBox.y),
          "Birth date and name inputs should share a baseline",
        ).toBeLessThanOrEqual(2);
        expect(
          Math.abs(dateBox.height - dateNameBox.height),
        ).toBeLessThanOrEqual(2);
      } else {
        expect(dateBox.y).toBeGreaterThanOrEqual(
          dateNameBox.y + dateNameBox.height,
        );
      }
      await fields.locator(".registration-new-grid").screenshot({
        path: test.info().outputPath(`birth-date-${lang}-${width}.png`),
      });
      await fields
        .getByRole("radio", {
          name: ar ? "إدخال السن" : "Enter Age",
          exact: true,
        })
        .check();
      const phone = fields.locator('input[data-phone-name="phone"]');
      const units = ar
        ? ["السنوات", "الشهور", "الأيام"]
        : ["Years", "Months", "Days"];
      const ageInputs = units.map((unit) =>
        fields.getByRole("spinbutton", { name: unit, exact: true }),
      );
      await expect(name).toBeVisible();
      for (const input of ageInputs) await expect(input).toBeVisible();
      const nameBox = await name.boundingBox();
      const nextRowTop = await phone.evaluate(
        (input) => input.closest("label")!.getBoundingClientRect().top,
      );
      const ageBoxes = await Promise.all(
        ageInputs.map((input) => input.boundingBox()),
      );
      const nameBottom = nameBox!.y + nameBox!.height;
      const ageBottom = Math.max(
        ...ageBoxes.map((box) => box!.y + box!.height),
      );
      if (width === 1440) {
        expect(
          Math.abs(ageBottom - nameBottom),
          "Age and name inputs should share a baseline",
        ).toBeLessThanOrEqual(2);
        for (const box of ageBoxes) {
          expect(Math.abs(box!.y - nameBox!.y)).toBeLessThanOrEqual(2);
          expect(Math.abs(box!.height - nameBox!.height)).toBeLessThanOrEqual(
            2,
          );
        }
        expect(
          nextRowTop - Math.max(nameBottom, ageBottom),
          "The next patient row should follow without an oversized gap",
        ).toBeLessThanOrEqual(36);
      } else {
        expect(ageBoxes[0]!.y).toBeGreaterThanOrEqual(nameBottom);
        expect(nextRowTop - ageBottom).toBeLessThanOrEqual(36);
      }
      expect(
        Math.max(...ageBoxes.map((box) => box!.y)) -
          Math.min(...ageBoxes.map((box) => box!.y)),
      ).toBeLessThanOrEqual(2);
      const choiceBox = await fields
        .getByRole("radiogroup", {
          name: ar
            ? "إدخال السن أو تاريخ الميلاد"
            : "Enter Age or Date of Birth",
          exact: true,
        })
        .boundingBox();
      expect(
        choiceBox!.y + choiceBox!.height,
        "The age/date selector must not overlap age inputs",
      ).toBeLessThanOrEqual(Math.min(...ageBoxes.map((box) => box!.y)) + 1);
      for (let index = 0; index < ageInputs.length; index++) {
        await expect(ageInputs[index]).toHaveValue("");
        await expect(ageInputs[index]).toHaveAttribute(
          "placeholder",
          units[index],
        );
        await ageInputs[index].fill(String([3, 4, 5][index]));
      }
      for (let index = 0; index < ageInputs.length; index++)
        await expect(ageInputs[index]).toHaveValue(String([3, 4, 5][index]));
      await expect(
        fields.getByRole("group", { name: ar ? "السن" : "Age", exact: true }),
      ).toHaveAccessibleDescription(
        ar
          ? "يُحسب تاريخ ميلاد تقريبي من السن المُدخل."
          : "An estimated date of birth is calculated from the entered age.",
      );
      await expectReachable(dialog.locator(".registration-save"));
      await expectNoDialogOverflow(dialog);
      await fields.locator(".registration-new-grid").screenshot({
        path: test.info().outputPath(`birth-age-${lang}-${width}.png`),
      });
    });
  }
}

test("compact age booking retains patient age and family contact payloads", async ({
  page,
}) => {
  await registrationDesignFixture(page, { lang: "en" });
  const writes: { path: string; body: any }[] = [];
  for (const resource of ["patients", "appointments"]) {
    await page.route(`**/api/v1/staff/${resource}`, async (route) => {
      const request = route.request();
      if (request.method() !== "POST") return route.fallback();
      const body = request.postDataJSON();
      writes.push({ path: new URL(request.url()).pathname, body });
      await route.fulfill({
        json: {
          data: {
            ...body,
            ...(resource === "appointments"
              ? {
                  bookingDay: body.day,
                  bookingOrder: body.bookingOrder || 3,
                  startAt: "",
                  status: "scheduled",
                }
              : {}),
            id:
              resource === "patients"
                ? "age-created-patient"
                : "age-created-booking",
            version: 1,
          },
        },
      });
    });
  }
  const dialog = await openCreation(page, false, false);
  const fields = dialog.locator("#registration-new-patient-fields");
  await fields
    .locator('input[name="name"]')
    .fill("Synthetic age booking patient");
  await fields.getByRole("radio", { name: "Enter Age", exact: true }).check();
  await fields
    .getByRole("spinbutton", { name: "Years", exact: true })
    .fill("3");
  await fields
    .getByRole("spinbutton", { name: "Months", exact: true })
    .fill("4");
  await fields.getByRole("spinbutton", { name: "Days", exact: true }).fill("5");
  await fields.locator(`input[name="gender"][value="female"]`).check();
  await fields.locator('input[data-phone-name="phone"]').fill("01033333333");
  const contacts = fields.locator(".registration-contact-details");
  await expect(contacts).toHaveAttribute("open", "");
  await contacts
    .getByLabel("Name 1", { exact: true })
    .fill("Synthetic relative");
  await contacts.getByLabel("Phone 1", { exact: true }).fill("01044444444");
  await contacts.getByLabel("Relationship 1", { exact: true }).fill("aunt");
  await contacts
    .getByLabel("Address 1", { exact: true })
    .fill("Synthetic contact address");
  await dialog.getByRole("button", { name: "Book Visit", exact: true }).click();
  await dialog.getByLabel("Date", { exact: true }).fill("2026-10-20");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[0].path).toBe("/api/v1/staff/patients");
  expect(writes[0].body).toMatchObject({
    dob: "",
    dobEstimated: true,
    age: { years: 3, months: 4, days: 5, asOf: "2026-10-13" },
    contacts: [
      {
        name: "Synthetic relative",
        phone: "01044444444",
        relationship: "aunt",
        address: "Synthetic contact address",
      },
    ],
  });
  expect(writes[1].path).toBe("/api/v1/staff/appointments");
  expect(writes[1].body).toMatchObject({
    patientId: "age-created-patient",
    visitType: "exam",
    priority: "normal",
  });
  expect(writes[1].body).not.toHaveProperty("chiefComplaint");
  expect(writes[1].body).not.toHaveProperty("observations");
  expect(writes[1].body).toMatchObject({ day: "2026-10-20" });
  expect(writes[1].body).not.toHaveProperty("bookingOrder");
  expect(writes[1].body).not.toHaveProperty("startAt");
  expect(writes[1].body).not.toHaveProperty("slotAt");
});
