import { test, expect } from "@playwright/test";
import { bookingRequestFixture } from "./booking-request-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

test("patient cards and request history paginate independently", async ({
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
          requests: [
            {
              id: more ? "pending" : "older-request",
              name: more
                ? "Completed Request Patient"
                : "Older Request Patient",
              status: more ? "verified" : "pending",
            },
          ],
          patientsHasMore: more,
          requestsHasMore: more,
        },
      },
      headers: { "X-Has-More": String(more), "X-Page-Limit": "25" },
    });
  });
  await page.goto("/guardian/children");
  await expect(
    page.getByText(
      "No pending requests in the loaded results. Load older requests to continue reviewing.",
      { exact: true },
    ),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Load More Requests", exact: true })
    .click();
  await page.locator(".guardian-child-request-history > summary").click();
  await expect(
    page.getByText("Older Request Patient", { exact: true }),
  ).toBeVisible();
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
  test(`${lang} linked identities are separate from requests and contact edits are explicit`, async ({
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
            requests: [
              {
                id: "original",
                name: "Linked Child",
                dob: "2023-05-02",
                relationship: "parent",
                status: "approved",
              },
              {
                id: "pending",
                name: "Pending Child",
                dob: "2024-02-02",
                relationship: "parent",
                status: "pending",
              },
            ],
            patientsHasMore: false,
            requestsHasMore: false,
          },
        },
        headers: { "X-Has-More": "false" },
      });
    });
    await page.goto("/guardian/children");
    await expect(
      page.getByText("Linked Child", { exact: true }).filter({ visible: true }),
    ).toHaveCount(1);
    await expect(
      page.getByText("Pending Child", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByLabel(lang === "ar" ? "الهاتف" : "Phone", { exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("button", {
        name:
          lang === "ar"
            ? "تعديل بيانات التواصل للمريض Linked Child"
            : "Edit contact information for Linked Child",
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
    const history = page.locator(".guardian-child-request-history");
    await history.locator("summary").click();
    await expect(
      history.getByText("Linked Child", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", {
        name: lang === "ar" ? "الاسم" : "Name",
        exact: true,
      }),
    ).toHaveCount(0);
    await page.locator(".guardian-child-registration > summary").click();
    await expect(
      page.getByRole("textbox", {
        name: lang === "ar" ? "الاسم" : "Name",
        exact: true,
      }),
    ).toBeVisible();
  });
}
