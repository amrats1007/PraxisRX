import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

test("all preserved document preview families load their WOFF2 faces for Arabic and Latin", async ({
  page,
}) => {
  const directory = process.env.PRAXISRX_E2E_BUILD_DIR || resolve("dist");
  const manifest = JSON.parse(
    await readFile(resolve(directory, ".vite/manifest.json"), "utf8"),
  );
  // The preview module is lazy; load its actual emitted CSS rather than only
  // the login page's entry CSS, which deliberately excludes these faces.
  const cssFiles = [
    ...new Set(Object.values(manifest).flatMap((item: any) => item.css || [])),
  ] as string[];
  const css: string[] = [];
  for (const file of cssFiles) {
    if (
      (await readFile(resolve(directory, file), "utf8")).includes(
        "Prescription Amiri",
      )
    )
      css.push(file);
  }
  expect(css.length).toBeGreaterThan(0);
  const fonts = JSON.parse(
    await readFile(resolve("src/assets/document-fonts/manifest.json"), "utf8"),
  );
  await serveRegistrationBuild(page);
  await page.route("https://document-fonts.praxisrx.invalid/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<html lang="ar" dir="rtl"><head>${css.map((file) => `<link rel="stylesheet" href="/${file}">`).join("")}</head><body></body></html>`,
    }),
  );
  await page.goto("https://document-fonts.praxisrx.invalid/");
  for (const { family } of fonts.fonts) {
    const loaded = await page.evaluate(async (family: string) => {
      const faces = await document.fonts.load(
        `16px "${family}"`,
        "عيادة الأطفال Clinic 123",
      );
      return faces.map((face) => ({
        family: face.family.replaceAll('"', ""),
        status: face.status,
      }));
    }, family);
    expect(loaded, family).toContainEqual({ family, status: "loaded" });
  }
});
