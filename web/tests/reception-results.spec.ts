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
test("pending result can be captured but cannot be signed by receptionist", async ({
  page,
}) => {
  const calls = await preparationFixture(
    page,
    ["results.capture", "results.create"],
    true,
  );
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
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    page.getByText("Original result", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Capture external result", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Review and approve result",
      exact: true,
    }),
  ).toHaveCount(0);
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
});

test("result edit permission allows correction but does not grant new result creation", async ({
  page,
}) => {
  await preparationFixture(page, ["results.capture"], true);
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
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    page.getByRole("button", { name: "Correct external result", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Capture external result", exact: true }),
  ).toHaveCount(0);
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
  await page.getByRole("button", { name: "Edit", exact: true }).click();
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
  await page.evaluate(() => {
    const nativeFetch = window.fetch.bind(window);
    (window as any).observedUploadFiles = [];
    window.fetch = async (input, init) => {
      if (
        String(input).endsWith("/staff/attachments") &&
        init?.body instanceof FormData
      ) {
        const file = init.body.get("file");
        (window as any).observedUploadFiles.push({
          key: new Headers(init.headers).get("Idempotency-Key"),
          patientId: init.body.get("patientId"),
          externalResultId: init.body.get("externalResultId"),
          name: file instanceof File ? file.name : "",
          bytes: file instanceof File ? await file.text() : "",
        });
      }
      return nativeFetch(input, init);
    };
  });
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
  const observed = await page.evaluate(
    () => (window as any).observedUploadFiles,
  );
  expect(observed).toHaveLength(2);
  expect(observed[1]).toEqual(observed[0]);
  expect(observed[1]).toMatchObject({
    patientId: "source-child",
    externalResultId: "external-a",
    name: "synthetic.pdf",
    bytes: "%PDF-1.4 synthetic",
  });
  expect(observed[1].key).toBe(uploads[1].key);
});
test("doctor result workspace reviews an existing external result through its dedicated command", async ({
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
    true,
  );
  await page.route("**/api/v1/staff/external-results**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST") {
      calls.push({
        path,
        method: "POST",
        body: request.postDataJSON(),
        key: request.headers()["idempotency-key"],
      });
      return route.fulfill({
        json: { data: { ...external, status: "reviewed_signed", version: 5 } },
      });
    }
    return route.fulfill({
      json: {
        data: path.endsWith("/external-results") ? [external] : external,
      },
    });
  });
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    page.getByRole("button", {
      name: "Review and approve result",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Review and approve result", exact: true })
    .click();
  await expect
    .poll(() => calls.filter((call) => call.method === "POST").length)
    .toBe(1);
  expect(calls.find((call) => call.method === "POST")).toMatchObject({
    path: "/api/v1/staff/external-results/external-a/review",
    body: { version: 4 },
  });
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
    ["results.create", "attachments.upload"],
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
  await page.getByLabel("Result document", { exact: true }).setInputFiles({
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

for (const category of ["laboratory", "lab"]) {
  test(`fix1 correction clears text and preserves valid category ${category}`, async ({
    page,
  }) => {
    await preparationFixture(page, ["results.capture", "clinical.sign"], true);
    const ancestor = {
      ...external,
      category,
      result: { text: "Wrong text", extra: "preserve" },
    };
    let current: any = structuredClone(ancestor);
    const posts: any[] = [];
    await page.route("**/api/v1/staff/external-results**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON();
        posts.push({ path, body });
        if (path.endsWith("/correct"))
          current = {
            ...current,
            id: "child",
            sourceId: ancestor.id,
            status: "captured",
            version: 1,
            result: body.result,
          };
        if (path.endsWith("/review"))
          current = { ...current, status: "reviewed_signed", version: 2 };
      }
      return route.fulfill({
        json: {
          data: path.endsWith("/external-results") ? [current] : current,
        },
      });
    });
    await page.evaluate(() => (window as any).preparationRefresh());
    await page
      .getByRole("button", { name: "Correct external result", exact: true })
      .click();
    await expect(
      page.getByLabel("Result text (optional for document)"),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.getByLabel("Category", { exact: true })).toHaveValue(
      category,
    );
    await page.getByLabel("Result text (optional for document)").fill("");
    await page
      .getByLabel("Correction reason", { exact: true })
      .fill("Remove incorrect transcription");
    await page
      .getByRole("button", { name: "Save correction for review" })
      .click();
    await expect
      .poll(() => posts.filter((p) => p.path.endsWith("/correct")).length)
      .toBe(1);
    expect(posts[0].body.result).toEqual({ extra: "preserve", text: "" });
    expect(posts[0].body.category).toBe(category);
    await page
      .getByRole("button", { name: "Review and approve result", exact: true })
      .click();
    await expect.poll(() => current.status).toBe("reviewed_signed");
    expect(current.result).toEqual({ extra: "preserve", text: "" });
    expect(ancestor.result).toEqual({ text: "Wrong text", extra: "preserve" });
    await expect(page.getByText("Wrong text", { exact: true })).toHaveCount(0);
  });
}

const recoveryCases = [
  ["result.capture", "external:source-child:visit-a", "external-a"],
  ["result.correct", "external:external-a", "child"],
  ["result.review", "external-review:external-a", "external-a"],
  ["result.review.visibility", "external-review:external-a", "external-a"],
  ["result.restrict", "external-restrict:external-a", "external-a"],
  ["external.upload", "external-upload:external-a", "file-a"],
  ["result.upload", "test-upload:order-a", "ordered-file"],
  ["result.correct", "results:source-child:test:order-a", "order-a"],
];
for (const [stage, key, id] of recoveryCases) {
  test(`fix1 ${stage} ${key} restores checked existing outcome only`, async ({
    page,
  }) => {
    const perms = [
      "results.capture",
      "attachments.upload",
      "clinical.sign",
      "clinical.restrict",
    ];
    if (stage === "result.capture") perms.push("results.create");
    if (stage === "result.review")
      perms.splice(perms.indexOf("clinical.restrict"), 1);
    await preparationFixture(page, perms, true);
    let current: any = { ...external, recordVersion: 2 };
    let fileOwner = "other-operator";
    const order = {
      id: "order-a",
      patientId: "source-child",
      visitId: "visit-a",
      name: "Ordered CBC",
      status: "result_received",
      version: 3,
      result: { text: "existing" },
    };
    await page.route("**/api/v1/staff/test-orders**", (route) =>
      route.fulfill({
        json: {
          data: new URL(route.request().url()).pathname.endsWith("/test-orders")
            ? [order]
            : order,
        },
      }),
    );
    await page.route("**/api/v1/staff/external-results**", (route) =>
      route.fulfill({
        json: {
          data: new URL(route.request().url()).pathname.endsWith(
            "/external-results",
          )
            ? [current]
            : new URL(route.request().url()).pathname.endsWith("/child")
              ? { ...current, id: "child", sourceId: "external-a", version: 1 }
              : current,
        },
      }),
    );
    await page.route("**/api/v1/staff/attachments?*", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "file-a",
              patientId: "source-child",
              recordId: null,
              testOrderId: null,
              threadId: null,
              uploadedBy: fileOwner,
              name: "lab.pdf",
            },
            {
              id: "ordered-file",
              patientId: "source-child",
              recordId: null,
              testOrderId: "order-a",
              threadId: null,
              uploadedBy: fileOwner,
              name: "ordered.pdf",
            },
          ],
        },
      }),
    );
    await page.evaluate(() => (window as any).preparationRefresh());
    await expect(
      page.getByText("Original result", { exact: true }),
    ).toBeVisible();
    await page.evaluate(
      ({ stage, key }) => {
        const drafts = (window as any).preparationDrafts.current;
        drafts[key] ||= {
          key,
          context: { patientId: "source-child", visitId: "visit-a" },
          sections: {},
          attempts: {},
          versions: {},
          completedStages: [],
        };
        drafts[key].attempts[stage] = {
          status: "uncertain",
          path: "/private",
          method: "POST",
          body: { text: "revoked-body" },
          result: { private: "revoked-result" },
          idempotencyKey: "revoked-nonce",
        };
        (window as any).preparationPermissions(["queue.read"]);
      },
      { stage, key },
    );
    expect(
      await page.evaluate(() =>
        JSON.stringify((window as any).preparationDrafts.current),
      ),
    ).not.toMatch(/revoked-body|revoked-result|revoked-nonce/);
    await page.evaluate(
      (perms) => (window as any).preparationPermissions(perms),
      perms,
    );
    if (key.startsWith("external:source"))
      await page
        .getByRole("button", { name: "Capture external result", exact: true })
        .click();
    if (stage === "result.restrict")
      await page
        .locator("summary")
        .filter({ hasText: "Guardian visibility" })
        .click();
    await page.getByLabel("Existing record ID", { exact: true }).fill(id);
    await page
      .getByRole("button", { name: "Check existing record", exact: true })
      .click();
    if (stage.endsWith("upload")) {
      await expect(
        page.getByText(/Existing record does not match/),
      ).toBeVisible();
      await expect(
        page.getByRole("button", {
          name: "Adopt checked existing record",
          exact: true,
        }),
      ).toHaveCount(0);
      fileOwner = "synthetic";
      await page
        .getByRole("button", { name: "Check existing record", exact: true })
        .click();
    }
    if (stage === "result.review") {
      current = { ...current, version: 5, status: "reviewed_signed" };
      await page
        .getByRole("button", {
          name: "Adopt checked existing record",
          exact: true,
        })
        .click();
      await expect(
        page.getByText(
          "Record changed; review its current audited outcome before adopting.",
          { exact: true },
        ),
      ).toBeVisible();
      expect(
        await page.evaluate(
          ({ key, stage }) =>
            (window as any).preparationDrafts.current[key].versions[
              "reviewRequired:" + stage
            ],
          { key, stage },
        ),
      ).toBe(1);
    }
    await page
      .getByRole("button", {
        name: "Adopt checked existing record",
        exact: true,
      })
      .click();
    await expect(
      page.getByLabel("Existing record ID", { exact: true }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(
        ({ key, stage }) =>
          (window as any).preparationDrafts.current[key].versions[
            "reviewRequired:" + stage
          ],
        { key, stage },
      ),
    ).toBeUndefined();
  });
}
