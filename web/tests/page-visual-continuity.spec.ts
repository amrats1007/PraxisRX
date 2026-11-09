import { test, expect } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

test.use({ serviceWorkers: "block" });

test("clinical navigation shows its heading and tabs while the initial clinical data is loading", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  const f = await receptionFixture(page, {
    role: "doctor",
    permissions: ["*"],
    path: "https://clinical-continuity.praxisrx.invalid/staff/dashboard",
  });
  const home = page.locator(".doctor-home");
  await expect(home.locator(".reception-home-waiting tbody tr")).toHaveCount(1);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requested = false;
  await page.route("**/api/v1/staff/visits?**", async (route) => {
    if (new URL(route.request().url()).searchParams.get("status") !== "in_room")
      return route.fallback();
    requested = true;
    await held;
    await route.fallback();
  });
  try {
    await page
      .locator(".home-app-cards")
      .getByRole("button", { name: "Clinical workspace", exact: true })
      .click();
    await expect.poll(() => requested).toBe(true);
    await expect(page.locator(".clinical-workspace")).toBeVisible();
    await expect(page.locator(".clinical-page-heading")).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Patient care sections" }),
    ).toBeVisible();
  } finally {
    release();
  }
  await expect(page.locator(".clinical-workspace")).toBeVisible();
  await expect(page.locator("main.workspace-main")).not.toHaveAttribute(
    "inert",
    "",
  );
  expect(f.mutations).toHaveLength(0);
});

for (const label of ["Patients", "Follow-up booking requests"]) {
  test(`reception ${label} keeps its page heading stable from its first visible frame`, async ({
    page,
  }, info) => {
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      role: "assistant",
      permissions: ["*"],
      lang: "en",
      path: `https://reception-${label.replaceAll(" ", "-").toLowerCase()}.praxisrx.invalid/staff/dashboard`,
    });
    await expect(page.locator(".reception-home-waiting tbody tr")).toHaveCount(
      1,
    );
    await page.evaluate(() => document.fonts.ready);
    const homeTop = await page
      .locator(".reception-home")
      .evaluate((node) => node.getBoundingClientRect().top);
    const manifest = JSON.parse(
      await readFile(
        resolve(
          process.env.PRAXISRX_E2E_BUILD_DIR || "dist",
          ".vite/manifest.json",
        ),
        "utf8",
      ),
    );
    const entry: any = Object.values(manifest).find(
      (item: any) =>
        item.name ===
          (label === "Patients"
            ? "operations"
            : "reception-booking-requests") && item.isDynamicEntry,
    );
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let requested = false;
    await page.route("**/" + entry.file, async (route) => {
      requested = true;
      await held;
      await route.fallback();
    });
    await page.evaluate(() => {
      const frames: unknown[] = [];
      (window as any).visualFrames = frames;
      const sample = () => {
        const heading = document.querySelector("main .page-heading");
        frames.push({
          title: heading?.querySelector("h1,h2")?.textContent,
          top: heading?.getBoundingClientRect().top,
          scroll: window.scrollY,
        });
        (window as any).visualFrame = requestAnimationFrame(sample);
      };
      sample();
    });
    await page
      .locator(".home-app-cards")
      .getByRole("button", { name: label, exact: true })
      .click();
    try {
      await expect.poll(() => requested).toBe(true);
      const duringTop = await page
        .locator(".reception-home")
        .evaluate((node) => node.getBoundingClientRect().top);
      expect(Math.abs(duringTop - homeTop)).toBeLessThanOrEqual(1);
    } finally {
      release();
    }
    await expect(page.locator("main .page-heading")).toContainText(label);
    await expect(page.locator(".global-data-loading:visible")).toHaveCount(0);
    // Observe real painted frames after the final read as well as during mounting.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          let n = 0;
          const next = () =>
            ++n === 12 ? resolve() : requestAnimationFrame(next);
          requestAnimationFrame(next);
        }),
    );
    const frames = await page.evaluate(() => {
      cancelAnimationFrame((window as any).visualFrame);
      return (window as any).visualFrames;
    });
    await info.attach("painted-heading-positions", {
      body: JSON.stringify(frames),
      contentType: "application/json",
    });
    const positions = frames
      .filter((frame: any) => frame.title === label)
      .map((frame: any) => frame.top as number);
    expect(positions.length).toBeGreaterThan(0);
    expect(Math.max(...positions) - Math.min(...positions)).toBeLessThanOrEqual(
      1,
    );
    expect(
      frames
        .filter((frame: any) => frame.title === label)
        .every((frame: any) => frame.scroll === 0),
    ).toBe(true);
  });
}
