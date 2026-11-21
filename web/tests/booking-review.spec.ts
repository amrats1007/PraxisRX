import { test, expect } from "@playwright/test";
import { bookingRequestFixture } from "./booking-request-fixture";

test.use({ serviceWorkers: "block" });

for (const reviewOnly of [false, true])
  test(`removed booking review link returns ${reviewOnly ? "review-only" : "booking"} staff to reception without reading requests`, async ({
    page,
  }) => {
    const fixture = await bookingRequestFixture(page, { reviewOnly });
    await expect(page).toHaveURL(/\/staff\/reception$/);
    await expect(page.locator(".booking-review")).toHaveCount(0);
    await expect(
      page.locator(".reception-app-cards").getByRole("button", {
        name: "Booking request review",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Review Request", exact: true }),
    ).toHaveCount(0);
    expect(
      fixture.reads.filter((request) => request.includes("/booking-requests")),
    ).toEqual([]);
    expect(fixture.slotReads()).toBe(0);
    expect(fixture.posts).toEqual([]);
    expect(fixture.current().status).toBe("pending");
  });
