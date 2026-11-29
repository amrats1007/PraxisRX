import { test, expect } from "@playwright/test";
import { bookingRequestFixture } from "./booking-request-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

test("guardian records external test results like reception capture", async ({
  page,
}) => {
  const fixture = await bookingRequestFixture(page, { guardian: true });
  // Routes added after the fixture take priority over its catch-all.
  const uploads: { key: string; body: string }[] = [];
  await page.route("**/api/v1/guardian/booking-requests/files", (route) => {
    const request = route.request();
    uploads.push({
      key: request.headers()["idempotency-key"],
      body: request.postData() || "",
    });
    return route.fulfill({
      json: {
        data: {
          id: "file-" + uploads.length,
          name: "cbc.pdf",
          mediaType: "application/pdf",
          size: 9,
        },
      },
    });
  });
  await page.locator(".patient-picker select").selectOption("child");
  await page.getByLabel("Visit Type", { exact: true }).selectOption("consult");
  const send = page.getByRole("button", {
    name: "Send Booking Request",
    exact: true,
  });

  await page.getByRole("button", { name: "Add Test Result" }).click();
  const first = page.getByRole("group", { name: "Test 1", exact: true });
  // The same fields reception uses for an external result.
  for (const label of [
    "Test Name",
    "Category",
    "Result Source",
    "Provider",
    "Result",
    "Attachments",
  ])
    await expect(first.getByLabel(label, { exact: true })).toBeAttached();
  await expect(first.getByRole("textbox", { name: "Test Date" })).toBeVisible();
  await expect(first.getByLabel("Category", { exact: true })).toHaveValue(
    "laboratory",
  );

  // A started result needs a name and either a result or an attachment.
  await first.getByLabel("Test Name", { exact: true }).fill("CBC");
  await expect(send).toBeDisabled();
  await expect(
    first.getByText("Enter the test result or upload at least one attachment."),
  ).toBeVisible();
  await first.getByLabel("Attachments", { exact: true }).setInputFiles({
    name: "cbc.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n"),
  });
  await expect(send).toBeEnabled();
  await first.getByLabel("Provider", { exact: true }).fill("City Lab");
  await first.getByLabel("Result Source", { exact: true }).fill("Hospital");
  await first.getByRole("textbox", { name: "Test Date" }).fill("10/01/2030");
  await first.getByRole("textbox", { name: "Test Date" }).press("Tab");

  // A future test date is refused before sending.
  await page.getByRole("button", { name: "Add Test Result" }).click();
  const second = page.getByRole("group", { name: "Test 2", exact: true });
  await second.getByLabel("Test Name", { exact: true }).fill("Chest X-ray");
  await second.getByLabel("Category", { exact: true }).selectOption("imaging");
  await second.getByLabel("Result", { exact: true }).fill("Clear");
  await second.getByRole("textbox", { name: "Test Date" }).fill("20/01/2030");
  await second.getByRole("textbox", { name: "Test Date" }).press("Tab");
  await expect(send).toBeDisabled();
  await second.getByRole("textbox", { name: "Test Date" }).fill("");
  await second.getByRole("textbox", { name: "Test Date" }).press("Tab");
  await expect(send).toBeEnabled();

  // An untouched extra row is simply left out.
  await page.getByRole("button", { name: "Add Test Result" }).click();
  await send.click();
  await expect
    .poll(() =>
      fixture.posts.filter((post) => post.path === "/guardian/booking-requests"),
    )
    .toHaveLength(1);
  expect(uploads).toHaveLength(1);
  expect(uploads[0].key).toBeTruthy();
  expect(uploads[0].body).toContain('name="patientId"');
  expect(uploads[0].body).toContain('filename="cbc.pdf"');
  const sent = fixture.posts.find(
    (post) => post.path === "/guardian/booking-requests",
  )!;
  expect(sent.body.testResults).toEqual([
    {
      name: "CBC",
      category: "laboratory",
      testDate: "2030-01-10",
      source: "Hospital",
      provider: "City Lab",
      result: "",
      attachmentIds: ["file-1"],
    },
    {
      name: "Chest X-ray",
      category: "imaging",
      testDate: "",
      source: "",
      provider: "",
      result: "Clear",
      attachmentIds: [],
    },
  ]);
  await expect(page.getByRole("group", { name: "Test 1" })).toHaveCount(0);
});

test("guardian's own requests list the reported results and files", async ({
  page,
}) => {
  await bookingRequestFixture(page, { guardian: true });
  await page.route("**/api/v1/guardian/booking-requests?*", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "request",
            patientId: "child",
            patientName: "نورا محمد",
            guardianId: "guardian",
            guardianName: "محمد أحمد",
            startAt: "2030-01-14T09:00:00Z",
            dayOnly: true,
            visitType: "consult",
            priority: "normal",
            chiefComplaint: "",
            notes: "",
            status: "pending",
            effectiveStatus: "pending",
            version: 1,
            testResults: [
              {
                name: "CBC",
                category: "laboratory",
                testDate: "2030-01-10",
                source: "Hospital",
                provider: "City Lab",
                result: "Hb 11.2 g/dL",
                attachments: [
                  {
                    id: "f1",
                    name: "cbc.pdf",
                    mediaType: "application/pdf",
                    size: 9,
                  },
                ],
              },
            ],
          },
        ],
      },
    }),
  );
  await page.reload();
  const reported = page
    .locator(".guardian-booking-request-item")
    .getByRole("region", { name: "External Test Results" });
  await expect(reported.getByText("CBC", { exact: true })).toBeVisible();
  await expect(reported.getByText("Laboratory")).toBeVisible();
  await expect(reported.getByText("City Lab")).toBeVisible();
  await expect(reported.getByText("Hospital")).toBeVisible();
  await expect(reported.getByText("Hb 11.2 g/dL")).toBeVisible();
  await expect(
    reported.getByRole("button", { name: /cbc\.pdf/ }),
  ).toBeVisible();
});
