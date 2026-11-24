import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  lang = "en",
  view = "visits",
  empty = false,
  doses = [0.5],
  canonical = false,
) {
  await serveRegistrationBuild(page);
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.clock.setFixedTime(new Date("2026-10-28T10:00:00Z"));
  await page.addInitScript(
    (value) => localStorage.setItem("praxisrx-language", value),
    lang,
  );
  const requests: URL[] = [];
  const exports: URL[] = [];
  let failed = false;
  const permissions = ["reports.read"];
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    let data: any = [];
    if (url.pathname.endsWith("/setup"))
      data = { required: false, development: true };
    else if (url.pathname.endsWith("/public/clinic"))
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Test clinic" },
        policies: [],
      };
    else if (url.pathname.endsWith("/auth/me"))
      data = {
        actor: {
          id: "reporter",
          name: "Reporter",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
        },
        csrf: "fixture",
      };
    else if (url.pathname.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    else if (url.pathname.endsWith("/reports/export")) {
      exports.push(url);
      return route.fulfill({
        headers: { "Content-Type": "application/pdf" },
        body: "%PDF-1.4 synthetic report",
      });
    } else if (url.pathname.endsWith("/reports")) {
      requests.push(url);
      if (failed)
        return route.fulfill({
          status: 503,
          json: {
            error: { code: "unavailable", message: "Report unavailable" },
          },
        });
      const from = url.searchParams.get("from")!,
        to = url.searchParams.get("to")!;
      const days: any[] = [];
      for (
        let day = new Date(from + "T12:00:00Z");
        day.toISOString().slice(0, 10) <= to;
        day.setUTCDate(day.getUTCDate() + 1)
      )
        days.push({ date: day.toISOString().slice(0, 10), visits: 0 });
      if (!empty && days.length) days[days.length - 1].visits = 42;
      data = {
        from,
        to,
        asOf: "2026-10-28T10:00:00Z",
        ...(canonical
          ? {
              metadata: {
                timezone: "Africa/Cairo",
                scope: "all_matching_rows",
                snapshotAt: "2026-10-28T10:00:00Z",
                sourceEventSequence: 81,
              },
              metricResults: {
                noShowRate: {
                  value: empty ? null : 0.5,
                  availability: empty ? "no_denominator" : "available",
                  denominator: empty ? 0 : 20,
                  sampleCount: empty ? 0 : 60,
                  unknownCount: empty ? 0 : 30,
                  excludedCount: empty ? 0 : 10,
                },
              },
            }
          : {}),
        visits: empty ? 0 : 42,
        patientVolume: empty ? 0 : 31,
        patientsRegistered: empty ? 0 : 7,
        appointmentCount: empty ? 0 : 60,
        cancelledAppointments: empty ? 0 : 10,
        noShows: empty ? 0 : 10,
        lateArrivals: empty ? 0 : 2,
        unarrivedNoShows: empty ? 0 : 8,
        noShowRate: empty ? 0 : 0.2,
        visitsByDay: days,
        visitsByStatus: empty
          ? []
          : [
              { status: "waiting", count: 4 },
              { status: "post_consultation", count: 33 },
              { status: "cancelled", count: 5 },
            ],
        visitsByType: empty ? [] : [{ visitType: "consultation", count: 42 }],
        appointmentsByStatus: empty
          ? []
          : [
              { status: "arrived", count: 42 },
              { status: "no_show", count: 10 },
              { status: "cancelled", count: 10 },
            ],
        roomMinutes: empty ? 0 : 260,
        queue: {
          enteredCount: empty ? 0 : 45,
          completedCount: empty ? 0 : 40,
          waitingCount: empty ? 0 : 4,
          waitSampleCount: empty ? 0 : 42,
          averageWaitMinutes: empty ? 0 : 12.35,
          p95WaitMinutes: empty ? 0 : 28,
          roomMinutes: empty ? 0 : 260,
          invalidIntervals: 0,
        },
        diagnoses: empty
          ? []
          : Array.from({ length: 23 }, (_, index) => ({
              label: `Diagnosis ${index + 1}`,
              labelAr: `تشخيص ${index + 1}`,
              labelEn: `Diagnosis ${index + 1}`,
              stage: "final",
              count: 25 - index,
            })),
        doctorWorkload: empty
          ? []
          : [
              {
                actorId: "doctor",
                actorName: "Test clinician",
                finishedVisits: 30,
                savedRecords: 55,
              },
            ],
        vaccinations: {
          clinicAdministrations: empty ? 0 : 4,
          historyEntries: empty ? 0 : 2,
          outsideEntries: empty ? 0 : 1,
          byProduct: empty
            ? []
            : doses.map((doseAmount) => ({
                vaccineName: "تطعيم مسجل حديثًا",
                productName: "تطعيم مسجل حديثًا",
                vaccineType: "Brand A",
                administrations: 4,
                doseAmount,
                doseUnit: "ml",
                units: null,
              })),
        },
      };
    }
    return route.fulfill({ json: { data } });
  });
  await page.goto(`/staff/admin/report-${view}`);
  await expect(page.locator(".administration-reports")).toBeVisible();
  return {
    requests,
    exports,
    fail: (value: boolean) => {
      failed = value;
    },
  };
}

test("canonical report rate uses server denominator and explains unresolved cases", async ({
  page,
}) => {
  await fixture(page, "en", "visits", false, [0.5], true);
  const metric = page.locator('[data-metric="noShowRate"]');
  await expect(metric.locator("strong")).toHaveText("50%");
  await expect(metric).toContainText("Denominator: 20");
  await expect(metric).toContainText("Unresolved: 30");
  await expect(page.locator(".report-current-period")).toContainText(
    "Africa/Cairo",
  );
});

for (const lang of ["ar", "en"])
  for (const view of ["visits", "queue", "clinical"])
    test(`${lang} ${view} reports apply Cairo periods and export only the applied period`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
      const f = await fixture(page, lang, view);
      await page
        .getByRole("button", {
          name: ar ? "آخر 30 يومًا" : "Last 30 Days",
          exact: true,
        })
        .click();
      await expect
        .poll(() => f.requests.at(-1)?.searchParams.get("from"))
        .toBe("2026-09-29");
      await expect
        .poll(() => f.requests.at(-1)?.searchParams.get("to"))
        .toBe("2026-10-28");
      const previous = f.requests.length;
      if (ar && view === "visits") {
        await expect(
          page
            .getByRole("region", { name: "حالات المواعيد", exact: true })
            .getByText("حضر", { exact: true }),
        ).toBeVisible();
        await expect(
          page
            .getByRole("region", { name: "أنواع الزيارات", exact: true })
            .getByText("كشف", { exact: true }),
        ).toBeVisible();
      }
      await page
        .getByLabel(ar ? "من" : "From", { exact: true })
        .fill(ar ? "2026/10/30" : "30/10/2026");
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(
        page.getByRole("button", {
          name: ar ? "تنزيل" : "Download",
          exact: true,
        }),
      ).toBeDisabled();
      expect(f.requests).toHaveLength(previous);
      await page
        .getByLabel(ar ? "من" : "From", { exact: true })
        .fill(ar ? "2026/10/01" : "01/10/2026");
      await page
        .getByRole("button", {
          name: ar ? "عرض النتائج" : "Apply Period",
          exact: true,
        })
        .click();
      await expect
        .poll(() => f.requests.at(-1)?.searchParams.get("from"))
        .toBe("2026-10-01");
      const download = page.getByRole("button", {
        name: ar ? "تنزيل" : "Download",
        exact: true,
      });
      await expect(download).toBeEnabled();
      const report =
        view === "visits"
          ? "daily-visits"
          : view === "queue"
            ? "queue"
            : "vaccinations";
      await page.locator('select[name="report"]').selectOption(report);
      await page.locator('select[name="format"]').selectOption("pdf");
      const downloading = page.waitForEvent("download");
      await download.click();
      const artifact = await downloading;
      expect(artifact.suggestedFilename()).toContain("2026-10-01");
      expect(artifact.suggestedFilename()).toContain("2026-10-28");
      expect(f.exports.at(-1)?.searchParams.get("from")).toBe("2026-10-01");
      expect(f.exports.at(-1)?.searchParams.get("report")).toBe(report);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(
        await page.locator(".report-current-period").evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          return [...element.querySelectorAll("small, button")].every(
            (item) => {
              const rect = item.getBoundingClientRect();
              return (
                rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1
              );
            },
          );
        }),
      ).toBe(true);
      await page
        .locator(".administration-reports")
        .screenshot({ path: test.info().outputPath(`${view}-${lang}.png`) });
    });

for (const lang of ["ar", "en"])
  test(`${lang} clinical report tables search sort and paginate complete aggregates`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await fixture(page, lang, "clinical");
    const region = page.getByRole("region", {
      name: ar ? "التشخيصات المسجلة" : "Saved Diagnoses",
      exact: true,
    });
    await expect(region.locator("tbody tr")).toHaveCount(10);
    await region
      .getByRole("button", { name: ar ? "التالي" : "Next", exact: true })
      .click();
    await expect(region).toContainText(ar ? "تشخيص 11" : "Diagnosis 11");
    await region.getByRole("searchbox").fill(ar ? "تشخيص 23" : "Diagnosis 23");
    await expect(region.locator("tbody tr")).toHaveCount(1);
    await region.getByRole("searchbox").fill("");
    await region
      .getByRole("button", {
        name: ar ? "عدد الزيارات" : "Visit Count",
        exact: true,
      })
      .click();
    await expect(region.locator("tbody tr").first()).toContainText(
      ar ? "تشخيص 23" : "Diagnosis 23",
    );
    await expect(
      page.getByRole("table", {
        name: ar ? "التطعيمات المنفذة في العيادة" : "Clinic Vaccinations",
        exact: true,
      }),
    ).toContainText("0.5 ml");
  });

test("mobile report cards keep column sorting available", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 840 });
  await fixture(page, "en", "clinical");
  const region = page.getByRole("region", {
    name: "Saved Diagnoses",
    exact: true,
  });
  const sort = region.getByRole("button", { name: "Visit Count", exact: true });
  await expect(sort).toBeVisible();
  await sort.click();
  await expect(region.locator("tbody tr").first()).toContainText(
    "Diagnosis 23",
  );
});

test("empty queue samples and failed reads never show fabricated waiting metrics", async ({
  page,
}) => {
  const f = await fixture(page, "en", "queue", true);
  await expect(
    page.locator('[data-metric="averageWaitMinutes"] strong'),
  ).toHaveText("—");
  f.fail(true);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Report unavailable");
  await expect(
    page.getByRole("button", { name: "Download", exact: true }),
  ).toBeDisabled();
  await expect(page.locator('[data-metric="averageWaitMinutes"]')).toHaveCount(
    0,
  );
});

test("report presets use the Cairo date at click time after midnight", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.clock.setFixedTime(new Date("2026-10-28T20:59:00Z"));
  await page.clock.setFixedTime(new Date("2026-10-28T21:01:00Z"));
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect
    .poll(() => f.requests.at(-1)?.searchParams.get("from"))
    .toBe("2026-10-29");
  expect(f.requests.at(-1)?.searchParams.get("to")).toBe("2026-10-29");
});

test("report dose sorting compares decimal amounts while preserving units in search", async ({
  page,
}) => {
  await fixture(page, "en", "clinical", false, [0.5, 0.05, 0.25, 0.0001]);
  const region = page.getByRole("region", {
    name: "Clinic Vaccinations",
    exact: true,
  });
  await region
    .getByRole("button", { name: "Dose Amount", exact: true })
    .click();
  await expect(region.locator("tbody tr td:nth-child(4)")).toHaveText([
    "0.5 ml",
    "0.25 ml",
    "0.05 ml",
    "0.0001 ml",
  ]);
  await region
    .getByRole("button", { name: "Dose Amount", exact: true })
    .click();
  await expect(region.locator("tbody tr td:nth-child(4)")).toHaveText([
    "0.0001 ml",
    "0.05 ml",
    "0.25 ml",
    "0.5 ml",
  ]);
  await region.getByRole("searchbox").fill("0.05 ml");
  await expect(region.locator("tbody tr")).toHaveCount(1);
});
