import { test, expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
const patients = ["Alpha", "Beta", "Gamma"].map((name, index) => ({
  id: name.toLowerCase(),
  name: `${name} Synthetic`,
  patientNumber: String(3100 + index),
  dob: "2023-05-01",
  gender: "female",
  phone: `0100000000${index}`,
  address: `${name} address`,
  contacts: [
    {
      name: `${name} contact`,
      phone: `0110000000${index}`,
      relationship: "Mother",
    },
  ],
  linkedGuardians: [],
  version: 1,
}));
function hold() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
async function choose(page: Page, name: string, keyboard = false) {
  const search = page.locator(".patient-file-search").getByRole("combobox");
  await search.fill(name);
  const option = page
    .getByRole("option")
    .filter({ hasText: `${name} Synthetic` });
  await expect(option).toBeVisible();
  if (keyboard) {
    await search.press("ArrowDown");
    await search.press("Enter");
  } else await option.click();
}
async function fixture(
  page: Page,
  role: "doctor" | "assistant",
  lang: "ar" | "en",
) {
  await serveRegistrationBuild(page);
  const key = createHash("sha256")
    .update(test.info().testId)
    .digest("hex")
    .slice(0, 16);
  const f = await receptionFixture(page, {
    role,
    lang,
    permissions: ["*"],
    path: `https://file-${key}.praxisrx.invalid/staff/patient-file`,
  });
  await page.route("**/api/v1/staff/patients?**", (route) => {
    const query = (
      new URL(route.request().url()).searchParams.get("search") || ""
    ).toLowerCase();
    return route.fulfill({
      json: {
        data: patients.filter((patient) =>
          patient.name.toLowerCase().includes(query),
        ),
      },
    });
  });
  await page.route(/\/api\/v1\/staff\/patients\/(alpha|beta|gamma)$/, (route) =>
    route.fulfill({
      json: {
        data: patients.find((patient) =>
          route
            .request()
            .url()
            .endsWith("/" + patient.id),
        ),
      },
    }),
  );
  await choose(page, "Alpha");
  await expect(page.locator(".file-details-facts")).toContainText(
    "Alpha address",
  );
  return f;
}

for (const role of ["doctor", "assistant"] as const)
  for (const lang of ["ar", "en"] as const)
    test(`${role} ${lang} keeps the patient file visible and reuses the details panel when search selects another patient`, async ({
      page,
    }) => {
      const f = await fixture(page, role, lang);
      const pending = hold();
      let requested = false;
      const layout = await page.locator(".file-tabs-layout").elementHandle();
      const details = await page
        .locator("#patient-file-details")
        .elementHandle();
      await page.route("**/api/v1/staff/patients/beta", async (route) => {
        requested = true;
        await pending.promise;
        await route.fallback();
      });
      try {
        await choose(page, "Beta", lang === "en");
        await expect.poll(() => requested).toBe(true);
        await expect(page.locator(".file-tabs-layout")).toBeVisible();
        await expect(page.locator(".file-details-facts")).toContainText(
          "Alpha address",
        );
        await expect(page.locator(".file-patient-context")).toContainText(
          "Alpha Synthetic",
        );
        await expect(page.locator(".file-tabs-layout")).toHaveAttribute(
          "inert",
          "",
        );
        expect(await layout!.evaluate((node) => node.isConnected)).toBe(true);
      } finally {
        pending.release();
      }
      await expect(page.locator(".file-details-facts")).toContainText(
        "Beta address",
      );
      await expect(page.locator(".file-patient-context")).toContainText(
        "Beta Synthetic",
      );
      await expect(page.locator(".file-details-layout")).toContainText(
        "Beta contact",
      );
      await expect(page.locator(".file-details-layout")).not.toContainText(
        "Alpha contact",
      );
      await expect(page.locator(".file-tabs-layout")).not.toHaveAttribute(
        "inert",
        "",
      );
      expect(await layout!.evaluate((node) => node.isConnected)).toBe(true);
      expect(await details!.evaluate((node) => node.isConnected)).toBe(true);
      expect(f.mutations).toHaveLength(0);
    });

test("a late patient-file response cannot replace the last search selection", async ({
  page,
}) => {
  const f = await fixture(page, "assistant", "ar");
  const pending = hold();
  let requested = false;
  await page.route("**/api/v1/staff/patients/beta", async (route) => {
    requested = true;
    await pending.promise;
    await route.fallback();
  });
  try {
    await choose(page, "Beta");
    await expect.poll(() => requested).toBe(true);
    await choose(page, "Gamma");
    await expect(page.locator(".file-details-facts")).toContainText(
      "Gamma address",
    );
  } finally {
    pending.release();
  }
  await expect(page.locator(".global-data-loading:visible")).toHaveCount(0);
  await expect(page.locator(".file-patient-context")).toContainText(
    "Gamma Synthetic",
  );
  await expect(page.locator(".file-details-layout")).toContainText(
    "Gamma contact",
  );
  await expect(page.locator(".file-details-layout")).not.toContainText(
    "Beta contact",
  );
  expect(f.mutations).toHaveLength(0);
});

test("a failed patient-file selection releases busy state and retry loads the requested patient", async ({
  page,
}) => {
  await fixture(page, "doctor", "en");
  let attempts = 0;
  await page.route("**/api/v1/staff/patients/beta", async (route) => {
    if (++attempts === 1)
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: "unavailable",
            message: "Synthetic patient unavailable",
          },
        },
      });
    await route.fallback();
  });
  await choose(page, "Beta");
  await expect(page.getByRole("alert")).toContainText(
    "Synthetic patient unavailable",
  );
  await expect(page.locator(".file-patient-context")).toHaveCount(0);
  await page.getByRole("alert").getByRole("button").click();
  await expect(page.locator(".file-details-facts")).toContainText(
    "Beta address",
  );
  await expect(page.locator(".file-tabs-layout")).not.toHaveAttribute(
    "inert",
    "",
  );
});
