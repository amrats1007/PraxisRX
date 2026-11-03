import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

async function chatHeaderFixture(
  page: Page,
  portal: "staff" | "guardian",
  lang: "ar" | "en",
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (language) => localStorage.setItem("praxisrx-language", language),
    lang,
  );
  let unreadCount = 317;
  let available = true;
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket("**/api/v1/*/events", (route) => {
    socket = route;
  });
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "header-member",
          portal,
          name: "Synthetic member",
          workspaceRole: portal === "staff" ? "assistant" : undefined,
          permissions: [],
          applicationLevels: {},
          mustChangePassword: false,
        },
        csrf: "fixture",
        policiesAcknowledged: true,
      };
    else if (path.endsWith("/public/clinic"))
      data = {
        guardianPortalEnabled: true,
        clinic: { nameAr: "عيادة اختبار", nameEn: "Synthetic clinic" },
        policies: [],
      };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/children")) data = { patients: [], requests: [] };
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/chat/summary")) {
      if (!available)
        return route.fulfill({
          status: 503,
          json: { error: { code: "unavailable", message: "Unavailable" } },
        });
      data = { unreadCount, unreadThreads: 205 };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto(portal === "staff" ? "/staff/dashboard" : "/guardian/home");
  return {
    async read(count: number) {
      unreadCount = count;
      await page.evaluate(
        (portal) =>
          window.dispatchEvent(
            new CustomEvent("praxisrx-chat-read", {
              detail: { userId: "header-member", portal },
            }),
          ),
        portal,
      );
    },
    update(count: number, success = true) {
      unreadCount = count;
      available = success;
      socket?.send(
        JSON.stringify({ action: "chat.message", resource: "thread" }),
      );
    },
  };
}

for (const portal of ["staff", "guardian"] as const)
  for (const lang of ["ar", "en"] as const)
    test(`${lang} ${portal} header shows the complete unread total and refreshes through chat events`, async ({
      page,
    }) => {
      const fixture = await chatHeaderFixture(page, portal, lang);
      const button = page.locator("header .system-chat");
      await expect(button).toBeVisible();
      const badge = button.locator(".chat-unread-badge");
      await expect(badge).toHaveAttribute(
        "aria-label",
        lang === "ar" ? "317 رسالة غير مقروءة" : "317 unread messages",
      );
      await expect(badge).toHaveText("99+");
      fixture.update(7);
      await expect(badge).toHaveText("7");
      await fixture.read(0);
      await expect(badge).toHaveCount(0);
      await button.click();
      await expect(page.locator("#system-chat-dialog")).toBeVisible();
    });

test("header removes an obsolete unread total when the summary becomes unavailable", async ({
  page,
}) => {
  const fixture = await chatHeaderFixture(page, "staff", "en");
  const badge = page.locator("header .chat-unread-badge");
  await expect(badge).toHaveText("99+");
  fixture.update(0, false);
  await expect(badge).toHaveCount(0);
  await expect(page.locator("header .system-chat")).toBeEnabled();
});
