import { test, expect } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);
const modulePath = "src/scheduling/portal-capacity-fields.tsx";
const visitTypes = [
  { id: "consult", nameAr: "كشف", nameEn: "Consultation", enabled: true },
  { id: "followup", nameAr: "متابعة", nameEn: "Follow-Up", enabled: true },
  { id: "disabled", nameAr: "موقوف", nameEn: "Disabled", enabled: false },
];

function portalExports() {
  if (!existsSync(modulePath)) return {} as any;
  const bundle = buildSync({
    stdin: {
      contents: 'export * from "./src/scheduling/portal-capacity-fields";',
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    alias: sourceAliases,
    platform: "node",
    format: "cjs",
    jsx: "automatic",
    external: ["react", "react/*"],
    loader: { ".css": "empty" },
    write: false,
  });
  const compiled = { exports: {} as any };
  new Function("require", "module", "exports", bundle.outputFiles[0].text)(
    require,
    compiled,
    compiled.exports,
  );
  return compiled.exports;
}

test("legacy portal settings leave all booking caps unlimited", () => {
  const { portalCapacityDrafts, portalCapacityValue } = portalExports();
  expect(portalCapacityDrafts).toEqual(expect.any(Function));
  const draft = portalCapacityDrafts();
  expect(draft).toEqual({ daily: "", total: "", visitTypes: [] });
  expect(portalCapacityValue(draft, visitTypes, "en")).toEqual({});
});

test("portal caps round-trip zero, daily type limits and the total future count independently", () => {
  const { portalCapacityDrafts, portalCapacityValue } = portalExports();
  expect(portalCapacityDrafts).toEqual(expect.any(Function));
  const settings = {
    portalLimits: {
      daily: 8,
      total: 25,
      visitTypes: [
        { visitType: "consult", daily: 0 },
        { visitType: "followup", daily: 4 },
      ],
    },
  };
  const draft = portalCapacityDrafts(settings);
  expect(draft).toEqual({
    daily: "8",
    total: "25",
    visitTypes: [
      { visitType: "consult", daily: "0" },
      { visitType: "followup", daily: "4" },
    ],
  });
  expect(portalCapacityValue(draft, visitTypes, "ar")).toEqual(
    settings.portalLimits,
  );
});

test("null and blank portal caps are unlimited; disabled types retain their caps and deleted types are removed", () => {
  const { portalCapacityDrafts, portalCapacityValue } = portalExports();
  expect(portalCapacityDrafts).toEqual(expect.any(Function));
  const draft = portalCapacityDrafts({
    portalLimits: {
      daily: null,
      total: 0,
      visitTypes: [
        { visitType: "consult", daily: null },
        { visitType: "disabled", daily: 2 },
        { visitType: "deleted", daily: 5 },
      ],
    },
  });
  draft.daily = "   ";
  expect(portalCapacityValue(draft, visitTypes, "en")).toEqual({
    total: 0,
    visitTypes: [{ visitType: "disabled", daily: 2 }],
  });
});

for (const invalid of ["-1", "1.5", "NaN", "Infinity", "9007199254740992"]) {
  test(`invalid portal cap ${invalid} cannot be saved in any cap field`, () => {
    const { portalCapacityDrafts, portalCapacityValue } = portalExports();
    expect(portalCapacityDrafts).toEqual(expect.any(Function));
    for (const field of ["daily", "total"])
      expect(() =>
        portalCapacityValue(
          { ...portalCapacityDrafts(), [field]: invalid },
          visitTypes,
          "en",
        ),
      ).toThrow(/whole|integer/i);
    expect(() =>
      portalCapacityValue(
        {
          daily: "",
          total: "",
          visitTypes: [{ visitType: "consult", daily: invalid }],
        },
        visitTypes,
        "ar",
      ),
    ).toThrow(/صحيح/);
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} portal editor updates distinct caps and clears a cap to unlimited on a narrow screen`, async ({
    page,
  }) => {
    expect(existsSync(modulePath)).toBeTruthy();
    const bundle = buildSync({
      stdin: {
        contents: `
          import React, {useState} from "react";
          import {createRoot} from "react-dom/client";
          import {PortalCapacityEditor, portalCapacityDrafts, portalCapacityValue} from "./src/scheduling/portal-capacity-fields";
          import {AppContext} from "./src/shared/ui";
          function Harness() {
            const [draft,setDraft] = useState(portalCapacityDrafts({portalLimits:{total:20,visitTypes:[{visitType:"disabled",daily:2}]}}));
            const visitTypes = ${JSON.stringify(visitTypes)};
            return <AppContext.Provider value={{lang:${JSON.stringify(lang)}}}>
              <PortalCapacityEditor draft={draft} onChange={setDraft} visitTypes={visitTypes}/>
              <pre id="value">{JSON.stringify(portalCapacityValue(draft,visitTypes,${JSON.stringify(lang)}))}</pre>
            </AppContext.Provider>;
          }
          createRoot(document.getElementById("root")).render(<Harness/>);
        `,
        resolveDir: process.cwd(),
        loader: "tsx",
      },
      bundle: true,
      alias: sourceAliases,
      platform: "browser",
      format: "iife",
      jsx: "automatic",
      loader: { ".css": "empty" },
      write: false,
    }).outputFiles[0].text;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.setContent(
      `<html dir="${lang === "ar" ? "rtl" : "ltr"}"><body><div id="root"></div></body></html>`,
    );
    await page.addStyleTag({ content: readFileSync("src/style.css", "utf8") });
    await page.addStyleTag({
      content: readFileSync("src/scheduling/portal-capacity-fields.css", "utf8"),
    });
    await page.addScriptTag({ content: bundle });
    if (lang === "ar") {
      await page.setViewportSize({ width: 1440, height: 900 });
      const heading = page.getByRole("heading", {
        name: "حدود الحجز عبر بوابة المرضى",
      });
      const help = page.locator(".portal-capacity-editor p");
      await expect(heading).toBeVisible();
      await expect(help).toBeVisible();
      const headingBounds = (await heading.boundingBox())!;
      const helpBounds = (await help.boundingBox())!;
      expect(
        helpBounds.y - headingBounds.y - headingBounds.height,
      ).toBeLessThanOrEqual(4);
      expect(await help.innerText()).toBe(
        "تحتسب هذه الحدود حجوزات أولياء الأمور عبر البوابة فقط، وتشمل الزيارات العادية والعاجلة معاً.\n" +
          "تُطبّق جميع الحدود معاً؛ الحقل الفارغ بلا حد، والصفر يمنع الحجز عبر البوابة للفئة المحددة.",
      );
      await page.setViewportSize({ width: 390, height: 844 });
    }
    const daily = page.getByLabel(
      lang === "ar"
        ? "الحد اليومي لجميع حجوزات البوابة"
        : "Daily Limit for All Portal Bookings",
      { exact: true },
    );
    await expect(daily).toBeVisible();
    await expect(daily).not.toHaveAttribute("required");
    await daily.fill("8");
    await expect(page.locator(".portal-capacity-type label")).toHaveText(
      lang === "ar" ? ["كشف", "متابعة"] : ["Consultation", "Follow-Up"],
    );
    await page
      .getByRole("spinbutton", {
        name: lang === "ar" ? "كشف" : "Consultation",
        exact: true,
      })
      .fill("0");
    await expect(page.locator("#value")).toHaveText(
      JSON.stringify({
        daily: 8,
        total: 20,
        visitTypes: [
          { visitType: "consult", daily: 0 },
          { visitType: "disabled", daily: 2 },
        ],
      }),
    );
    await daily.fill("");
    await expect(page.locator("#value")).toHaveText(
      JSON.stringify({
        total: 20,
        visitTypes: [
          { visitType: "consult", daily: 0 },
          { visitType: "disabled", daily: 2 },
        ],
      }),
    );
    expect(
      await page
        .locator(".portal-capacity-editor")
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    ).toBeTruthy();
  });
}
