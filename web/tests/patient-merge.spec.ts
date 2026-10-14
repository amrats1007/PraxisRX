import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
test.use({ serviceWorkers: "block" });
async function fixture(
  page: Page,
  permissions = ["patients.read", "patients.merge"],
  loseCurrentRead = false,
) {
  await page.addInitScript(() => {
    localStorage.setItem("praxisrx-language", "en");
    (window as any).mergeConnectionLoss = 0;
    window.addEventListener("praxisrx-connection", (e: any) => {
      if (e.detail === false) (window as any).mergeConnectionLoss++;
    });
  });
  const source = {
      id: "source",
      name: "Maya Hassan",
      dob: "2020-05-12",
      phone: "01000000000",
      address: "Old Garden",
      gender: "female",
      version: 1,
    },
    target = { ...source, id: "target", address: "Current Garden" };
  let revision = "review-1",
    merged = false,
    socket: WebSocketRoute | undefined;
  const posts: any[] = [],
    reads: string[] = [];
  await page.routeWebSocket("**/api/v1/staff/events", (r) => {
    socket = r;
  });
  await page.route("**/api/v1/**", async (r) => {
    const req = r.request(),
      u = new URL(req.url()),
      path = u.pathname.replace("/api/v1", "");
    reads.push(path);
    let data: any = [];
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = { clinic: { nameEn: "Synthetic clinic" }, policies: [] };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "staff",
          portal: "staff",
          workspaceRole: "assistant",
          name: "Merge staff",
          permissions,
        },
        csrf: "csrf",
        policiesAcknowledged: true,
      };
    else if (path === "/staff/patients") data = [source, target];
    else if (path === "/staff/patients/source/duplicates") data = [target];
    else if (path.includes("merge-preview"))
      data = {
        source,
        target,
        activeAppointments: [
          {
            id: "ap",
            patientId: "source",
            startAt: "2030-01-14T08:00:00Z",
            status: "scheduled",
          },
        ],
        openVisits: [],
        pendingTaskCounts: [
          {
            patientId: "source",
            kind: "followup",
            status: "pending",
            count: 1,
          },
        ],
        bindingDecisions: [
          {
            bindingId: "binding",
            contactName: "Mother",
            relationship: "parent",
          },
        ],
        conflicts: [],
        reviewToken: revision,
      };
    else if (path === "/staff/patients/source/merge") {
      posts.push({ body: req.postDataJSON(), headers: req.headers() });
      if (req.headers()["x-merge-review"] !== revision)
        return r.fulfill({
          status: 409,
          json: {
            error: { code: "merge_review_changed", message: "Review changed" },
          },
        });
      merged = true;
      data = { id: "source", targetId: "target" };
    } else if (path === "/staff/patients/source") {
      if (merged && loseCurrentRead) {
        loseCurrentRead = false;
        return r.abort("failed");
      }
      data = {
        ...source,
        canonicalId: merged ? "target" : undefined,
        history: [],
        duplicates: [target],
      };
    }
    await r.fulfill({
      json: { data },
      headers: {
        "X-Has-More": "false",
        "X-Page-Limit": "25",
        "X-Page-Offset": "0",
      },
    });
  });
  await page.goto("/staff/patient-merge");
  return {
    posts,
    reads,
    change() {
      revision = "review-2";
      socket?.send(
        JSON.stringify({ action: "patient.merge", resource: "another-child" }),
      );
    },
  };
}
async function selectPair(page: Page) {
  const source = page.getByRole("group", { name: "Source file" }),
    target = page.getByRole("group", { name: "Reference file" });
  await source.getByRole("combobox").fill("Maya");
  await source.getByRole("option").filter({ hasText: "Old Garden" }).click();
  await target.getByRole("combobox").fill("Maya");
  await target
    .getByRole("option")
    .filter({ hasText: "Current Garden" })
    .click();
  await page
    .getByRole("button", { name: "Review selected files", exact: true })
    .click();
}
test("merge compares files and requires every reasoned original-family decision without identity lookup", async ({
  page,
}) => {
  const f = await fixture(page);
  await selectPair(page);
  await expect(
    page.getByRole("heading", { name: "Reviewed comparison" }),
  ).toBeVisible();
  await expect(page.getByText("Mother", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirm reviewed merge", exact: true }),
  ).toBeDisabled();
  await page
    .getByLabel("Merge reason", { exact: true })
    .fill("Registry verified the same child");
  await page.getByLabel("Decision for Mother").selectOption("retain-source");
  await page
    .getByLabel("Decision reason for Mother")
    .fill("Keep original child proof only");
  await page
    .getByRole("button", { name: "Confirm reviewed merge", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Merge confirmed" }),
  ).toBeVisible();
  expect(f.posts).toHaveLength(1);
  expect(f.posts[0].body).toEqual({
    targetId: "target",
    version: 1,
    reason: "Registry verified the same child",
    bindingResolutions: [
      {
        bindingId: "binding",
        action: "retain-source",
        reason: "Keep original child proof only",
      },
    ],
  });
  expect(f.posts[0].headers["x-merge-review"]).toBe("review-1");
  expect(
    f.reads.some((x) => x === "/staff/guardians" || x === "/staff/bindings"),
  ).toBe(false);
});
test("merge live changed comparison requires reload and preserves deliberate reasons", async ({
  page,
}) => {
  const f = await fixture(page, [
    "patients.read",
    "patients.merge",
    "settings.manage",
  ]);
  await selectPair(page);
  await page
    .getByLabel("Merge reason", { exact: true })
    .fill("Verified duplicate");
  await page.getByLabel("Decision for Mother").selectOption("retain-source");
  await page
    .getByLabel("Decision reason for Mother")
    .fill("Retain original evidence");
  f.change();
  await expect(
    page.getByText("Files or obligations changed; review again", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirm reviewed merge", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Review selected files", exact: true })
    .click();
  await expect(page.getByLabel("Merge reason", { exact: true })).toHaveValue(
    "Verified duplicate",
  );
  await page
    .getByRole("button", { name: "Open administration workspace" })
    .click();
  await page.getByRole("button", { name: "Return to my workspace" }).click();
  await page
    .getByRole("button", { name: "Merge patient files", exact: true })
    .click();
  await expect(page.getByLabel("Merge reason", { exact: true })).toHaveValue(
    "Verified duplicate",
  );
  expect(f.posts).toHaveLength(0);
});
test("merge-only account cannot open protected patient comparison", async ({
  page,
}) => {
  const f = await fixture(page, ["patients.merge"]);
  await expect(
    page.getByRole("heading", { name: "Patient merge", exact: true }),
  ).toHaveCount(0);
  expect(f.reads.some((x) => x.startsWith("/staff/patients"))).toBe(false);
});

test("confirmed merge with lost outcome read verifies the same receipt without another merge", async ({
  page,
}) => {
  const f = await fixture(page, ["patients.read", "patients.merge"], true);
  await selectPair(page);
  await page
    .getByLabel("Merge reason", { exact: true })
    .fill("Verified same child");
  await page.getByLabel("Decision for Mother").selectOption("retain-source");
  await page.getByLabel("Decision reason for Mother").fill("Source proof");
  await page
    .getByRole("button", { name: "Confirm reviewed merge", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).mergeConnectionLoss))
    .toBeGreaterThan(0);
  await expect(
    page.getByRole("button", {
      name: "Retry same attempt and review outcome",
      exact: true,
    }),
  ).toBeEnabled({ timeout: 20000 });
  await expect(
    page.getByRole("status").filter({ hasText: "Merge confirmed" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Retry same attempt and review outcome",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Merge confirmed" }),
  ).toBeVisible();
  expect(f.posts).toHaveLength(1);
});
