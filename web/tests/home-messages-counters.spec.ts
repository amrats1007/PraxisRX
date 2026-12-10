import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await serveRegistrationBuild(page);
});

type WorkspaceCase = {
  id: "clinic" | "doctor" | "reception";
  role: "doctor" | "assistant";
  workflowMode?: "separate" | "combined";
  homeSelector: string;
  expectedScope: string;
};

const workspaces: WorkspaceCase[] = [
  {
    id: "clinic",
    role: "doctor",
    workflowMode: "combined",
    homeSelector: ".doctor-home",
    expectedScope: "clinic/messages",
  },
  {
    id: "doctor",
    role: "doctor",
    workflowMode: "separate",
    homeSelector: ".doctor-home",
    expectedScope: "doctor/messages",
  },
  {
    id: "reception",
    role: "assistant",
    homeSelector: ".reception-home",
    expectedScope: "reception/messages",
  },
];

async function measureHeaderCounterRow(
  card: import("@playwright/test").Locator,
) {
  return card.evaluate((button) => {
    const box = button.getBoundingClientRect();
    const title = button.querySelector("strong")!.getBoundingClientRect();
    const strip = button
      .querySelector(".home-app-card-counters")!
      .getBoundingClientRect();
    const arrow = button
      .querySelector(".home-app-card-arrow")!
      .getBoundingClientRect();
    const chips = [...button.querySelectorAll(".home-app-card-counter")].map(
      (chip) => chip.getBoundingClientRect().toJSON(),
    );
    return {
      card: box.toJSON(),
      title: title.toJSON(),
      strip: strip.toJSON(),
      arrow: arrow.toJSON(),
      chips,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
}

for (const workspace of workspaces) {
  for (const lang of ["ar", "en"] as const) {
    test(`${workspace.id} (${lang}) shows active unread & awaiting counters opposite title on same row`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });

      const ar = lang === "ar";
      await receptionFixture(page, {
        permissions: ["*"],
        role: workspace.role,
        workflowMode: workspace.workflowMode,
        lang,
        path: "/staff",
        messagesSummary: { unread: 3, awaiting: 5 },
      });

      const home = page.locator(workspace.homeSelector);
      const card = home.getByRole("button", {
        name: ar ? "الرسائل" : "Messages",
        exact: true,
      });
      await expect(card).toBeVisible();
      await expect(card).toHaveAttribute(
        "aria-label",
        ar ? "الرسائل" : "Messages",
      );

      const strip = card.locator(".home-app-card-counters");
      await expect(strip).toHaveAttribute("data-ready", "true");

      const unreadChip = card.locator('[data-counter="unread"]');
      const awaitingChip = card.locator('[data-counter="awaiting"]');
      await expect(unreadChip).toHaveAttribute("data-active", "true");
      await expect(awaitingChip).toHaveAttribute("data-active", "true");
      await expect(
        unreadChip.locator(".home-app-card-counter-label"),
      ).toHaveText(ar ? "غير مقروءة" : "Unread");
      await expect(
        unreadChip.locator(".home-app-card-counter-value"),
      ).toHaveText("3");
      await expect(
        awaitingChip.locator(".home-app-card-counter-label"),
      ).toHaveText(ar ? "بانتظار الرد" : "Awaiting");
      await expect(
        awaitingChip.locator(".home-app-card-counter-value"),
      ).toHaveText("5");

      // Counters stay on the same horizontal row as the card title on the opposite side.
      const geometry = await measureHeaderCounterRow(card);
      expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth);
      expect(geometry.chips).toHaveLength(2);
      expect(
        Math.min(geometry.title.bottom, geometry.strip.bottom),
      ).toBeGreaterThan(Math.max(geometry.title.top, geometry.strip.top));
      expect(
        Math.abs(geometry.chips[0].top - geometry.chips[1].top),
      ).toBeLessThanOrEqual(2);
      if (ar) {
        expect(geometry.strip.right).toBeLessThanOrEqual(
          geometry.title.left + 1,
        );
      } else {
        expect(geometry.strip.left).toBeGreaterThanOrEqual(
          geometry.title.right - 1,
        );
      }
      for (const chip of geometry.chips) {
        expect(chip.left).toBeGreaterThanOrEqual(geometry.card.left - 1);
        expect(chip.right).toBeLessThanOrEqual(geometry.card.right + 1);
        expect(chip.bottom).toBeLessThanOrEqual(geometry.card.bottom + 1);
      }
      expect(geometry.strip.bottom).toBeLessThanOrEqual(
        geometry.arrow.top + 1,
      );

      await home.locator(".home-app-cards").screenshot({
        path: test
          .info()
          .outputPath(`${workspace.id}-${lang}-light-desktop.png`),
      });

      await card.click();
      await expect(page).toHaveURL(/\/staff\/messages$/);
      expect(errors).toEqual([]);
    });
  }

  test(`${workspace.id} handles zero, mixed states, and live WebSocket updates`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await receptionFixture(page, {
      permissions: ["*"],
      role: workspace.role,
      workflowMode: workspace.workflowMode,
      lang: "ar",
      path: "/staff",
      messagesSummary: { unread: 0, awaiting: 0 },
    });

    const card = page
      .locator(workspace.homeSelector)
      .getByRole("button", { name: "الرسائل", exact: true });
    const unreadChip = card.locator('[data-counter="unread"]');
    const awaitingChip = card.locator('[data-counter="awaiting"]');

    await expect(
      unreadChip.locator(".home-app-card-counter-value"),
    ).toHaveText("0");
    await expect(
      awaitingChip.locator(".home-app-card-counter-value"),
    ).toHaveText("0");
    await expect(unreadChip).not.toHaveAttribute("data-active", "true");
    await expect(awaitingChip).not.toHaveAttribute("data-active", "true");

    // Live arrival: both unread and awaiting become active.
    fixture.setMessagesSummary({ unread: 4, awaiting: 6 });
    fixture.pushEvent("conversation.updated");
    await expect(
      unreadChip.locator(".home-app-card-counter-value"),
    ).toHaveText("4");
    await expect(
      awaitingChip.locator(".home-app-card-counter-value"),
    ).toHaveText("6");
    await expect(unreadChip).toHaveAttribute("data-active", "true");
    await expect(awaitingChip).toHaveAttribute("data-active", "true");

    // Live read: unread drops to 0 (inactive) while awaiting stays active.
    fixture.setMessagesSummary({ unread: 0, awaiting: 6 });
    fixture.pushEvent("conversation.read");
    await expect(
      unreadChip.locator(".home-app-card-counter-value"),
    ).toHaveText("0");
    await expect(unreadChip).not.toHaveAttribute("data-active", "true");
    await expect(
      awaitingChip.locator(".home-app-card-counter-value"),
    ).toHaveText("6");
    await expect(awaitingChip).toHaveAttribute("data-active", "true");
  });

  test(`${workspace.id} sends expected application scope header on summary read`, async ({
    page,
  }) => {
    const scopeHeaders: Array<string | null> = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/v1/staff/messages/summary") {
        scopeHeaders.push(
          request.headers()["x-praxisrx-application"] ?? null,
        );
      }
    });

    await receptionFixture(page, {
      permissions: ["patients.read"],
      role: workspace.role,
      workflowMode: workspace.workflowMode,
      lang: "en",
      path: "/staff",
      applicationScopes: {
        [workspace.expectedScope]: { messages: 1 },
        ...(workspace.id === "clinic"
          ? { "clinic/patients": { patients: 1 } }
          : workspace.id === "doctor"
            ? { "doctor/patients": { patients: 1 } }
            : { "reception/patients": { patients: 1 } }),
      },
      messagesSummary: { unread: 2, awaiting: 3 },
    });

    const card = page
      .locator(workspace.homeSelector)
      .getByRole("button", { name: "Messages", exact: true });
    await expect(
      card.locator('[data-counter="unread"] .home-app-card-counter-value'),
    ).toHaveText("2");
    await expect(
      card.locator('[data-counter="awaiting"] .home-app-card-counter-value'),
    ).toHaveText("3");
    expect(scopeHeaders.length).toBeGreaterThan(0);
    expect(new Set(scopeHeaders)).toEqual(new Set([workspace.expectedScope]));
  });
}

test("clinic dark theme (ar) and reception phone (390px, ar) keep counters opposite title on same row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await receptionFixture(page, {
    permissions: ["*"],
    role: "doctor",
    workflowMode: "combined",
    lang: "ar",
    theme: "dark",
    path: "/staff",
    messagesSummary: { unread: 2, awaiting: 7 },
  });
  const clinicCard = page
    .locator(".doctor-home")
    .getByRole("button", { name: "الرسائل", exact: true });
  await expect(
    clinicCard.locator('[data-counter="unread"] .home-app-card-counter-value'),
  ).toHaveText("2");
  await expect(
    clinicCard.locator(
      '[data-counter="awaiting"] .home-app-card-counter-value',
    ),
  ).toHaveText("7");
  const darkGeometry = await measureHeaderCounterRow(clinicCard);
  expect(darkGeometry.scrollWidth).toBeLessThanOrEqual(
    darkGeometry.clientWidth,
  );
  expect(darkGeometry.strip.right).toBeLessThanOrEqual(
    darkGeometry.title.left + 1,
  );
  expect(darkGeometry.strip.bottom).toBeLessThanOrEqual(
    darkGeometry.arrow.top + 1,
  );
  await page.locator(".doctor-home .home-app-cards").screenshot({
    path: test.info().outputPath("clinic-ar-dark-desktop.png"),
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await receptionFixture(page, {
    permissions: ["*"],
    role: "assistant",
    lang: "ar",
    theme: "light",
    path: "/staff",
    messagesSummary: { unread: 12, awaiting: 4 },
  });
  const receptionHome = page.locator(".reception-home");
  const phoneCard = receptionHome.getByRole("button", {
    name: "الرسائل",
    exact: true,
  });
  await expect(
    phoneCard.locator('[data-counter="unread"] .home-app-card-counter-value'),
  ).toHaveText("12");
  await expect(
    phoneCard.locator(
      '[data-counter="awaiting"] .home-app-card-counter-value',
    ),
  ).toHaveText("4");
  const phoneGeometry = await measureHeaderCounterRow(phoneCard);
  expect(phoneGeometry.scrollWidth).toBeLessThanOrEqual(
    phoneGeometry.clientWidth,
  );
  expect(phoneGeometry.card.right).toBeLessThanOrEqual(390);
  expect(
    Math.abs(phoneGeometry.chips[0].top - phoneGeometry.chips[1].top),
  ).toBeLessThanOrEqual(2);
  expect(phoneGeometry.strip.right).toBeLessThanOrEqual(
    phoneGeometry.title.left + 1,
  );
  expect(phoneGeometry.strip.bottom).toBeLessThanOrEqual(
    phoneGeometry.arrow.top + 1,
  );
  await receptionHome.locator(".home-app-cards").screenshot({
    path: test.info().outputPath("reception-ar-light-phone.png"),
  });
});

test("hides Messages card and skips summary fetch without messages permission", async ({
  page,
}) => {
  let summaryRequests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/v1/staff/messages/summary") {
      summaryRequests += 1;
    }
  });

  await receptionFixture(page, {
    permissions: ["patients.read"],
    role: "assistant",
    lang: "en",
    path: "/staff",
    applicationScopes: {
      "reception/patients": { patients: 1 },
    },
  });

  const home = page.locator(".reception-home");
  await expect(home.locator(".home-app-card").first()).toBeVisible();
  await expect(
    home.getByRole("button", { name: "Messages", exact: true }),
  ).toHaveCount(0);
  expect(summaryRequests).toBe(0);
});

test("shows fallback dashes when summary endpoint returns 503", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await receptionFixture(page, {
    permissions: ["*"],
    role: "assistant",
    lang: "ar",
    path: "/staff",
  });
  await page.route("**/api/v1/staff/messages/summary", async (route) => {
    await route.fulfill({
      status: 503,
      json: { error: { code: "UNAVAILABLE", message: "Unavailable" } },
    });
  });

  await page.reload();
  const card = page
    .locator(".reception-home")
    .getByRole("button", { name: "الرسائل", exact: true });
  await expect(card).toBeVisible();
  await expect(
    card.locator('[data-counter="unread"] .home-app-card-counter-value'),
  ).toHaveText("—");
  await expect(
    card.locator('[data-counter="awaiting"] .home-app-card-counter-value'),
  ).toHaveText("—");
  await expect(card.locator('[data-counter="unread"]')).not.toHaveAttribute(
    "data-active",
    "true",
  );
  await expect(card.locator('[data-counter="awaiting"]')).not.toHaveAttribute(
    "data-active",
    "true",
  );
  expect(errors).toEqual([]);
});
