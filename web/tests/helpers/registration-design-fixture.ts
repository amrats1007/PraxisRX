import { expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { receptionFixture } from "./reception-fixture.ts";

export async function serveRegistrationBuild(page: Page) {
  // Serve the production build locally through routing so these UI checks do not
  // depend on a clinic service, Vite, or a listening TCP port.
  await page.route("**/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith("/api/")) return route.fallback();
    const asset =
      path.startsWith("/assets/") ||
      path.startsWith("/brand/") ||
      ["/manifest.webmanifest", "/pwa-install.js", "/sw.js"].includes(path)
        ? path.slice(1)
        : "index.html";
    const mime: Record<string, string> = {
      ".js": "application/javascript",
      ".css": "text/css",
      ".html": "text/html",
      ".woff2": "font/woff2",
      ".woff": "font/woff",
      ".png": "image/png",
      ".svg": "image/svg+xml",
      ".webmanifest": "application/manifest+json",
    };
    await route.fulfill({
      body: await readFile(
        process.env.PRAXISRX_E2E_BUILD_DIR
          ? resolve(process.env.PRAXISRX_E2E_BUILD_DIR, asset)
          : new URL(`../../dist/${asset}`, import.meta.url),
      ),
      contentType: mime[extname(asset)] || "application/octet-stream",
    });
  });
}

export async function registrationDesignFixture(
  page: Page,
  {
    lang = "ar",
    patientOnly = false,
    extraPermissions = [],
    permissions,
  }: {
    lang?: "ar" | "en";
    patientOnly?: boolean;
    extraPermissions?: string[];
    permissions?: string[];
  } = {},
) {
  await serveRegistrationBuild(page);
  const fixture = await receptionFixture(page, {
    permissions:
      permissions ||
      (patientOnly
        ? ["patients.register", "patients.create", ...extraPermissions]
        : [
            "queue.read",
            "queue.manage",
            "visits.create",
            "appointments.manage",
            "appointments.create",
            "patients.read",
            "patients.register",
            "patients.create",
            ...extraPermissions,
          ]),
    lang,
  });
  const patient = {
    id: "design-patient",
    patientNumber: "2046",
    name: lang === "ar" ? "نور للاختبار" : "Nour Synthetic",
    dob: "2023-05-01",
    gender: "female",
    phone: "01011111111",
    address:
      lang === "ar" ? "عنوان اصطناعي للمعاينة" : "Synthetic patient address",
    version: 1,
  };
  await page.route("**/api/v1/staff/patients?**", (route) => {
    const query = new URL(route.request().url()).searchParams.get("search");
    return route.fulfill({
      json: {
        data: query === "Nour" || query === patient.phone ? [patient] : [],
      },
    });
  });
  await page.route("**/api/v1/staff/patients/design-patient", (route) =>
    route.fulfill({ json: { data: patient } }),
  );
  await expect(
    page.locator(
      permissions ? ".reception-patient-search" : ".reception-heading-actions",
    ),
  ).toBeVisible();
  return { ...fixture, patient, ar: lang === "ar" };
}
