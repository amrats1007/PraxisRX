import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
for (const lang of ["ar", "en"] as const) {
  test(`${lang} directory cursor keeps next previous and search independent`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    const fixture = await receptionFixture(page, {
      permissions: ["*"],
      lang,
      path: "/staff/patients",
    });
    const reads: URL[] = [];
    await page.route("**/api/v1/staff/patients?**", (route) => {
      const url = new URL(route.request().url());
      reads.push(url);
      const second = url.searchParams.get("cursor") === "second-coordinate";
      const searching = !!url.searchParams.get("search");
      return route.fulfill({
        json: {
          data: Array.from(
            { length: searching ? 1 : second ? 3 : 10 },
            (_, i) => ({
              id: `cursor-${second ? "second" : "first"}-${i}`,
              name: searching
                ? "Search result"
                : second
                  ? `Page two child ${i + 1}`
                  : `Page one child ${i + 1}`,
              dob: "2024-01-01",
              gender: "male",
              phone: "01000000000",
              patientNumber: String((second ? 11 : 1) + i),
              version: 1,
            }),
          ),
        },
        headers: {
          "X-Has-More": String(!second && !searching),
          "X-Page-Limit": "10",
          ...(!second && !searching
            ? { "X-Next-Cursor": "second-coordinate" }
            : {}),
        },
      });
    });
    await page.reload();
    const pagination = page.locator(".patient-directory-pagination");
    const next = pagination.getByRole("button", {
      name: lang === "ar" ? "الصفحة التالية" : "Next page",
      exact: true,
    });
    const previous = pagination.getByRole("button", {
      name: lang === "ar" ? "الصفحة السابقة" : "Previous page",
      exact: true,
    });
    await expect(
      page.getByRole("button", { name: "Page one child 1", exact: true }),
    ).toBeVisible();
    await next.click();
    await expect(
      page.getByRole("button", { name: "Page two child 1", exact: true }),
    ).toBeVisible();
    expect(reads.at(-1)?.searchParams.get("cursor")).toBe("second-coordinate");
    expect(reads.at(-1)?.searchParams.has("offset")).toBe(false);
    await expect(next).toBeDisabled();
    await previous.click();
    await expect(
      page.getByRole("button", { name: "Page one child 1", exact: true }),
    ).toBeVisible();
    const search = page.getByPlaceholder(
      lang === "ar"
        ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
        : "Patient name, patient number, phone or address",
    );
    await search.fill("unique");
    await expect(
      page.getByRole("button", { name: "Search result", exact: true }),
    ).toBeVisible();
    expect(reads.at(-1)?.searchParams.has("cursor")).toBe(false);
    await search.fill("");
    await expect(
      page.getByRole("button", { name: "Page one child 1", exact: true }),
    ).toBeVisible();
    expect(reads.at(-1)?.searchParams.get("cursor")).toBe("");
    expect(fixture.mutations).toHaveLength(0);
  });
}
