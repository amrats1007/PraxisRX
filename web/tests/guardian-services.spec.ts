import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

const patients = [
  { id: "first", name: "First Child", dob: "2023-01-01" },
  { id: "second", name: "Second Child", dob: "2024-01-01" },
];

async function services(
  page: Page,
  area: "documents" | "finance",
  options: {
    lang?: "ar" | "en";
    childrenError?: boolean;
    secondPage?: boolean;
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript((lang) => {
    localStorage.setItem("praxisrx-language", lang);
    localStorage.setItem("praxisrx-theme", "light");
  }, options.lang || "en");
  const reads: string[] = [];
  const posts: Record<string, unknown>[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/v1", "");
    reads.push(path + url.search);
    let data: unknown = [];
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        guardianPortalEnabled: true,
        clinic: { nameEn: "Synthetic clinic", nameAr: "عيادة اصطناعية" },
        policies: [],
        schedule: {},
        visitTypes: [],
      };
    else if (path.endsWith("/application-access"))
      data = [
        "patients",
        "guardians",
        "appointments",
        "clinical",
        "results",
        "documents",
        "payments",
        "charges",
        "refunds",
        "chat",
        "attachments",
      ].map((id) => ({
        id,
        closed: false,
        version: 1,
        canClose: false,
        canOpen: false,
      }));
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "guardian",
          name: "Synthetic Guardian",
          portal: "guardian",
          permissions: [],
        },
        csrf: "synthetic",
        policiesAcknowledged: true,
      };
    else if (path === "/guardian/children") {
      if (options.childrenError)
        return route.fulfill({
          status: 503,
          json: {
            error: { code: "unavailable", message: "Children unavailable" },
          },
        });
      const continuation = Number(url.searchParams.get("offset")) > 0;
      return route.fulfill({
        json: {
          data: {
            patients: options.secondPage
              ? [patients[continuation ? 1 : 0]]
              : patients,
            requests: [],
          },
        },
        headers: {
          "X-Has-More": String(!!options.secondPage && !continuation),
          "X-Page-Limit": "1",
        },
      });
    } else if (path === "/guardian/print-artifacts") {
      const id = url.searchParams.get("patientId");
      const continuation = Number(url.searchParams.get("offset")) > 0;
      data =
        id === "first"
          ? [
              {
                id: continuation ? "older-pdf" : "first-pdf",
                patientId: id,
                recordId: "record-first",
                templateId: "template",
                templateVersion: 1,
                recordVersion: continuation ? 1 : 2,
                hash: "synthetic",
                createdAt: "2026-10-12T08:00:00Z",
              },
            ]
          : [];
      return route.fulfill({
        json: { data },
        headers: {
          "X-Has-More": String(id === "first" && !continuation),
          "X-Page-Limit": "1",
        },
      });
    } else if (path === "/guardian/financial-summary")
      data = {
        chargesMinor: 20000,
        receiptsMinor: 10000,
        refundsMinor: 2000,
        accountBalanceMinor: 12000,
        chargeOutstandingMinor: 10000,
        unallocatedCreditMinor: 0,
      };
    else if (path === "/guardian/payments") {
      const continuation = Number(url.searchParams.get("offset")) > 0;
      return route.fulfill({
        json: {
          data: [
            {
              id: continuation ? "older-payment" : "recent-payment",
              amountMinor: 10000,
              reference: continuation ? "Old receipt" : "Recent receipt",
              method: "cash",
              createdAt: "2026-10-12T08:00:00Z",
            },
          ],
        },
        headers: { "X-Has-More": String(!continuation), "X-Page-Limit": "1" },
      });
    } else if (
      path === "/guardian/refunds" &&
      route.request().method() === "POST"
    ) {
      posts.push(route.request().postDataJSON());
      data = { id: "refund", status: "requested" };
    } else if (path === "/guardian/policies") data = { policies: [] };
    return route.fulfill({ json: { data } });
  });
  await page.goto("/guardian/" + area);
  if (!options.childrenError)
    await expect(
      page.getByLabel(options.lang === "ar" ? "المريض" : "Patient", {
        exact: true,
      }),
    ).toBeVisible();
  return { reads, posts };
}

for (const area of ["documents", "finance"] as const) {
  test(`${area} restores patient on Back and Forward while the same page stays mounted`, async ({
    page,
  }) => {
    await services(page, area);
    const patient = page.getByLabel("Patient", { exact: true });
    await patient.selectOption("first");
    await page
      .locator(".sidebar nav")
      .getByRole("button", {
        name: area === "documents" ? /Documents/ : /Finance|Accounts/,
        exact: true,
      })
      .click();
    await patient.selectOption("second");
    await page.goBack();
    await expect(patient).toHaveValue("first");
    await page.goForward();
    await expect(patient).toHaveValue("second");
  });
}

test("documents explains the empty selection and keeps older issued files reachable", async ({
  page,
}) => {
  const { reads } = await services(page, "documents");
  await expect(
    page.getByRole("heading", {
      name: "Choose a patient to continue",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByLabel("Patient", { exact: true }).selectOption("first");
  await expect(page.locator(".guardian-patient-summary")).toContainText(
    "First Child",
  );
  await page
    .getByRole("button", { name: "Load older documents", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: /Download issued PDF/ }),
  ).toHaveCount(2);
  expect(
    reads.some((path) => path.includes("print-artifacts?patientId=first")),
  ).toBeTruthy();
  await page.getByLabel("Patient", { exact: true }).selectOption("second");
  await expect(
    page.getByText("No issued documents are available.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Download issued PDF/ }),
  ).toHaveCount(0);
});

test("documents guards a pending download and exposes its failure without losing the patient", async ({
  page,
}) => {
  await services(page, "documents");
  let finish: (() => void) | undefined;
  let calls = 0;
  await page.route(
    "**/api/v1/guardian/print-artifacts/first-pdf",
    async (route) => {
      calls++;
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      await route.fulfill({
        status: 503,
        json: {
          error: { code: "unavailable", message: "Synthetic download failure" },
        },
      });
    },
  );
  await page.getByLabel("Patient", { exact: true }).selectOption("first");
  const download = page.getByRole("button", { name: /Download issued PDF/ });
  await download.click();
  await expect(download).toBeDisabled();
  await expect.poll(() => calls).toBe(1);
  finish!();
  await expect(
    page.getByText("Synthetic download failure", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Patient", { exact: true })).toHaveValue(
    "first",
  );
  await expect(
    page.getByRole("button", { name: /Download issued PDF/ }),
  ).toBeEnabled();
});

test("refunds selects an older payment in place and clears the previous patient's draft", async ({
  page,
}) => {
  const { posts } = await services(page, "finance");
  await page.getByLabel("Patient", { exact: true }).selectOption("first");
  await page.getByRole("button", { name: "Refunds", exact: true }).click();
  await expect(
    page.getByText("There are no refund requests to display.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Load older payments", exact: true })
    .click();
  await page
    .getByLabel("Original payment", { exact: true })
    .selectOption("older-payment");
  await page.getByLabel("Amount (EGP)", { exact: true }).fill("20");
  await page
    .getByLabel("Reason", { exact: true })
    .fill("Synthetic refund reason");
  await page
    .locator(".guardian-finance form")
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({
    paymentId: "older-payment",
    amountMinor: 2000,
    reason: "Synthetic refund reason",
  });
  await page
    .getByLabel("Reason", { exact: true })
    .fill("Previous patient draft");
  await page.getByLabel("Patient", { exact: true }).selectOption("second");
  await expect(page.getByLabel("Reason", { exact: true })).toHaveValue("");
});

test("child fetch failure stays an error on documents", async ({ page }) => {
  await services(page, "documents", { childrenError: true });
  await expect(
    page.getByRole("alert").filter({ hasText: "Children unavailable" }),
  ).toBeVisible();
  await expect(
    page.getByText("Choose a patient to continue", { exact: true }),
  ).toHaveCount(0);
});

test("documents carries a second-page patient into accounts and restores it on return", async ({
  page,
}) => {
  const { reads } = await services(page, "documents", { secondPage: true });
  await page
    .getByRole("button", { name: "Load more patients", exact: true })
    .click();
  await page.getByLabel("Patient", { exact: true }).selectOption("second");
  await page
    .locator(".sidebar nav")
    .getByRole("button", { name: /Finance|Accounts/ })
    .click();
  await expect(
    page.locator(".guardian-finance .guardian-patient-summary"),
  ).toContainText("Second Child");
  await expect
    .poll(() =>
      reads.some((path) => path.includes("financial-summary?patientId=second")),
    )
    .toBeTruthy();
  await page.goBack();
  await expect(page.getByLabel("Patient", { exact: true })).toHaveValue(
    "second",
  );
  await expect(
    page.locator(".guardian-documents .guardian-patient-summary"),
  ).toContainText("Second Child");
});

test("accounts blocks a context patient whose current link is unavailable", async ({
  page,
}) => {
  const { reads } = await services(page, "documents");
  await page.getByLabel("Patient", { exact: true }).selectOption("first");
  await page.route("**/api/v1/guardian/children**", (route) =>
    route.fulfill({
      json: { data: { patients: [patients[1]], requests: [] } },
    }),
  );
  await page
    .locator(".sidebar nav")
    .getByRole("button", { name: /Finance|Accounts/ })
    .click();
  await expect(
    page.getByText(/The selected patient is unavailable in your current links/),
  ).toBeVisible();
  await expect(page.locator(".guardian-finance .finance-context")).toHaveCount(
    0,
  );
  expect(
    reads.some((path) => path.includes("financial-summary?patientId=first")),
  ).toBeFalsy();
  await page.getByLabel("Patient", { exact: true }).selectOption("second");
  await expect(
    page.locator(".guardian-finance .guardian-patient-summary"),
  ).toContainText("Second Child");
});
