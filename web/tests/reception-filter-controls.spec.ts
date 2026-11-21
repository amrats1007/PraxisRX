import { expect, test, type Locator } from "@playwright/test";
import {
  openReceptionFilters,
  receptionFixture,
} from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

async function fieldGeometry(fields: Locator) {
  return fields.evaluate((element) => {
    const style = getComputedStyle(element);
    const columns = Number(style.getPropertyValue("--filter-columns"));
    const gap = parseFloat(style.columnGap);
    const searchLabel = element
      .querySelector("input[type=search]")!
      .closest("label")!;
    const search = searchLabel.getBoundingClientRect().width;
    // Everything sharing the search field's row, including the gaps.
    const row = Array.from(element.children).filter(
      (child) =>
        Math.abs(
          child.getBoundingClientRect().top -
            searchLabel.getBoundingClientRect().top,
        ) < 1,
    );
    const rowWidth =
      row.reduce((sum, child) => sum + child.getBoundingClientRect().width, 0) +
      (row.length - 1) * gap;
    const selects = Array.from(element.querySelectorAll("select")).map(
      (select) => {
        const width = select.getBoundingClientRect().width;
        const previous = select.style.width;
        // A native select's max-content width is its longest option.
        select.style.width = "max-content";
        const longest = select.getBoundingClientRect().width;
        select.style.width = previous;
        return { name: select.closest("label")!.textContent, width, longest };
      },
    );
    return {
      column: (element.clientWidth - (columns - 1) * gap) / columns,
      search,
      rowSpace: element.clientWidth - rowWidth,
      selects,
      overflow: element.scrollWidth > element.clientWidth + 1,
    };
  });
}

for (const lang of ["ar", "en"] as const)
  for (const width of [1920, 1280, 390])
    test(`${lang} ${width}px filter selects fit their longest option and search fills its row`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1100 });
      await receptionFixture(page, { permissions: ["*"], lang });
      for (const panel of ["queue", "appointments"] as const) {
        await openReceptionFilters(page, panel, lang);
        const fields = page.locator(
          `${panel === "queue" ? ".reception-queue-panel" : ".reception-booking-panel"} .reception-filter-fields`,
        );
        await expect(fields).toBeVisible();
        const geometry = await fieldGeometry(fields);
        expect(geometry.overflow).toBe(false);
        // Search never shrinks below a column and leaves no empty row space.
        expect(geometry.search).toBeGreaterThan(geometry.column - 1);
        expect(
          Math.abs(geometry.rowSpace),
          JSON.stringify(geometry),
        ).toBeLessThan(1);
        expect(geometry.selects.length).toBeGreaterThan(2);
        for (const select of geometry.selects)
          expect(
            Math.abs(select.width - select.longest),
            JSON.stringify(select),
          ).toBeLessThan(1);
        await fields.screenshot({
          path: test.info().outputPath(`${panel}-filters.png`),
        });
      }
    });

test("booking payment and sort filters and queue sort reach the list reads", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1100 });
  const f = await receptionFixture(page, { permissions: ["*"], lang: "ar" });
  const lastRead = (path: string) => {
    const read = f.requests.filter((item) => item.includes(path)).at(-1);
    return read ? new URL(read, "http://fixture.invalid").searchParams : null;
  };
  const listRead = () => {
    const read = f.requests
      .filter(
        (item) =>
          item.includes("appointments?") && !item.includes("countsOnly"),
      )
      .at(-1);
    return read ? new URL(read, "http://fixture.invalid").searchParams : null;
  };
  const bookings = page.locator(".reception-booking-panel");
  await openReceptionFilters(page, "appointments", "ar");
  await bookings
    .getByRole("combobox", { name: "حالة الدفع", exact: true })
    .selectOption("paid");
  await expect.poll(() => listRead()?.get("payment")).toBe("paid");
  await expect
    .poll(() => lastRead("countsOnly=true")?.get("payment"))
    .toBe("paid");
  await bookings
    .getByRole("combobox", { name: "ترتيب حسب", exact: true })
    .selectOption("name");
  await expect.poll(() => listRead()?.get("sort")).toBe("name");

  const queue = page.locator(".reception-queue-panel");
  await openReceptionFilters(page, "queue", "ar");
  await queue
    .getByRole("combobox", { name: "ترتيب حسب", exact: true })
    .selectOption("arrival");
  await expect
    .poll(() => lastRead("reception/day?")?.get("sort"))
    .toBe("arrival");
});
