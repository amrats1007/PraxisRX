import { expect, test, type Page } from "@playwright/test";
import {
  openReceptionFilters,
  receptionFixture,
} from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

async function statusFixture(page: Page, lang: "ar" | "en") {
  await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
  await serveRegistrationBuild(page);
  const f = await receptionFixture(page, { permissions: ["*"], lang });
  const records = [
    ["waiting", "urgent", "Alpha Waiting"],
    ["waiting", "urgent", "Beta Waiting"],
    ["waiting", "normal", "Gamma Waiting"],
    ["in_room", "urgent", "Alpha In Room"],
    ["post_consultation", "urgent", "Alpha Consulted"],
    ["post_consultation", "normal", "Beta Consulted"],
  ].map(([status, priority, patientName], index) => ({
    ...f.day().rows[0],
    id: `visit:status-${index}`,
    visitId: `status-${index}`,
    appointmentId: undefined,
    registrationOrigin: "direct",
    patientId: `status-patient-${index}`,
    canonicalPatientId: `status-patient-${index}`,
    patientNumber: String(8100 + index),
    patientName,
    status,
    priority,
    queueOrder: index + 1,
  }));
  const requests: URLSearchParams[] = [];
  await page.route("**/api/v1/staff/reception/day?**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    requests.push(query);
    // Facets include every status within the other active filters. Row paging
    // and the selected status must never change these totals.
    const scoped = records.filter(
      (row) =>
        (!query.get("priority") ||
          query.get("priority") === "all" ||
          row.priority === query.get("priority")) &&
        row.patientName
          .toLowerCase()
          .includes((query.get("search") || "").toLowerCase()),
    );
    const status = query.get("status"),
      matches = scoped.filter(
        (row) =>
          !status ||
          ["all", "arrived"].includes(status) ||
          row.status === status,
      ),
      offset = Number(query.get("offset") || 0),
      limit = 2,
      hasMore = matches.length > offset + limit;
    await route.fulfill({
      json: {
        data: {
          ...f.day(),
          rows: matches.slice(offset, offset + limit),
          room: null,
          counts: {
            expected: 0,
            waiting: scoped.filter((row) => row.status === "waiting").length,
            inRoom: scoped.filter((row) => row.status === "in_room").length,
            postConsultation: scoped.filter(
              (row) => row.status === "post_consultation",
            ).length,
            previous: 0,
          },
          hasMore,
        },
      },
      headers: { "X-Has-More": String(hasMore), "X-Page-Limit": String(limit) },
    });
  });
  await page.reload();
  const queue = page.locator(".reception-queue-panel"),
    counts = queue.getByRole("group", {
      name: lang === "ar" ? "حالة الانتظار" : "Queue counts",
      exact: true,
    }),
    badge = (status: string) =>
      counts.locator(`button[data-status="${status}"]`),
    latest = () => requests.at(-1)!;
  await expect(counts).toBeVisible();
  return { queue, counts, badge, latest, requests, records };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} queue status badges default to waiting and filter visits with keyboard, synchronized filters and stable scoped totals`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const ar = lang === "ar",
      f = await statusFixture(page, lang),
      waiting = f.badge("waiting"),
      room = f.badge("in_room"),
      consulted = f.badge("post_consultation"),
      rows = f.queue.locator("tbody tr");
    await expect.poll(() => f.requests[0]?.get("status")).toBe("waiting");
    await expect(f.counts.getByRole("button")).toHaveCount(3);
    await expect(waiting).toHaveAttribute("aria-pressed", "true");
    await expect(room).toHaveAttribute("aria-pressed", "false");
    await expect(consulted).toHaveAttribute("aria-pressed", "false");
    await expect(waiting).toContainText(ar ? "منتظر" : "Waiting");
    await expect(room).toContainText(ar ? "بالغرفة" : "In room");
    await expect(consulted).toContainText(ar ? "تم الكشف" : "Consulted");
    await expect(waiting.locator("b")).toHaveText("3");
    await expect(room.locator("b")).toHaveText("1");
    await expect(consulted.locator("b")).toHaveText("2");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("Alpha Waiting");
    await expect(rows.nth(1)).toContainText("Beta Waiting");
    if (ar)
      await f.queue.locator(":scope > header").screenshot({
        path: test.info().outputPath("waiting-selected-ar-1440.png"),
      });

    await f.queue
      .getByRole("button", {
        name: ar ? "الصفحة التالية للدور" : "Next queue page",
        exact: true,
      })
      .click();
    await expect.poll(() => f.latest().get("offset")).toBe("2");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Gamma Waiting");

    await room.focus();
    await room.press("Enter");
    await expect.poll(() => f.latest().get("status")).toBe("in_room");
    await expect.poll(() => Number(f.latest().get("offset") || 0)).toBe(0);
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Alpha In Room");
    await expect(room).toHaveAttribute("aria-pressed", "true");
    await expect(room).toBeFocused();
    await expect(waiting.locator("b")).toHaveText("3");
    await expect(room.locator("b")).toHaveText("1");
    await expect(consulted.locator("b")).toHaveText("2");

    await consulted.click();
    await expect.poll(() => f.latest().get("status")).toBe("post_consultation");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("Alpha Consulted");
    await expect(rows.nth(1)).toContainText("Beta Consulted");
    if (ar) {
      await page.setViewportSize({ width: 390, height: 900 });
      await f.queue.locator(":scope > header").screenshot({
        path: test.info().outputPath("consulted-selected-ar-390.png"),
      });
      await page.setViewportSize({ width: 1440, height: 900 });
    }

    await openReceptionFilters(page, "queue", lang);
    const searchDetails = f.queue.locator(".reception-queue-search-filters");
    await searchDetails.locator(":scope > summary").click();
    const statusSelect = f.queue.getByRole("combobox", {
        name: ar ? "حالة الدور" : "Queue status",
        exact: true,
      }),
      priority = f.queue.getByRole("combobox", {
        name: ar ? "أولوية الدور" : "Queue priority",
        exact: true,
      }),
      search = f.queue.getByRole("searchbox", {
        name: ar ? "البحث في الدور" : "Search queue",
        exact: true,
      });
    await expect(statusSelect).toHaveValue("post_consultation");
    await statusSelect.selectOption("all");
    await expect(f.counts.locator('[aria-pressed="true"]')).toHaveCount(0);
    await statusSelect.selectOption("post_consultation");
    await expect(consulted).toHaveAttribute("aria-pressed", "true");
    await priority.selectOption("urgent");
    await search.fill("Alpha");
    await expect.poll(() => f.latest().get("search")).toBe("Alpha");
    for (const button of [waiting, room, consulted])
      await expect(button.locator("b")).toHaveText("1");
    await waiting.click();
    await expect.poll(() => f.latest().get("status")).toBe("waiting");
    expect(f.latest().get("priority")).toBe("urgent");
    expect(f.latest().get("search")).toBe("Alpha");
    await expect(priority).toHaveValue("urgent");
    await expect(search).toHaveValue("Alpha");
    await expect(statusSelect).toHaveValue("waiting");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Alpha Waiting");

    await search.fill("No matching synthetic patient");
    await expect
      .poll(() => f.latest().get("search"))
      .toBe("No matching synthetic patient");
    for (const button of [waiting, room, consulted]) {
      await expect(button.locator("b")).toHaveText("0");
      await expect(button).toBeEnabled();
    }
    await consulted.click();
    await expect.poll(() => f.latest().get("status")).toBe("post_consultation");
    await expect(consulted).toHaveAttribute("aria-pressed", "true");
    await expect(rows).toHaveCount(0);
    await expect(f.queue.locator(".reception-empty")).toBeVisible();
    if (ar) {
      await page.setViewportSize({ width: 390, height: 900 });
      const header = f.queue.locator(":scope > header");
      await header.scrollIntoViewIfNeeded();
      await header.screenshot({
        path: test.info().outputPath("consulted-empty-ar-390.png"),
      });
      const bounds = {
        header: (await header.boundingBox())!,
        counts: (await f.counts.boundingBox())!,
        title: (await header.locator("h2").boundingBox())!,
        actions: (await header
          .locator(".reception-panel-header-actions")
          .boundingBox())!,
        viewport: await page.evaluate(() => innerWidth),
        overflow: await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      };
      console.log("Empty mobile queue bounds:", JSON.stringify(bounds));
      for (const box of [bounds.header, bounds.counts]) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(bounds.viewport);
      }
      expect(bounds.overflow).toBeLessThanOrEqual(1);
      for (const box of [bounds.title, bounds.actions]) {
        const overlapWidth = Math.max(
            0,
            Math.min(bounds.counts.x + bounds.counts.width, box.x + box.width) -
              Math.max(bounds.counts.x, box.x),
          ),
          overlapHeight = Math.max(
            0,
            Math.min(bounds.counts.y + bounds.counts.height, box.y + box.height) -
              Math.max(bounds.counts.y, box.y),
          );
        expect(overlapWidth * overlapHeight).toBeLessThanOrEqual(1);
      }
    }
  });
