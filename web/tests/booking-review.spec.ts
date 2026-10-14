import { test, expect, type Page } from "@playwright/test";
import { bookingRequestFixture } from "./booking-request-fixture";
test.use({ serviceWorkers: "block" });
async function open(page: Page) {
  await expect(
    page.getByRole("button", { name: "Review request", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Review request", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
}
test("reviewer approves only after available slot recheck", async ({
  page,
}) => {
  const fixture = await bookingRequestFixture(page);
  await open(page);
  await expect(
    page.getByText("Cough for two days", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Confirm appointment", exact: true })
    .click();
  await expect.poll(() => fixture.posts.length).toBe(1);
  expect(fixture.posts[0].path).toBe("/staff/booking-requests/request/approve");
  expect(fixture.posts[0].body.version).toBe(1);
  expect(fixture.slotReads()).toBeGreaterThanOrEqual(2);
  await expect(
    page.getByText("Booking confirmed", { exact: true }),
  ).toBeVisible();
});
test("occupied requested slot keeps pending and offers alternatives", async ({
  page,
}) => {
  const fixture = await bookingRequestFixture(page, { occupied: true });
  await open(page);
  await expect(
    page.getByRole("button", { name: "Confirm appointment", exact: true }),
  ).toBeDisabled();
  await page.locator(".booking-request-alternatives button").first().click();
  await page
    .getByLabel("Reason / agreement with the guardian", { exact: true })
    .fill("Guardian agreed to the alternative time");
  await page
    .getByLabel("Guardian agreed to this alternative", { exact: true })
    .check();
  await page
    .getByRole("button", { name: "Confirm appointment", exact: true })
    .click();
  await expect.poll(() => fixture.posts.length).toBe(1);
  expect(fixture.posts[0].body).toMatchObject({
    startAt: "2030-01-14T10:00:00Z",
    reason: "Guardian agreed to the alternative time",
  });
});
test("expired request cannot be confirmed", async ({ page }) => {
  const fixture = await bookingRequestFixture(page, { expired: true });
  await page.getByLabel("Request status", { exact: true }).selectOption("all");
  await open(page);
  await expect(
    page.getByRole("button", { name: "Confirm appointment", exact: true }),
  ).toHaveCount(0);
  expect(fixture.posts).toHaveLength(0);
});
test("review-only permission can read requests and reject but cannot approve", async ({
  page,
}) => {
  const fixture = await bookingRequestFixture(page, { reviewOnly: true });
  await open(page);
  await expect(
    page.getByRole("button", { name: "Confirm appointment", exact: true }),
  ).toHaveCount(0);
  await page
    .getByLabel("Reason / agreement with the guardian", { exact: true })
    .fill("Family chose not to proceed");
  await page
    .getByRole("button", { name: "Reject request", exact: true })
    .click();
  await expect.poll(() => fixture.posts.length).toBe(1);
  expect(fixture.posts[0].path).toBe("/staff/booking-requests/request/reject");
});
test("stale version requires explicit review and keeps entered reason", async ({
  page,
}) => {
  const fixture = await bookingRequestFixture(page, { stale: true });
  await open(page);
  await page
    .getByLabel("Reason / agreement with the guardian", { exact: true })
    .fill("Preserve this review note");
  await page
    .getByRole("button", { name: "Confirm appointment", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Use reviewed current version",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Reason / agreement with the guardian", { exact: true }),
  ).toHaveValue("Preserve this review note");
  await page
    .getByRole("button", { name: "Use reviewed current version", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm appointment", exact: true })
    .click();
  await expect.poll(() => fixture.posts.length).toBe(2);
  expect(fixture.posts[1].body.version).toBe(2);
});
for (const failure of ["binding", "policy"]) {
  test(`approval cannot bypass current ${failure} authority`, async ({
    page,
  }) => {
    const fixture = await bookingRequestFixture(page, { failure });
    await open(page);
    await page
      .getByRole("button", { name: "Confirm appointment", exact: true })
      .click();
    await expect(
      page.getByText("Current original guardian authority is unavailable", {
        exact: true,
      }),
    ).toBeVisible();
    expect(fixture.current().status).toBe("pending");
  });
}

test("request expiring during approval returns no confirmation", async ({
  page,
}) => {
  const fixture = await bookingRequestFixture(page, {
    expireDuringApproval: true,
  });
  await open(page);
  await page
    .getByRole("button", { name: "Confirm appointment", exact: true })
    .click();
  await expect(
    page.getByText("The request expired; no appointment was created", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText("Booking confirmed", { exact: true }),
  ).toHaveCount(0);
  expect(fixture.posts).toHaveLength(1);
  expect(fixture.current().appointmentId).toBeUndefined();
});
for (const cancelled of [false, true])
  test(`uncertain approval replays its exact key and reviews current appointment ${cancelled ? "cancelled" : "scheduled"} state`, async ({
    page,
  }) => {
    const fixture = await bookingRequestFixture(page, {
      uncertain: true,
      cancelAfterUncertain: cancelled,
    });
    await open(page);
    await page
      .getByRole("button", { name: "Confirm appointment", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Replay same request", exact: true }),
    ).toBeEnabled();
    await page
      .getByRole("button", { name: "Replay same request", exact: true })
      .click();
    await expect.poll(() => fixture.posts.length).toBe(2);
    expect(fixture.posts[1].key).toBe(fixture.posts[0].key);
    expect(fixture.posts[1].body).toEqual(fixture.posts[0].body);
    if (cancelled) {
      await expect(
        page.getByText(
          "The earlier approval is recorded; review the appointment's current state",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        page.getByText("Booking confirmed", { exact: true }),
      ).toHaveCount(0);
    } else
      await expect(
        page.getByText("Booking confirmed", { exact: true }),
      ).toBeVisible();
  });
