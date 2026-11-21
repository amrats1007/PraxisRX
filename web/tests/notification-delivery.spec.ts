import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
type Delivery = { bell: boolean; popup: boolean; sound: boolean };
const all = { bell: true, popup: true, sound: true };

async function fixture(page: Page, lang: "ar" | "en" = "en", dark = false) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    ({ lang, dark }) => {
      localStorage.setItem("praxisrx-language", lang);
      localStorage.setItem("praxisrx-theme", dark ? "dark" : "light");
      const state = { played: 0 };
      (window as any).__notificationAudio = state;
      class SyntheticAudioContext {
        state = "suspended";
        currentTime = 0;
        destination = {};
        async resume() {
          this.state = "running";
        }
        createOscillator() {
          return {
            type: "",
            frequency: { setValueAtTime() {} },
            connect() {},
            disconnect() {},
            start() {
              state.played++;
            },
            stop() {},
            onended: null,
          };
        }
        createGain() {
          return {
            gain: {
              setValueAtTime() {},
              linearRampToValueAtTime() {},
              exponentialRampToValueAtTime() {},
            },
            connect() {},
            disconnect() {},
          };
        }
      }
      (window as any).AudioContext = SyntheticAudioContext;
    },
    { lang, dark },
  );
  const notification = (seq: number, delivery: Delivery = all) => ({
    id: `event-${seq}`,
    seq,
    action: "visit.finish",
    resource: "safe-resource",
    titleAr: `إشعار اختبار ${seq}`,
    titleEn: `Synthetic notification ${seq}`,
    createdAt: new Date().toISOString(),
    read: false,
    delivery,
    policyVersion: 1,
  });
  let items = [notification(1)],
    seq = 1;
  let socket: WebSocketRoute | undefined;
  let denyFeed = false;
  let quiet = false,
    muted = false,
    failRead = false;
  let dashboardReads = 0;
  const claims: string[] = [],
    reads: string[] = [];
  const claimed = new Set<string>();
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.replace("/api/v1", "");
    let data: unknown = [];
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        clinic: { nameAr: "عيادة الاختبار", nameEn: "Synthetic clinic" },
        schedule: {},
        policies: [],
        visitTypes: [],
      };
    else if (path === "/staff/auth/me")
      data = {
        actor: {
          id: "notification-doctor",
          name: "Synthetic doctor",
          portal: "staff",
          workspaceRole: "doctor",
          permissions: ["clinical.read", "patients.read"],
          mustChangePassword: false,
        },
        csrf: "synthetic-csrf",
        policiesAcknowledged: true,
      };
    else if (path === "/staff/dashboard") {
      dashboardReads++;
      data = {
        counts: { appointmentsToday: 0, waiting: 0 },
        queue: [],
        room: null,
      };
    } else if (path === "/staff/notifications") {
      if (denyFeed)
        return route.fulfill({
          status: 403,
          json: {
            error: { code: "forbidden", message: "Notification access denied" },
          },
        });
      const older = url.searchParams.get("before");
      data = {
        items: older
          ? [notification(0, { bell: true, popup: false, sound: false })]
          : items,
        hasMore: !older,
        nextBefore: older ? "" : "1",
        unread: items.filter((item) => item.delivery.bell && !item.read).length,
        latestSeq: seq,
        serverNow: new Date().toISOString(),
        presentation: { durationSeconds: 30, volume: 0.35, quiet, muted },
      };
    } else if (/\/notifications\/[^/]+\/present$/.test(path)) {
      const id = path.split("/").at(-2)!;
      claims.push(id);
      data = { claimed: !claimed.has(id) };
      claimed.add(id);
    } else if (path.endsWith("/read") || path.endsWith("/read-all")) {
      reads.push(path);
      if (failRead)
        return route.fulfill({
          status: 403,
          json: {
            error: {
              code: "forbidden",
              message:
                lang === "ar"
                  ? "تعذر تسجيل القراءة"
                  : "Read acknowledgement denied",
            },
          },
        });
      const id = path.split("/").at(-2);
      items = items.map((item) => ({
        ...item,
        read:
          item.delivery.bell && (path.endsWith("/read-all") || item.id === id)
            ? true
            : item.read,
      }));
      data = { read: true };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/dashboard");
  await expect(page.locator(".notifications .notification-count")).toHaveText(
    "1",
    { timeout: 15000 },
  );
  // The initial socket connection refreshes the feed again. Establish the
  // silent baseline through the rendered centre before emitting a new event;
  // otherwise a startup refresh can legitimately absorb it into that baseline.
  await page
    .getByRole("button", {
      name: lang === "ar" ? "الإشعارات" : "Notifications",
      exact: true,
    })
    .click();
  await expect(page.locator(".notification-panel article")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".notification-panel")).toHaveCount(0);
  return {
    claims,
    reads,
    dashboardReads: () => dashboardReads,
    async emit(delivery: Delivery = all, action = "visit.finish") {
      const item = notification(++seq, delivery);
      items = [item, ...items];
      socket?.send(
        JSON.stringify({ id: item.id, seq, action, resource: "safe-resource" }),
      );
      await expect
        .poll(() =>
          page.locator(".notifications .notification-count").textContent(),
        )
        .toBe(
          String(
            items.filter((entry) => entry.delivery.bell && !entry.read)
              .length || "",
          ),
        );
      return item;
    },
    refresh(action = "visit.finish") {
      socket?.send(JSON.stringify({ action, resource: "safe-resource" }));
    },
    setQuiet(value: boolean) {
      quiet = value;
    },
    setMuted(value: boolean) {
      muted = value;
    },
    removeAll() {
      items = [];
    },
    failRead() {
      failRead = true;
    },
    denyFeed() {
      denyFeed = true;
    },
    populate() {
      seq = 30;
      items = Array.from({ length: 30 }, (_, index) => ({
        ...notification(30 - index, { bell: true, popup: false, sound: false }),
        action: index % 2 ? "test.request" : "clinic.settings.changed",
        titleAr:
          index === 0
            ? "تحديث إعدادات العيادة مع عنوان طويل يلتف داخل البطاقة ويحافظ على وضوح الأزرار"
            : `إشعار اختبار ${30 - index}`,
        titleEn:
          index === 0
            ? "Clinic settings updated with a long notification title that wraps without hiding the actions"
            : `Synthetic notification ${30 - index}`,
        createdAt: index < 15 ? "2026-10-28T10:30:00Z" : "2026-10-27T09:15:00Z",
        read: index % 3 === 0,
      }));
      socket?.send(
        JSON.stringify({
          action: "clinic.settings.changed",
          resource: "safe-resource",
        }),
      );
    },
  };
}

for (const lang of ["ar", "en"] as const)
  for (const result of ["items", "empty", "error"] as const)
    test(`${lang} notification panel opens complete after a delayed ${result} response`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width: lang === "ar" ? 390 : 1440,
        height: 900,
      });
      const f = await fixture(page, lang);
      if (result === "empty") f.removeAll();
      if (result === "error") f.denyFeed();
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      let requests = 0;
      await page.route("**/api/v1/staff/notifications?**", async (route) => {
        if (
          new URL(route.request().url()).searchParams.get("channel") === "bell"
        ) {
          requests++;
          await pending;
        }
        await route.fallback();
      });
      const trigger = page.getByRole("button", {
        name: lang === "ar" ? "الإشعارات" : "Notifications",
        exact: true,
      });
      await trigger.click();
      await expect.poll(() => requests).toBe(1);
      try {
        await expect(page.locator(".notification-panel-heading")).toHaveCount(
          0,
        );
        await expect(trigger).toHaveAttribute("aria-busy", "true");
        await expect(trigger).toHaveAttribute("aria-expanded", "false");
      } finally {
        release();
      }
      const panel = page.locator(".notification-panel");
      await expect(panel).toBeVisible();
      if (result === "items")
        await expect(panel.locator("article")).toHaveCount(1);
      if (result === "empty")
        await expect(panel.locator(".notification-empty")).toBeVisible();
      if (result === "error")
        await expect(panel.getByRole("alert")).toContainText(
          "Notification access denied",
        );
      await expect(panel.locator(".notification-close")).toBeFocused();
      await expect(trigger).toHaveAttribute("aria-expanded", "true");
      await page.keyboard.press("Escape");
      await expect(panel).toHaveCount(0);
      await expect(trigger).toBeFocused();
      expect(f.reads).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} pending notification opening cancels without reopening after the response`, async ({
    page,
  }) => {
    await fixture(page, lang);
    const trigger = page.getByRole("button", {
      name: lang === "ar" ? "الإشعارات" : "Notifications",
      exact: true,
    });
    for (const cancel of ["trigger", "escape", "outside"]) {
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      let requested = false;
      const handler = async (route: import("@playwright/test").Route) => {
        if (
          new URL(route.request().url()).searchParams.get("channel") === "bell"
        ) {
          requested = true;
          await pending;
        }
        await route.fallback();
      };
      await page.route("**/api/v1/staff/notifications?**", handler);
      await trigger.click();
      await expect.poll(() => requested).toBe(true);
      try {
        if (cancel === "trigger") await trigger.click();
        if (cancel === "escape") await page.keyboard.press("Escape");
        if (cancel === "outside") await page.locator("main h1").first().click();
        await expect(trigger).not.toHaveAttribute("aria-busy", "true");
        await expect(page.locator(".notification-panel")).toHaveCount(0);
      } finally {
        release();
      }
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      await expect(page.locator(".notification-panel")).toHaveCount(0);
      await page.unroute("**/api/v1/staff/notifications?**", handler);
    }
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} initial notifications stay silent; channel delivery and acknowledgement work`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await expect(
      page.locator(".notification-popup, .notification-audio-help"),
    ).toHaveCount(0);
    expect(f.claims).toEqual([]);
    await f.emit({ bell: true, popup: false, sound: false });
    expect(f.claims).toEqual([]);
    const popup = await f.emit({ bell: false, popup: true, sound: false });
    await expect(page.locator(".notification-popup")).toContainText(
      lang === "ar" ? popup.titleAr : popup.titleEn,
    );
    await expect.poll(() => f.claims.length).toBe(1);
    f.refresh();
    await page
      .getByRole("button", {
        name: lang === "ar" ? "الإشعارات" : "Notifications",
        exact: true,
      })
      .click();
    await expect(page.locator(".notification-panel article")).toHaveCount(2);
    await expect(page.locator(".notification-panel")).not.toContainText(
      popup.titleEn,
    );
    await page
      .getByRole("button", {
        name: lang === "ar" ? "قراءة الكل" : "Mark All as Read",
        exact: true,
      })
      .click();
    await expect(page.locator(".notification-count")).toHaveCount(0);
    expect(f.reads).toEqual(["/staff/notifications/read-all"]);
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", {
        name: lang === "ar" ? "الإشعارات" : "Notifications",
        exact: true,
      }),
    ).toBeFocused();
    expect(f.claims).toHaveLength(1);
  });

test("sound-only notifications request local audio activation without entering the bell", async ({
  page,
}) => {
  const f = await fixture(page);
  const first = await f.emit({ bell: false, popup: false, sound: true });
  await expect(page.locator(".notification-audio-help")).toBeVisible();
  await expect(page.locator(".notification-popup")).toHaveCount(0);
  await page.getByRole("button", { name: "Enable Notification Sound" }).click();
  await expect(page.locator(".notification-audio-help")).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => (window as any).__notificationAudio.played))
    .toBe(1);
  await page.waitForTimeout(1600);
  await f.emit({ bell: false, popup: false, sound: true });
  await expect
    .poll(() => page.evaluate(() => (window as any).__notificationAudio.played))
    .toBe(2);
  await page
    .getByRole("button", { name: "Notifications", exact: true })
    .click();
  await expect(page.locator(".notification-panel article")).toHaveCount(1);
  await expect(page.locator(".notification-panel")).not.toContainText(
    first.titleEn,
  );
});

test("quiet and muted feeds preserve bell entries without transient claims or replay", async ({
  page,
}) => {
  const f = await fixture(page);
  f.setQuiet(true);
  await f.emit();
  await expect(
    page.locator(".notification-popup, .notification-audio-help"),
  ).toHaveCount(0);
  f.setQuiet(false);
  f.setMuted(true);
  await f.emit();
  await expect(
    page.locator(".notification-popup, .notification-audio-help"),
  ).toHaveCount(0);
  f.setMuted(false);
  f.refresh();
  await page
    .getByRole("button", { name: "Notifications", exact: true })
    .click();
  await expect(page.locator(".notification-panel article")).toHaveCount(3);
  expect(f.claims).toEqual([]);
});

test("reconnect establishes a silent baseline and visibility refresh removes rendered alerts", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("praxisrx-live-connected", {
        detail: { userId: "notification-doctor", portal: "staff" },
      }),
    ),
  );
  await f.emit({ bell: true, popup: true, sound: false });
  await page
    .getByRole("button", { name: "Notifications", exact: true })
    .click();
  await expect(page.locator(".notification-panel article")).toHaveCount(2);
  await expect(page.locator(".notification-popup")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await f.emit({ bell: true, popup: true, sound: false });
  await expect(page.locator(".notification-popup")).toHaveCount(1);
  f.removeAll();
  f.refresh("record.visibility.changed");
  await expect(page.locator(".notification-popup")).toHaveCount(0);
});

test("bell pagination and read errors stay accessible on a narrow dark Arabic screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const f = await fixture(page, "ar", true);
  await page.getByRole("button", { name: "الإشعارات", exact: true }).click();
  await page.getByRole("button", { name: "الأقدم", exact: true }).click();
  await expect(page.locator(".notification-panel article")).toContainText(
    "إشعار اختبار 0",
  );
  await page.getByRole("button", { name: "الأحدث", exact: true }).click();
  await expect(page.locator(".notification-panel article")).toContainText(
    "إشعار اختبار 1",
  );
  f.failRead();
  await page.getByRole("button", { name: /^تحديد كمقروء:/ }).click();
  await expect(page.getByRole("alert")).toHaveText("تعذر تسجيل القراءة");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.screenshot({
    path: test.info().outputPath("notification-bell-ar-dark-mobile.png"),
    fullPage: true,
  });
});

for (const lang of ["ar", "en"] as const)
  for (const dark of [false, true])
    for (const width of [390, 1440])
      test(`${lang} notification panel keeps actions visible and marks individual events at ${width}px in ${dark ? "dark" : "light"}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 844 });
        const ar = lang === "ar";
        const f = await fixture(page, lang, dark);
        f.populate();
        await expect(
          page.locator(".notifications .notification-count"),
        ).toHaveText("20");
        const trigger = page.getByRole("button", {
          name: ar ? "الإشعارات" : "Notifications",
          exact: true,
        });
        await trigger.click();
        const panel = page.getByRole("dialog", {
          name: ar ? "الإشعارات" : "Notifications",
          exact: true,
        });
        const close = panel.getByRole("button", {
          name: ar ? "إغلاق الإشعارات" : "Close Notifications",
        });
        await expect(close).toBeFocused();
        await expect(panel.locator("article")).toHaveCount(30);
        await expect(panel.locator(".notification-date-heading")).toHaveText([
          "28/10/2026",
          "27/10/2026",
        ]);
        await expect(
          panel.locator(".notification-item[data-read=false]"),
        ).toHaveCount(20);
        await expect(
          panel.locator("article").first().getByRole("button"),
        ).toHaveCount(0);
        const firstUnread = panel
          .locator(".notification-item[data-read=false]")
          .first();
        await expect(firstUnread.getByRole("button")).toHaveAccessibleName(
          ar
            ? "تحديد كمقروء: إشعار اختبار 29"
            : "Mark as Read: Synthetic notification 29",
        );
        await firstUnread.getByRole("button").click();
        await expect(
          page.locator(".notifications .notification-count"),
        ).toHaveText("19");
        expect(f.reads).toEqual(["/staff/notifications/event-29/read"]);
        const viewport = panel.locator(".notification-list-viewport");
        expect(
          await viewport.evaluate(
            (node) => node.scrollHeight > node.clientHeight,
          ),
        ).toBe(true);
        const headerTop = await panel
          .locator(".notification-panel-heading")
          .evaluate((node) => node.getBoundingClientRect().top);
        await viewport.evaluate((node) => {
          node.scrollTop = node.scrollHeight;
        });
        expect(
          await panel
            .locator(".notification-panel-heading")
            .evaluate((node) => node.getBoundingClientRect().top),
        ).toBe(headerTop);
        await expect(
          panel.getByRole("button", {
            name: ar ? "قراءة الكل" : "Mark All as Read",
            exact: true,
          }),
        ).toBeInViewport();
        await expect(
          panel.getByRole("button", {
            name: ar ? "الأقدم" : "Older",
            exact: true,
          }),
        ).toBeInViewport();
        expect(
          await panel.evaluate((node) => {
            const r = node.getBoundingClientRect();
            return (
              r.left >= 0 &&
              r.right <= innerWidth &&
              r.bottom <= innerHeight &&
              node.scrollWidth <= node.clientWidth
            );
          }),
        ).toBe(true);
        await viewport.evaluate((node) => {
          node.scrollTop = 0;
        });
        await panel.screenshot({
          path: test
            .info()
            .outputPath(
              `notification-panel-${lang}-${width}-${dark ? "dark" : "light"}.png`,
            ),
        });
        await page.keyboard.press("Escape");
        await expect(panel).toHaveCount(0);
        await expect(trigger).toBeFocused();
        await trigger.click();
        await panel
          .getByRole("button", {
            name: ar ? "قراءة الكل" : "Mark All as Read",
            exact: true,
          })
          .click();
        await expect(
          page.locator(".notifications .notification-count"),
        ).toHaveCount(0);
        await expect(
          panel.locator(".notification-item[data-read=false]"),
        ).toHaveCount(0);
        await expect(
          panel.getByRole("button", {
            name: ar ? "قراءة الكل" : "Mark All as Read",
            exact: true,
          }),
        ).toBeDisabled();
      });

for (const lang of ["ar", "en"] as const)
  test(`${lang} notification hints keep the panel open for keyboard and pointer access`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, lang);
    await page
      .getByRole("button", {
        name: ar ? "الإشعارات" : "Notifications",
        exact: true,
      })
      .click();
    const panel = page.getByRole("dialog", {
      name: ar ? "الإشعارات" : "Notifications",
      exact: true,
    });
    const action = panel.getByRole("button", {
      name: ar ? /^تحديد كمقروء:/ : /^Mark as Read:/,
    });
    // Enter keyboard modality: focus transferred after a mouse click deliberately
    // does not show a hint until the user starts navigating with the keyboard.
    await page.keyboard.press("Tab");
    await action.focus();
    const hint = page.getByRole("tooltip");
    await expect(hint).toBeVisible();
    await action.press("Alt+ArrowDown");
    await expect(hint.locator(".system-tooltip-content")).toBeFocused();
    await expect(panel).toBeVisible();
    await hint.click();
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(hint).toHaveCount(0);
    await expect(panel).toBeVisible();
    await expect(action).toBeFocused();
    await page.locator("main").getByRole("heading").first().click();
    await expect(panel).toHaveCount(0);
    expect(f.reads).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} notification panel keeps empty and offline states usable`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const ar = lang === "ar";
    const f = await fixture(page, lang);
    await page
      .getByRole("button", {
        name: ar ? "الإشعارات" : "Notifications",
        exact: true,
      })
      .click();
    const panel = page.getByRole("dialog", {
      name: ar ? "الإشعارات" : "Notifications",
      exact: true,
    });
    await page.context().setOffline(true);
    await expect(
      panel.getByRole("button", {
        name: ar ? "قراءة الكل" : "Mark All as Read",
        exact: true,
      }),
    ).toBeDisabled();
    await expect(
      panel.getByRole("button", {
        name: ar ? /^تحديد كمقروء:/ : /^Mark as Read:/,
      }),
    ).toBeDisabled();
    await expect(
      panel.getByRole("button", { name: ar ? "الأقدم" : "Older", exact: true }),
    ).toBeDisabled();
    await page.context().setOffline(false);
    f.removeAll();
    f.refresh();
    await expect(panel.locator("article")).toHaveCount(0);
    await expect(panel.locator(".notification-empty")).toContainText(
      ar ? "لا توجد إشعارات" : "No notifications",
    );
    await expect(
      panel.getByRole("button", {
        name: ar ? "إغلاق الإشعارات" : "Close Notifications",
      }),
    ).toBeEnabled();
    expect(f.reads).toEqual([]);
  });

test("all channels off still refreshes the operational dashboard", async ({
  page,
}) => {
  const f = await fixture(page);
  const prior = f.dashboardReads();
  await f.emit({ bell: false, popup: false, sound: false });
  await expect.poll(() => f.dashboardReads()).toBeGreaterThan(prior);
  expect(f.claims).toEqual([]);
  await expect(page.locator(".notification-popup")).toHaveCount(0);
});

test("a denied feed immediately removes previously rendered notification content", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.emit({ bell: true, popup: true, sound: false });
  await expect(page.locator(".notification-popup")).toHaveCount(1);
  f.denyFeed();
  f.refresh("record.visibility.changed");
  await page
    .getByRole("button", { name: "Notifications", exact: true })
    .click();
  await expect(page.locator(".notification-panel [role=alert]")).toContainText(
    "Notification access denied",
  );
  await expect(page.locator(".notification-popup")).toHaveCount(0);
  await expect(page.locator(".notification-panel article")).toHaveCount(0);
});
