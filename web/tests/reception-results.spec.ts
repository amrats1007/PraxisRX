import { test, expect } from "@playwright/test";
import { preparationFixture } from "./reception-preparation-fixture";
const external = {
  id: "external-a",
  patientId: "source-child",
  visitId: "visit-a",
  name: "Synthetic CBC",
  category: "laboratory",
  status: "captured",
  recordId: "record-a",
  sourceId: "",
  result: { text: "Original result" },
  version: 4,
  restricted: false,
  attachmentIds: ["file-a"],
};
test("pending result cannot be signed by receptionist", async ({ page }) => {
  await preparationFixture(page, ["results.capture"], true);
  await expect(
    page.getByRole("button", { name: "Capture external result", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Review and approve result",
      exact: true,
    }),
  ).toHaveCount(0);
});
test("authorized external review and correction use dedicated current versions", async ({
  page,
}) => {
  const calls = await preparationFixture(
    page,
    ["results.capture", "clinical.sign", "clinical.read"],
    true,
  );
  let current = { ...external };
  await page.route("**/api/v1/staff/external-results**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (req.method() === "POST") {
      calls.push({
        path,
        method: "POST",
        body: req.postDataJSON(),
        key: req.headers()["idempotency-key"],
      });
      if (path.endsWith("/review"))
        current = { ...current, status: "reviewed_signed", version: 5 };
      if (path.endsWith("/correct"))
        current = {
          ...current,
          id: "external-b",
          sourceId: "external-a",
          status: "captured",
          version: 1,
          result: req.postDataJSON().result,
        };
    }
    return route.fulfill({
      json: {
        data: path === "/api/v1/staff/external-results" ? [current] : current,
      },
    });
  });
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    page.getByText("Original result", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Review and approve result", exact: true })
    .click();
  await expect(
    page.getByText("reviewed_signed", { exact: false }),
  ).toBeVisible();
  expect(calls.find((x) => x.path.endsWith("/review"))?.body).toEqual({
    version: 4,
    restricted: false,
  });
  await page
    .getByRole("button", { name: "Correct external result", exact: true })
    .click();
  await page
    .getByLabel("Result text (optional for document)")
    .fill("Corrected result");
  await page
    .getByLabel("Correction reason", { exact: true })
    .fill("Correct laboratory transcription");
  await page
    .getByRole("button", { name: "Save correction for review" })
    .click();
  await expect(
    page.getByText("Corrected result", { exact: true }),
  ).toBeVisible();
  expect(calls.find((x) => x.path.endsWith("/correct"))?.body.version).toBe(5);
  expect(
    calls.some((x) => /records.*(sign|amend|print)/.test(x.path)),
  ).toBeFalsy();
});
test("external upload lost response reuses file and key and reloads version", async ({
  page,
}) => {
  await preparationFixture(
    page,
    ["results.capture", "attachments.upload"],
    true,
  );
  let count = 0;
  const uploads: any[] = [];
  await page.route("**/api/v1/staff/external-results**", (route) =>
    route.fulfill({
      json: {
        data: new URL(route.request().url()).pathname.endsWith(
          "/external-results",
        )
          ? [external]
          : external,
      },
    }),
  );
  await page.route("**/api/v1/staff/attachments", async (route) => {
    uploads.push({
      key: route.request().headers()["idempotency-key"],
      body: route.request().postData(),
    });
    if (++count === 1) return route.abort("failed");
    return route.fulfill({ json: { data: { id: "file-new" } } });
  });
  await page.evaluate(() => (window as any).preparationRefresh());
  await page.getByLabel("Result document", { exact: true }).setInputFiles({
    name: "synthetic.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 synthetic"),
  });
  await page.getByRole("button", { name: "Upload result document" }).click();
  await expect(
    page.getByRole("button", { name: "Retry same upload" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Retry same upload" }).click();
  await expect.poll(() => uploads.length).toBe(2);
  expect(uploads[1].key).toBe(uploads[0].key);
  expect(uploads[1].body).toContain("external-a");
  expect(uploads[1].body).toContain("source-child");
  expect(uploads[1].body).toContain("%PDF-1.4 synthetic");
});
test("existing doctor clinical records route uses external review instead of generic sign or print", async ({
  page,
}) => {
  const calls = await preparationFixture(
    page,
    [
      "clinical.read",
      "clinical.sign",
      "clinical.write",
      "results.capture",
      "records.print",
    ],
    "clinical",
  );
  await page.route("**/api/v1/staff/records?*", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "record-a",
            patientId: "source-child",
            kind: "external_test_result",
            status: "draft",
            version: 1,
            body: { externalResultId: "external-a" },
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/staff/external-results/external-a", (route) =>
    route.fulfill({ json: { data: external } }),
  );
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    page.getByRole("button", {
      name: "Review and approve result",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Sign record", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Revise draft", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Print", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "View / download original document · file-a",
    }),
  ).toBeVisible();
});
test("sign-only reviewer retains server restriction and avoids generic clinical reads", async ({
  page,
}) => {
  const calls = await preparationFixture(page, ["clinical.sign"], true);
  const review: any[] = [];
  await page.route("**/api/v1/staff/external-results**", (route) => {
    if (route.request().method() === "POST") {
      review.push(route.request().postDataJSON());
      return route.fulfill({
        json: {
          data: { ...external, restricted: true, status: "reviewed_signed" },
        },
      });
    }
    return route.fulfill({
      json: {
        data: new URL(route.request().url()).pathname.endsWith(
          "/external-results",
        )
          ? [{ ...external, restricted: true }]
          : { ...external, restricted: true },
      },
    });
  });
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    page.getByText("Result remains restricted", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Guardian visibility" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Review and approve result", exact: true })
    .click();
  await expect.poll(() => review.length).toBe(1);
  expect(review[0]).toEqual({ version: 4, restricted: true });
  expect(
    calls.some((c) =>
      /\/(records|test-orders|patients|clinical-master-data)/.test(c.path),
    ),
  ).toBeFalsy();
});
test("ordered result upload uses its exact order and shared retry attempt", async ({
  page,
}) => {
  await preparationFixture(
    page,
    ["results.capture", "attachments.upload"],
    true,
  );
  await page.route("**/api/v1/staff/test-orders?*", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "order-a",
            patientId: "source-child",
            name: "Ordered CBC",
            status: "ordered",
            version: 2,
          },
        ],
      },
    }),
  );
  let count = 0;
  const posts: any[] = [];
  await page.route("**/api/v1/staff/attachments", (route) => {
    posts.push({
      key: route.request().headers()["idempotency-key"],
      body: route.request().postData(),
    });
    return ++count === 1
      ? route.abort("failed")
      : route.fulfill({ json: { data: { id: "ordered-file" } } });
  });
  await page.evaluate(() => (window as any).preparationRefresh());
  await page
    .getByLabel("Result document", { exact: true })
    .setInputFiles({
      name: "ordered.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 ordered"),
    });
  await page
    .getByRole("button", { name: "Upload result document", exact: true })
    .click();
  await page.getByRole("button", { name: "Retry same upload" }).click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1].key).toBe(posts[0].key);
  expect(posts[1].body).toContain('name="testOrderId"');
  expect(posts[1].body).toContain("order-a");
  expect(posts[1].body).not.toContain('name="externalResultId"');
});
