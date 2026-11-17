import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "allow" });

test("initial clinic setup installs its offline shell and survives repeated reloads without an update failure", async ({
  page,
  request,
}) => {
  // Use the actual application server for public assets: fixture file servers
  // can hide redirects that prevent the integrity-checked worker installing.
  const document = await request.get("/index.html", { maxRedirects: 0 });
  expect(document.status()).toBe(200);
  expect(document.headers().location).toBeUndefined();

  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "ar"),
  );
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      json: {
        data: new URL(route.request().url()).pathname.endsWith("/setup")
          ? { required: true, development: false }
          : [],
      },
    }),
  );
  const failedUpdate = page.getByRole("status").filter({
    hasText: "تعذر تجهيز تحديث التطبيق",
  });
  await page.goto("/");
  await expect(page.locator(".setup-page")).toBeVisible();
  await expect
    .poll(
      () =>
        page.evaluate(
          async () =>
            (await navigator.serviceWorker.getRegistration())?.active?.state,
        ),
      { timeout: 30000 },
    )
    .toBe("activated");
  await expect(failedUpdate).toHaveCount(0);

  for (let reload = 0; reload < 2; reload++) {
    await page.reload();
    await expect(page.locator(".setup-page")).toBeVisible();
    expect(
      await page.evaluate(() => navigator.serviceWorker.controller?.state),
    ).toBe("activated");
    await expect(failedUpdate).toHaveCount(0);
  }
});
