import { test, expect } from "@playwright/test";
import { bookingRequestFixture } from "./booking-request-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

test("linked patient cards page on their own and no addition requests are offered", async ({
  page,
}) => {
  await bookingRequestFixture(page, { guardian: true });
  await page.route("**/api/v1/guardian/children?**", (route) => {
    const more = !new URL(route.request().url()).searchParams.has("offset");
    return route.fulfill({
      json: {
        data: {
          patients: [
            {
              id: more ? "first" : "older",
              name: more ? "First Linked Patient" : "Older Linked Patient",
              dob: "2023-05-02",
              relationship: "parent",
              version: 1,
            },
          ],
          patientsHasMore: more,
        },
      },
      headers: { "X-Has-More": String(more), "X-Page-Limit": "25" },
    });
  });
  await page.goto("/guardian/children");
  await expect(
    page.getByText("First Linked Patient", { exact: true }),
  ).toBeVisible();
  // Only the clinic links children, in person: no request list or form.
  await expect(
    page.getByText("Patient Addition Requests", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".guardian-child-registration")).toHaveCount(0);
  await expect(
    page.getByText("Older Linked Patient", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Load More Patients", exact: true })
    .click();
  await expect(
    page.getByText("Older Linked Patient", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("First Linked Patient", { exact: true }),
  ).toBeVisible();
});

for (const lang of ["en", "ar"] as const) {
  test(`${lang} linked children list only clinic links and contact edits are explicit`, async ({
    page,
  }) => {
    await bookingRequestFixture(page, {
      guardian: true,
      arabic: lang === "ar",
    });
    const writes: unknown[] = [];
    await page.route("**/api/v1/guardian/children**", async (route) => {
      if (route.request().method() === "PUT") {
        writes.push(route.request().postDataJSON());
        return route.fulfill({ json: { data: { id: "child", version: 8 } } });
      }
      return route.fulfill({
        json: {
          data: {
            patients: [
              {
                id: "child",
                name: "Linked Child",
                dob: "2023-05-02",
                relationship: "parent",
                phone: "01011111111",
                address: "Original address",
                verified: true,
                version: 7,
              },
            ],
            patientsHasMore: false,
          },
        },
        headers: { "X-Has-More": "false" },
      });
    });
    await page.goto("/guardian/children");
    await expect(
      page.getByText("Linked Child", { exact: true }).filter({ visible: true }),
    ).toHaveCount(1);
    // Guardians cannot submit or track addition requests.
    await expect(page.locator(".guardian-child-registration")).toHaveCount(0);
    await expect(
      page.getByText(
        lang === "ar" ? "طلبات الإضافة" : "Patient Addition Requests",
        { exact: true },
      ),
    ).toHaveCount(0);
    await expect(
      page.getByLabel(lang === "ar" ? "الهاتف" : "Phone", { exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("button", {
        name:
          lang === "ar"
            ? "تعديل بيانات التواصل للمريض Linked Child"
            : "Edit Contact Information for Linked Child",
        exact: true,
      })
      .click();
    await page
      .getByLabel(lang === "ar" ? "الهاتف" : "Phone", { exact: true })
      .fill("01022222222");
    await page
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toEqual({
      version: 7,
      phone: "01022222222",
      address: "Original address",
    });
    await expect(
      page.getByRole("textbox", {
        name: lang === "ar" ? "الاسم" : "Name",
        exact: true,
      }),
    ).toHaveCount(0);
  });
}
