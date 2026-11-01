import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

async function family(
  page: Page,
  options: {
    lang?: "ar" | "en";
    error?: boolean;
    paged?: boolean;
    path?: string;
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript((lang) => {
    localStorage.setItem("praxisrx-language", lang);
    localStorage.setItem("praxisrx-theme", "light");
  }, options.lang || "en");
  await page.routeWebSocket("**/api/v1/*/events", () => {});
  const profile = {
    id: "guardian",
    name: "Synthetic Guardian",
    phone: "01000000001",
    address: "Original address",
    username: "family",
  };
  const patients = [
    { id: "first", name: "First Patient", patientNumber: "1001" },
    { id: "second", name: "Second Patient", patientNumber: "1002" },
  ];
  const threads = [
    {
      id: "alpha",
      title: "Care question",
      patientId: "first",
      createdAt: "2026-11-01T08:00:00Z",
    },
    {
      id: "beta",
      title: "Follow up",
      patientId: "second",
      createdAt: "2026-11-01T09:00:00Z",
    },
  ];
  const writes: { path: string; body: any }[] = [];
  let failed = !!options.error;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.replace("/api/v1", "");
    let data: any = [];
    if (request.method() !== "GET")
      writes.push({ path, body: request.postDataJSON() });
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        guardianPortalEnabled: true,
        clinic: { nameEn: "Synthetic clinic", nameAr: "عيادة اصطناعية" },
        policies: [],
        visitTypes: [],
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: profile.id,
          name: profile.name,
          portal: "guardian",
          permissions: [],
        },
        csrf: "synthetic",
        policiesAcknowledged: true,
      };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path === "/guardian/children") {
      if (failed)
        return route.fulfill({
          status: 503,
          json: {
            error: { code: "unavailable", message: "Patients unavailable" },
          },
        });
      const next = !!url.searchParams.get("offset");
      return route.fulfill({
        json: {
          data: {
            patients: options.paged ? [patients[next ? 1 : 0]] : patients,
            requests: [],
          },
        },
        headers: {
          "X-Has-More": String(!!options.paged && !next),
          "X-Page-Limit": "1",
        },
      });
    } else if (path === "/guardian/chat/recipients")
      data = [
        {
          id:
            url.searchParams.get("patientId") === "second"
              ? "doctor-b"
              : "doctor-a",
          name:
            url.searchParams.get("patientId") === "second"
              ? "Doctor B"
              : "Doctor A",
        },
      ];
    else if (path === "/guardian/chat")
      data = request.method() === "POST" ? { id: "new-thread" } : threads;
    else if (path.endsWith("/messages"))
      data =
        request.method() === "POST"
          ? { id: "sent" }
          : [
              {
                id: "message",
                body: "Synthetic care message",
                actorId: "doctor-a",
              },
            ];
    else if (path === "/guardian/profile") {
      if (request.method() === "PUT")
        Object.assign(profile, request.postDataJSON());
      data = profile;
    } else if (path === "/guardian/policies") data = { policies: [] };
    await route.fulfill({ json: { data } });
  });
  await page.goto(options.path || "/guardian/chat");
  return {
    writes,
    profile,
    recover: () => {
      failed = false;
    },
  };
}

test("second-page patient can start a conversation and send with required recipient", async ({
  page,
}) => {
  const f = await family(page, { paged: true });
  await page.getByRole("button", { name: "Add thread", exact: true }).click();
  const form = page
    .locator("form")
    .filter({ has: page.locator('[name="title"]') });
  await page
    .getByRole("button", { name: "Load more patients", exact: true })
    .click();
  await form.locator('[name="patientId"]').selectOption("second");
  await form.locator('[name="title"]').fill("Second patient care");
  await expect(form.getByText("Doctor B", { exact: true })).toBeVisible();
  await form.locator('[type="submit"]').click();
  await expect(page.getByRole("alert")).toContainText(
    "Select at least one staff recipient",
  );
  expect(f.writes).toHaveLength(0);
  await form.getByLabel("Doctor B", { exact: true }).check();
  await form.locator('[type="submit"]').click();
  await expect(
    page.locator(".conversation-card .guardian-patient-summary"),
  ).toContainText("Second Patient");
  expect(f.writes[0].body).toMatchObject({
    patientId: "second",
    memberIds: ["doctor-b"],
  });
  const composer = page
    .locator(".conversation-card form")
    .filter({ has: page.locator('[name="body"]') });
  await composer.locator('[name="body"]').fill("Synthetic reply only");
  await composer.locator('[type="submit"]').click();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes[1]).toMatchObject({
    path: "/guardian/chat/new-thread/messages",
    body: { body: "Synthetic reply only" },
  });
});

test("patient error stays an error and can retry without showing verification empty", async ({
  page,
}) => {
  const failedPatients = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/guardian/children" &&
      response.request().method() === "GET",
  );
  const f = await family(page, { error: true });
  await failedPatients;
  await expect(page.getByRole("alert")).toContainText("Patients unavailable");
  await expect(
    page.getByText(/New conversations are available after/),
  ).toHaveCount(0);
  f.recover();
  const recoveredPatients = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/guardian/children" &&
      response.request().method() === "GET" &&
      response.ok(),
  );
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await recoveredPatients;
  await expect(
    page.getByRole("button", { name: "Add thread", exact: true }),
  ).toBeEnabled();
});

test("patient switches clear selected recipients", async ({ page }) => {
  const f = await family(page);
  await page.getByRole("button", { name: "Add thread", exact: true }).click();
  const form = page
    .locator("form")
    .filter({ has: page.locator('[name="title"]') });
  await form.locator('[name="title"]').fill("Care discussion");
  await form.locator('[name="patientId"]').selectOption("first");
  await form.getByLabel("Doctor A", { exact: true }).check();
  await form.locator('[name="patientId"]').selectOption("second");
  await expect(form.getByLabel("Doctor B", { exact: true })).not.toBeChecked();
  await form.locator('[type="submit"]').click();
  expect(f.writes).toHaveLength(0);
});

test("new conversation restores a second-page patient from home context", async ({
  page,
}) => {
  await family(page, { paged: true, path: "/guardian/home" });
  await page
    .locator(".guardian-home")
    .getByRole("button", { name: "Load more patients", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Message about Second Patient", exact: true })
    .click();
  await page.getByRole("button", { name: "Add thread", exact: true }).click();
  await expect(page.locator('form [name="patientId"]')).toHaveValue("second");
  await expect(page.getByLabel("Doctor B", { exact: true })).toBeVisible();
});

test("no available recipient is explained and cannot submit", async ({
  page,
}) => {
  const f = await family(page);
  await page.route("**/api/v1/guardian/chat/recipients?*", (route) =>
    route.fulfill({ json: { data: [] } }),
  );
  await page.getByRole("button", { name: "Add thread", exact: true }).click();
  const form = page
    .locator("form")
    .filter({ has: page.locator('[name="title"]') });
  await form.locator('[name="title"]').fill("Synthetic question");
  await form.locator('[name="patientId"]').selectOption("first");
  await expect(form.getByRole("status")).toContainText(
    "No staff recipient is currently available",
  );
  await form.locator('[type="submit"]').click();
  expect(f.writes).toHaveLength(0);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} guardian searches conversations and sees selected patient context`, async ({
    page,
  }) => {
    await family(page, { lang });
    await page
      .getByLabel(lang === "ar" ? "البحث في المحادثات" : "Search conversations")
      .fill("Care question");
    await expect(page.locator(".thread")).toHaveCount(1);
    await page.locator(".thread").press("Enter");
    await expect(
      page.locator(".conversation-card .guardian-patient-summary"),
    ).toContainText("First Patient");
    await expect(page.locator(".thread")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page
      .getByLabel(lang === "ar" ? "البحث في المحادثات" : "Search conversations")
      .fill("does not exist");
    await expect(page.locator(".thread")).toHaveCount(0);
    await expect(
      page.getByText(
        lang === "ar" ? /لا توجد محادثات تطابق/ : /No conversations match/,
      ),
    ).toBeVisible();
  });

  test(`${lang} family profile cancels address then saves and refreshes identity`, async ({
    page,
  }) => {
    const f = await family(page, { lang, path: "/guardian/profile" });
    const form = page.locator(".account-personal-form");
    await form
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await form.locator('[name="address"]').fill("Discarded address");
    await form
      .getByRole("button", {
        name: lang === "ar" ? "إلغاء" : "Cancel",
        exact: true,
      })
      .click();
    await expect(form.locator('[name="address"]')).toHaveValue(
      "Original address",
    );
    expect(f.writes).toHaveLength(0);
    await form
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await form.locator('[name="name"]').fill("Updated Family Name");
    await form.locator('[name="address"]').fill("Updated family address");
    await form.locator('[type="submit"]').click();
    await expect(page.locator(".system-account-name")).toHaveText(
      "Updated Family Name",
    );
    expect(f.writes[0].body).toEqual({
      name: "Updated Family Name",
      phone: "01000000001",
      address: "Updated family address",
    });
    await page
      .getByRole("tab", {
        name: lang === "ar" ? "الأمان وكلمة المرور" : "Security and password",
        exact: true,
      })
      .click();
    await expect(
      page.locator('.account-password-form [name="newPassword"]'),
    ).toBeVisible();
  });
}
