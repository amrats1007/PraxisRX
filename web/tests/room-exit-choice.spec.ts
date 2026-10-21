import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

for (const lang of ["ar", "en"] as const) {
  test(`${lang} doctor home requests the same exit confirmation`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await receptionFixture(page, {
      permissions: ["*"],
      lang,
      role: "doctor",
      path: "/staff/dashboard",
    });
    const base = f.day().rows[0];
    const visit = { ...base, id: base.visitId, status: "in_room", version: 9 };
    await page.route("**/api/v1/staff/dashboard", (route) =>
      route.fulfill({
        json: {
          data: {
            queue: [visit],
            room: { ...visit, visitId: visit.id },
            counts: {},
          },
        },
      }),
    );
    await page.reload();
    await page
      .locator(".doctor-home-room-row")
      .getByRole("button", {
        name: ar ? "تسجيل الخروج" : "Record room exit",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog", {
      name: ar ? "خروج من الغرفة" : "Exit room",
      exact: true,
    });
    const choice = dialog.getByRole("combobox", {
      name: ar ? "حالة الزيارة بعد الخروج" : "Visit status after exit",
    });
    await expect(choice).toHaveValue("post_consultation");
    expect(
      f.mutations.filter((c) => c.path.endsWith("/room-exit")),
    ).toHaveLength(0);
    await choice.selectOption("waiting");
    await dialog
      .getByRole("button", {
        name: ar ? "خروج من الغرفة" : "Exit room",
        exact: true,
      })
      .click();
    await expect(dialog).toHaveCount(0);
    const calls = f.mutations.filter((c) => c.path.endsWith("/room-exit"));
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toEqual({ version: 9, status: "waiting" });
  });
  for (const status of ["waiting", "post_consultation"]) {
    test(`${lang} room exit confirms ${status} and enables entry again`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      const f = await receptionFixture(page, {
        permissions: ["queue.read", "queue.manage"],
        lang,
      });
      const visit = {
        ...f.day().rows[0],
        appointmentId: undefined,
        status: "in_room",
        version: 4,
      };
      f.setDay({
        ...f.day(),
        rows: [visit],
        room: visit,
        counts: {
          expected: 0,
          waiting: 0,
          inRoom: 1,
          postConsultation: 0,
          previous: 0,
        },
      });
      await page.route("**/api/v1/staff/reception/day?**", (route) => {
        const selected = new URL(route.request().url()).searchParams.get(
          "status",
        );
        const day = f.day();
        return route.fulfill({
          json: {
            data: {
              ...day,
              rows: day.rows.filter((row: any) =>
                !selected || ["all", "arrived"].includes(selected)
                  ? true
                  : row.status === selected,
              ),
            },
          },
        });
      });
      f.pushEvent("reception.queue.changed");
      const queue = page.locator(".reception-queue-panel");
      await queue.locator('[data-status="in_room"]').click();
      const exit = queue.getByRole("button", {
        name: ar ? "خروج من الغرفة" : "Exit room",
        exact: true,
      });
      await exit.click();
      let dialog = page.getByRole("dialog", {
        name: ar ? "خروج من الغرفة" : "Exit room",
        exact: true,
      });
      const choiceLabel = ar
        ? "حالة الزيارة بعد الخروج"
        : "Visit status after exit";
      await expect(
        dialog.getByRole("combobox", { name: choiceLabel }),
      ).toBeVisible();
      expect(
        f.mutations.filter((c) => c.path.endsWith("/room-exit")),
      ).toHaveLength(0);
      await dialog
        .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
        .click();
      await expect(dialog).toHaveCount(0);
      await expect(exit).toBeEnabled();
      expect(
        f.mutations.filter((c) => c.path.endsWith("/room-exit")),
      ).toHaveLength(0);
      await exit.click();
      dialog = page.getByRole("dialog", {
        name: ar ? "خروج من الغرفة" : "Exit room",
        exact: true,
      });
      await dialog
        .getByRole("combobox", { name: choiceLabel })
        .selectOption(status);
      await page.route("**/api/v1/staff/visits/v1/room-exit", async (route) => {
        const body = route.request().postDataJSON();
        f.mutations.push({
          path: "/api/v1/staff/visits/v1/room-exit",
          method: "POST",
          body,
          key: route.request().headers()["idempotency-key"],
        });
        f.setDay({
          ...f.day(),
          rows: [{ ...visit, status: body.status, version: 5 }],
          room: null,
          counts: {
            expected: 0,
            waiting: body.status === "waiting" ? 1 : 0,
            inRoom: 0,
            postConsultation: body.status === "post_consultation" ? 1 : 0,
            previous: 0,
          },
        });
        await route.fulfill({
          json: { data: { ...visit, status: body.status, version: 5 } },
        });
      });
      await dialog.screenshot({
        path: test.info().outputPath(`exit-choice-${lang}-${status}.png`),
      });
      await dialog
        .getByRole("button", {
          name: ar ? "خروج من الغرفة" : "Exit room",
          exact: true,
        })
        .click();
      await expect(dialog).toHaveCount(0);
      const calls = f.mutations.filter((c) => c.path.endsWith("/room-exit"));
      expect(calls).toHaveLength(1);
      expect(calls[0].body).toEqual({ version: 4, status });
      expect(calls[0].key).toBeTruthy();
      await expect(queue.locator('[data-status="in_room"] b')).toHaveText("0");
      await expect(queue.locator(`[data-status="${status}"] b`)).toHaveText(
        "1",
      );
      await expect(queue.locator("tbody tr")).toHaveCount(0);
      await queue
        .locator(`.reception-queue-counts [data-status="${status}"]`)
        .click();
      await expect(queue.locator("tbody tr")).toHaveCount(1);
      await expect(queue.locator("tbody tr")).toContainText(visit.patientName);
      await expect(queue.locator(`[data-status="${status}"]`)).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await queue.screenshot({
        path: test.info().outputPath(`exit-destination-${lang}-${status}.png`),
      });
      const entry = queue.getByRole("button", {
        name: ar ? "دخول الغرفة" : "Enter room",
        exact: true,
      });
      await expect(entry).toBeEnabled();
      await entry.click();
      await page
        .getByRole("dialog")
        .getByRole("button", {
          name: ar ? "دخول الغرفة" : "Enter room",
          exact: true,
        })
        .click();
      await expect
        .poll(
          () =>
            f.mutations.filter((c) => c.path.endsWith("/room-entry")).length,
        )
        .toBe(1);
      expect(
        f.mutations.find((c) => c.path.endsWith("/room-entry"))?.body,
      ).toEqual({ version: 5 });
    });
  }
}
