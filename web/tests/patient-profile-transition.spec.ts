import { test, expect, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { createHash } from "node:crypto";

test.use({ serviceWorkers: "block" });

const patients = ["Alpha", "Beta", "Gamma"].map((name, index) => ({
  id: name.toLowerCase(),
  name: `${name} Synthetic`,
  patientNumber: String(2100 + index),
  dob: "2023-05-01",
  gender: "female",
  phone: `0100000000${index}`,
  address: `${name} address`,
  version: 1,
}));

async function fixture(
  page: Page,
  role: "doctor" | "assistant",
  lang: "ar" | "en",
) {
  await serveRegistrationBuild(page);
  const f = await receptionFixture(page, {
    permissions: ["*"],
    role,
    lang,
    path: `https://profile-${createHash("sha256").update(test.info().testId).digest("hex").slice(0, 16)}.praxisrx.invalid/staff/patients`,
  });
  await page.route("**/api/v1/staff/patients?**", (route) =>
    route.fulfill({ json: { data: patients } }),
  );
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
  await page.route("**/api/v1/staff/patient-visit-history?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({
      json: {
        data: {
          counts: { all: 1, visit: 1, appointment: 0 },
          items: [
            {
              kind: "visit",
              id: `${query.get("patientId")}-visit`,
              patientId: query.get("patientId"),
              visitType: "exam",
              status: "completed",
              createdAt: "2026-10-01T08:00:00Z",
              notes: `${query.get("patientId")} visit notes`,
              registrationOrigin: "direct",
            },
          ],
          hasMore: false,
        },
      },
    });
  });
  await page.reload();
  await expect(page.locator(".patient-directory")).toContainText(
    "Gamma Synthetic",
  );
  await page
    .getByRole("button", { name: "Alpha Synthetic", exact: true })
    .click();
  await expect(page.locator(".patient-profile-summary")).toContainText(
    "Alpha address",
  );
  return {
    ...f,
    profile: page.locator(".patient-profile"),
    visitsLabel: lang === "ar" ? "الزيارات" : "Visits",
  };
}

function hold() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

for (const role of ["doctor", "assistant"] as const)
  for (const lang of ["ar", "en"] as const)
    test(`${role} ${lang} keeps patient details and tabs visible until the next identity and visit count are ready`, async ({
      page,
    }) => {
      const f = await fixture(page, role, lang);
      const profileRead = hold(),
        countRead = hold();
      let requested = false;
      let countRequested = false;
      await page.route("**/api/v1/staff/patients/beta", async (route) => {
        requested = true;
        await profileRead.promise;
        await route.fallback();
      });
      await page.route(
        "**/api/v1/staff/patient-visit-history?**",
        async (route) => {
          const query = new URL(route.request().url()).searchParams;
          if (query.get("patientId") === "beta" && query.get("limit") === "1") {
            countRequested = true;
            await countRead.promise;
          }
          await route.fallback();
        },
      );
      try {
        await page
          .getByRole("button", { name: "Beta Synthetic", exact: true })
          .click();
        await expect.poll(() => requested).toBe(true);
        await expect(f.profile.locator(".patient-profile-tabs")).toBeVisible();
        await expect(f.profile).toContainText("Alpha address");
        await expect(f.profile).not.toContainText("Beta address");
        await expect(f.profile).toHaveAttribute("inert", "");
        profileRead.release();
        await expect.poll(() => countRequested).toBe(true);
        await expect(f.profile).toContainText("Alpha address");
      } finally {
        profileRead.release();
        countRead.release();
      }
      await expect(f.profile).toContainText("Beta address");
      await expect(f.profile).not.toContainText("Alpha address");
      await expect(f.profile).not.toHaveAttribute("inert", "");
      expect(f.mutations).toHaveLength(0);
    });

test("switching patients from previous visits keeps the old panel until the new patient is ready", async ({
  page,
}) => {
  const f = await fixture(page, "assistant", "ar");
  await f.profile
    .getByRole("button", { name: f.visitsLabel, exact: true })
    .click();
  await expect(
    f.profile.locator(".patient-directory-visit-list"),
  ).toContainText("alpha visit notes");
  const pending = hold();
  let requested = false;
  await page.route("**/api/v1/staff/patients/beta", async (route) => {
    requested = true;
    await pending.promise;
    await route.fallback();
  });
  try {
    await page
      .getByRole("button", { name: "Beta Synthetic", exact: true })
      .click();
    await expect.poll(() => requested).toBe(true);
    await expect(f.profile.locator(".patient-profile-tabs")).toBeVisible();
    await expect(
      f.profile.locator(".patient-directory-visit-list"),
    ).toContainText("alpha visit notes");
    await expect(f.profile).toHaveAttribute("inert", "");
  } finally {
    pending.release();
  }
  await expect(f.profile.locator(".patient-profile-summary")).toContainText(
    "Beta address",
  );
  await expect(f.profile).not.toContainText("alpha visit notes");
});

test("opening previous visits retains basic details until the visit list is ready", async ({
  page,
}) => {
  const f = await fixture(page, "assistant", "ar");
  const pending = hold();
  let requested = false;
  await page.route(
    "**/api/v1/staff/patient-visit-history?**",
    async (route) => {
      const query = new URL(route.request().url()).searchParams;
      if (query.get("patientId") === "alpha" && query.get("limit") === "100") {
        requested = true;
        await pending.promise;
      }
      await route.fallback();
    },
  );
  try {
    await f.profile
      .getByRole("button", { name: f.visitsLabel, exact: true })
      .click();
    await expect.poll(() => requested).toBe(true);
    await expect(f.profile.locator(".patient-profile-summary")).toBeVisible();
    await expect(f.profile.locator(".patient-profile-tabs")).toBeVisible();
    await expect(f.profile).toHaveAttribute("inert", "");
  } finally {
    pending.release();
  }
  await expect(
    f.profile.locator(".patient-directory-visit-list"),
  ).toContainText("alpha visit notes");
  await expect(f.profile).not.toHaveAttribute("inert", "");
});

test("opening all visits retains basic details until the last page is ready", async ({
  page,
}) => {
  const f = await fixture(page, "assistant", "en");
  const pending = hold();
  let requestedLast = false;
  await page.route(
    "**/api/v1/staff/patient-visit-history?**",
    async (route) => {
      const query = new URL(route.request().url()).searchParams;
      if (query.get("limit") !== "100") return route.fallback();
      const last = query.get("offset") === "100";
      if (last) {
        requestedLast = true;
        await pending.promise;
      }
      await route.fulfill({
        headers: { "X-Has-More": String(!last), "X-Page-Limit": "100" },
        json: {
          data: {
            counts: { all: 2, visit: 2, appointment: 0 },
            items: [
              {
                kind: "visit",
                id: last ? "last-visit" : "first-visit",
                patientId: "alpha",
                visitType: "exam",
                status: "completed",
                createdAt: "2026-10-01T08:00:00Z",
                notes: last ? "last page notes" : "first page notes",
                registrationOrigin: "direct",
              },
            ],
          },
        },
      });
    },
  );
  try {
    await f.profile
      .getByRole("button", { name: f.visitsLabel, exact: true })
      .click();
    await expect.poll(() => requestedLast).toBe(true);
    await expect(f.profile.locator(".patient-profile-summary")).toBeVisible();
    await expect(f.profile).toHaveAttribute("inert", "");
    await expect(
      f.profile.locator(".patient-directory-visit-list"),
    ).not.toBeVisible();
  } finally {
    pending.release();
  }
  await expect(
    f.profile.locator(".patient-directory-visit-list"),
  ).toContainText("first page notes");
  await expect(
    f.profile.locator(".patient-directory-visit-list"),
  ).toContainText("last page notes");
  await expect(f.profile).not.toHaveAttribute("inert", "");
});

test("a late previous selection cannot replace the most recently selected patient", async ({
  page,
}) => {
  const f = await fixture(page, "doctor", "en");
  const pending = hold();
  let requested = false;
  await page.route("**/api/v1/staff/patients/beta", async (route) => {
    requested = true;
    await pending.promise;
    await route.fallback();
  });
  try {
    await page
      .getByRole("button", { name: "Beta Synthetic", exact: true })
      .click();
    await expect.poll(() => requested).toBe(true);
    await page
      .getByRole("button", { name: "Gamma Synthetic", exact: true })
      .click();
    await expect(f.profile).toContainText("Gamma address");
  } finally {
    pending.release();
  }
  await expect(page.locator(".global-data-loading:visible")).toHaveCount(0);
  await expect(f.profile).toContainText("Gamma address");
  await expect(f.profile).not.toContainText("Beta address");
  expect(f.mutations).toHaveLength(0);
});
