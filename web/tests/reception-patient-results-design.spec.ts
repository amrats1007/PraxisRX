import { expect, test, type Locator, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

async function boundedContent(page: Page, results: Locator) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  expect(
    await results.evaluate((node) => node.scrollWidth - node.clientWidth),
  ).toBeLessThanOrEqual(1);
  for (const selector of [
    ".patient-search-result",
    ".patient-search-result-name",
    ".patient-search-result-meta",
    ".patient-search-result-contacts",
    ".patient-search-result-contact",
    '[data-field="address"]',
  ])
    expect(
      await results
        .locator(selector)
        .evaluateAll((nodes) =>
          nodes.every((node) => node.scrollWidth <= node.clientWidth + 1),
        ),
    ).toBe(true);
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} reception patient results separate identity and details and retain capped keyboard selection on desktop and mobile`, async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await serveRegistrationBuild(page);
    const f = await receptionFixture(page, {
      permissions: [
        "queue.read",
        "queue.manage",
        "appointments.manage",
        "patients.read",
        "patients.register",
      ],
      lang,
    });
    const ar = lang === "ar",
      contacts = [
        {
          name: ar ? "أحمد محمد للاختبار" : "Ahmed Mohammed Synthetic",
          relationship: ar ? "الأب" : "Father",
          phone: "01044444444",
          address: ar
            ? "عنوان جهة اتصال اصطناعي طويل شارع العائلة بجوار مركز الاختبار الطابق الثالث"
            : "Long synthetic contact address, Family Street beside the Test Center, third floor",
        },
        {
          name: ar ? "منى حسن للاختبار" : "Mona Hassan Synthetic",
          relationship: ar ? "الخالة" : "Aunt",
          phone: "01055555555",
          address: ar ? "عنوان اصطناعي آخر" : "Another synthetic address",
        },
      ],
      jsonContact = {
        name: ar ? "علي محمد للاختبار" : "Ali Mohammed Synthetic",
        relationship: ar ? "العم" : "Uncle",
        phone: "01066666666",
        address: ar ? "عنوان جهة اتصال محفوظ" : "Stored contact address",
      },
      patients = Array.from({ length: 14 }, (_, index) => ({
        id: `private-result-id-${index}`,
        ...(index === 1 ? {} : { patientNumber: String(2046 + index) }),
        name:
          index === 0
            ? ar
              ? "نور محمد حسن محمد حسان عبد الغني عبد الله للاختبار الاصطناعي"
              : "Nour Mohammed Hassan Mohammed Hossam Abdelghany Abdallah Synthetic Patient"
            : ar
              ? `مريض اصطناعي ${index + 1}`
              : `Synthetic patient ${index + 1}`,
        dob: index === 1 ? "" : index === 3 ? "not-a-date" : "2023-05-01",
        dobEstimated: index === 0,
        gender: index === 1 ? "male" : index === 2 ? "" : "female",
        contacts:
          index === 0
            ? [
                ...contacts,
                { name: " ", relationship: "", phone: "", address: "" },
              ]
            : index === 2
              ? JSON.stringify([jsonContact])
              : index === 3
                ? "{invalid contact JSON"
                : [],
        phone: index === 1 ? "" : "01012345678",
        address:
          index === 1
            ? ""
            : ar
              ? "عنوان اصطناعي طويل في مدينة الاختبار شارع العيادة بجوار مبنى الأسرة الدور الثالث"
              : "Long synthetic address in Test City, Clinic Street beside the Family Building, third floor",
        version: 1,
      }));
    const searches: string[] = [];
    await page.route("**/api/v1/staff/patients?**", (route) => {
      searches.push(route.request().url());
      return route.fulfill({ json: { data: patients } });
    });
    await page.route(
      "**/api/v1/staff/patients/private-result-id-*",
      (route) => {
        const patient = patients.find((p) =>
          new URL(route.request().url()).pathname.endsWith(`/${p.id}`),
        );
        return route.fulfill({ json: { data: patient } });
      },
    );
    const top = page.locator(".reception-patient-search"),
      search = top.getByRole("combobox"),
      results = top.getByRole("listbox");
    await search.fill(ar ? "نور" : "Nour");
    await expect(results.locator(".patient-search-result")).toHaveCount(10);
    await expect(results.getByRole("option")).toHaveCount(11);
    const first = results.getByRole("option").first(),
      missing = results.getByRole("option").nth(1),
      newAction = results.getByRole("option", {
        name: ar ? "تسجيل مريض جديد" : "Register new patient",
        exact: true,
      });
    await expect(first.locator(".patient-search-result-name")).toHaveText(
      patients[0].name,
    );
    for (const [index, gender, icon] of [
      [0, "female", "venus"],
      [1, "male", "mars"],
      [2, "unknown", "user-round"],
    ] as const) {
      const avatar = results
        .getByRole("option")
        .nth(index)
        .locator(".patient-search-result-avatar");
      await expect(avatar).toHaveAttribute("data-gender", gender);
      await expect(avatar.locator(`svg.lucide-${icon}`)).toHaveCount(1);
    }
    await expect(first.locator(".patient-search-result-contact")).toHaveCount(
      2,
    );
    for (const [index, contact] of contacts.entries()) {
      const row = first.locator(".patient-search-result-contact").nth(index);
      for (const value of Object.values(contact))
        await expect(row).toContainText(value);
      await expect(row.locator('bdi[dir="ltr"]')).toContainText(contact.phone);
    }
    await expect(
      missing.locator(".patient-search-result-contacts"),
    ).toHaveCount(0);
    await expect(
      results
        .getByRole("option")
        .nth(2)
        .locator(".patient-search-result-contact"),
    ).toHaveCount(1);
    await expect(
      results
        .getByRole("option")
        .nth(2)
        .locator(".patient-search-result-contact"),
    ).toContainText(jsonContact.name);
    await expect(
      results
        .getByRole("option")
        .nth(3)
        .locator(".patient-search-result-contacts"),
    ).toHaveCount(0);
    await expect(
      results.locator(
        ".patient-search-result button, .patient-search-result a, .patient-search-result input",
      ),
    ).toHaveCount(0);
    for (const field of ["file", "age", "dob", "gender", "phone", "address"])
      await expect(
        first.locator(`.patient-search-result-meta [data-field="${field}"]`),
      ).toHaveCount(1);
    await expect(first.locator('[data-field="dob"]')).toContainText(
      ar ? "تاريخ الميلاد" : "Birth date",
    );
    await expect(first.locator('[data-field="dob"]')).toContainText(
      "01/05/2023",
    );
    await expect(first.locator('[data-field="dob"]')).toContainText("≈");
    for (const index of [1, 3])
      await expect(
        results.getByRole("option").nth(index).locator('[data-field="dob"]'),
      ).toHaveCount(0);
    await expect(first.locator('[data-field="gender"]')).toContainText(
      ar ? "أنثى" : "Female",
    );
    await expect(missing.locator('[data-field="gender"]')).toContainText(
      ar ? "ذكر" : "Male",
    );
    await expect(
      results.getByRole("option").nth(2).locator('[data-field="gender"]'),
    ).toContainText(ar ? "غير مسجل" : "Not recorded");
    await expect(
      first.locator('[data-field="file"] bdi[dir="ltr"]'),
    ).toHaveText("2046");
    await expect(
      first.locator('[data-field="phone"] bdi[dir="ltr"]'),
    ).toHaveText("01012345678");
    await expect(first.locator('[data-field="address"]')).toContainText(
      patients[0].address,
    );
    await expect(
      missing.locator('[data-field="phone"], [data-field="address"]'),
    ).toHaveCount(0);
    await expect(results).not.toContainText("private-result-id-");
    await expect(results.locator(".patient-match-identity")).toHaveCount(0);
    await expect(newAction).toHaveCSS("justify-content", "center");
    await boundedContent(page, results);
    if (ar)
      await page.screenshot({
        path: test.info().outputPath("patient-results-top-ar-1440.png"),
      });
    await page.setViewportSize({ width: 390, height: 900 });
    await boundedContent(page, results);
    if (ar)
      await page.screenshot({
        path: test.info().outputPath("patient-results-top-ar-390.png"),
      });
    await search.press("ArrowDown");
    await search.press("ArrowDown");
    await expect(missing).toHaveAttribute("aria-selected", "true");
    await expect
      .poll(async () => {
        const rowBox = await missing.boundingBox(),
          listBox = await results.boundingBox(),
          footerBox = await newAction.boundingBox();
        if (!rowBox || !listBox || !footerBox) return null;
        return {
          topOverflow: Math.max(0, Math.ceil(listBox.y - rowBox.y - 1)),
          bottomOverflow: Math.max(
            0,
            Math.ceil(
              rowBox.y +
                rowBox.height -
                Math.min(listBox.y + listBox.height, footerBox.y) -
                1,
            ),
          ),
        };
      })
      .toEqual({ topOverflow: 0, bottomOverflow: 0 });
    await search.press("Enter");
    const selected = page.getByRole("dialog");
    await expect(
      selected.getByRole("combobox", {
        name: ar ? "البحث عن المريض" : "Search patient",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      selected.locator(".reception-registration-identity"),
    ).toContainText(patients[1].name);
    await expect(
      selected.locator(".reception-registration-identity"),
    ).not.toContainText(patients[0].name);
    await selected.press("Escape");
    await page
      .locator(".reception-heading-actions")
      .getByRole("button", {
        name: ar ? "تسجيل/حجز زيارة" : "Register / book visit",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog"),
      lookup = dialog.getByRole("combobox", {
        name: ar ? "البحث عن المريض" : "Search patient",
        exact: true,
      }),
      modalResults = dialog.getByRole("listbox");
    await lookup.fill(ar ? "مريض" : "patient");
    await expect(modalResults.getByRole("option")).toHaveCount(10);
    await expect(modalResults.locator(".patient-search-result")).toHaveCount(
      10,
    );
    await expect(
      modalResults
        .getByRole("option")
        .first()
        .locator(".patient-search-result-contact"),
    ).toHaveCount(2);
    await expect(
      modalResults.getByRole("option").first().locator('[data-field="gender"]'),
    ).toContainText(ar ? "أنثى" : "Female");
    await expect(
      modalResults.getByRole("option").first().locator('[data-field="dob"]'),
    ).toContainText("01/05/2023");
    await boundedContent(page, modalResults);
    if (ar) {
      await dialog.screenshot({
        path: test.info().outputPath("patient-results-modal-ar-390.png"),
      });
      const contactBlock = modalResults
        .getByRole("option")
        .first()
        .locator(".patient-search-result-contacts");
      await contactBlock.scrollIntoViewIfNeeded();
      await expect(contactBlock).toBeInViewport();
      await dialog.screenshot({
        path: test
          .info()
          .outputPath("patient-results-modal-contacts-ar-390.png"),
      });
      await modalResults.evaluate((node) => {
        node.scrollTop = 0;
      });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await boundedContent(page, modalResults);
    if (ar)
      await dialog.screenshot({
        path: test.info().outputPath("patient-results-modal-ar-1440.png"),
      });
    await modalResults.getByRole("option").nth(2).click();
    await expect(modalResults).toHaveCount(0);
    await expect(lookup).toBeVisible();
    await expect(
      dialog.locator(".reception-registration-identity"),
    ).toContainText(patients[2].name);
    expect(searches).toHaveLength(2);
    for (const url of searches)
      expect(new URL(url).searchParams.get("limit")).toBe("10");
    expect(f.mutations).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}
