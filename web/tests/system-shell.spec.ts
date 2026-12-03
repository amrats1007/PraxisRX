import { test, expect, type Page } from "@playwright/test";

// Keep page.route fixtures authoritative when exercising the production shell.
test.use({ serviceWorkers: "block" });

const policies = ["terms", "privacy", "refund"].flatMap((kind) =>
  ["ar", "en"].map((language) => ({
    id: kind + "-" + language,
    kind,
    language,
    title: language === "ar" ? "سياسة العيادة " + kind : "Clinic " + kind,
    content:
      language === "ar"
        ? "سياسة عربية منشورة " + kind
        : "Published clinic policy " + kind,
    version: 3,
  })),
);

async function shell(
  page: Page,
  options: {
    lang?: "ar" | "en";
    dark?: boolean;
    setup?: boolean;
    path?: string;
    policies?: typeof policies;
  } = {},
) {
  await page.addInitScript(
    ({ lang, dark }) => {
      if (!localStorage.getItem("praxisrx-language"))
        localStorage.setItem("praxisrx-language", lang);
      if (!localStorage.getItem("praxisrx-theme"))
        localStorage.setItem("praxisrx-theme", dark ? "dark" : "light");
    },
    { lang: options.lang || "en", dark: options.dark || false },
  );
  await page.route("**/api/v1/setup", (route) =>
    route.fulfill({
      json: { data: { required: options.setup || false, development: true } },
    }),
  );
  await page.route("**/api/v1/public/clinic", (route) =>
    route.fulfill({
      json: {
        data: {
          clinic: { nameAr: "عيادة الاختبار", nameEn: "Test clinic" },
          policies: options.policies || policies,
        },
      },
    }),
  );
  await page.route("**/api/v1/public/policies", (route) =>
    route.fulfill({
      json: { data: options.policies || policies },
    }),
  );
  await page.route("**/api/v1/guardian/auth/me", (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: "unauthorized", message: "Sign In" } },
    }),
  );
  await page.goto(options.path || "/");
}

test("icon-only header controls remain accessible and retain choices across reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await shell(page);
  const language = page.getByRole("button", { name: "Language", exact: true });
  const appearance = page.getByRole("button", {
    name: "Appearance",
    exact: true,
  });
  await expect(language).toHaveText("");
  for (const control of [language, appearance]) {
    const box = await control.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  const symbol = page.locator(".public-header .brand-symbol");
  const brand = page.locator(".public-header .brand-name");
  await expect(brand).toHaveText("PraxisRX");
  await expect(symbol).toHaveAttribute("src", /^data:image\/png;base64,/);
  const expectLogoOnLeft = async () => {
    const symbolBox = (await symbol.boundingBox())!;
    const nameBox = (await brand.boundingBox())!;
    expect(symbolBox.x + symbolBox.width).toBeLessThan(nameBox.x);
  };
  await expectLogoOnLeft();
  await appearance.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(symbol).toHaveAttribute("src", /^data:image\/png;base64,/);
  await language.click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(brand).toHaveText("PraxisRX");
  await expect(brand).toHaveAttribute("dir", "ltr");
  await expectLogoOnLeft();
  await expect(page).toHaveTitle("PraxisRX");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expectLogoOnLeft();
  await expect(
    page.getByRole("button", { name: "المظهر", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} footer policies open published content from setup and login without leaving the form`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const location of [
      { setup: true, path: "/" },
      { setup: false, path: "/guardian" },
    ]) {
      await shell(page, { lang, dark: true, ...location });
      const username = page.locator('input[name="username"]');
      await username.fill("retained-draft");
      const footer = page.locator("footer.attribution");
      await expect(page.locator(".public-header .brand-name")).toHaveText(
        "PraxisRX",
      );
      await expect(footer.locator(".footer-system .brand-name")).toHaveText(
        "PraxisRX",
      );
      await expect(footer.locator(".brand-symbol")).toHaveAttribute(
        "src",
        /^data:image\/png;base64,/,
      );
      const footerSymbol = (await footer
        .locator(".brand-symbol")
        .boundingBox())!;
      const footerName = (await footer.locator(".brand-name").boundingBox())!;
      const footerRelease = (await footer
        .locator(".footer-release")
        .boundingBox())!;
      expect(footerSymbol.x + footerSymbol.width).toBeLessThan(footerName.x);
      expect(footerRelease.y).toBeGreaterThanOrEqual(
        footerName.y + footerName.height,
      );
      await expect(footer.locator(".footer-release")).toHaveText(
        lang === "ar" ? "إصدار 1.0.0" : "Version 1.0.0",
      );
      await expect(footer.locator(".footer-release")).toHaveAttribute(
        "dir",
        lang === "ar" ? "rtl" : "ltr",
      );
      await expect(footer.locator(".footer-release bdi")).toHaveAttribute(
        "dir",
        "ltr",
      );
      await expect(footer.locator(".footer-copyright")).toContainText(
        lang === "ar"
          ? "تم تطوير نظام PraxisRX بواسطة"
          : "PraxisRX is developed and owned by",
      );
      if (!location.setup)
        await expect(page.locator(".portal-clinic-identity strong")).toHaveText(
          lang === "ar" ? "عيادة الاختبار" : "Test clinic",
        );
      await expect(footer).toContainText("1.0.0");
      await expect(footer).toContainText(
        lang === "ar"
          ? "رعاية منظّمة، وسجل آمن."
          : "Organized care, a secure record.",
      );
      await expect(
        footer.getByRole("link", {
          name: lang === "ar" ? "مسك التقنية" : "MiskTech",
          exact: true,
        }),
      ).toHaveAttribute("href", "https://misktech.vercel.app/");
      // Each link reads as the clinic's published title, not the policy kind.
      for (const kind of ["terms", "privacy", "refund"]) {
        const label =
          lang === "ar" ? "سياسة العيادة " + kind : "Clinic " + kind;
        const link = footer.getByRole("button", { name: label, exact: true });
        await link.scrollIntoViewIfNeeded();
        const footerHeight = (await footer.boundingBox())!.height;
        const pageHeight = await page.evaluate(
          () => document.documentElement.scrollHeight,
        );
        await link.click();
        await expect(link).toHaveAttribute("aria-expanded", "true");
        const dialog = page.getByRole("dialog", {
          name: lang === "ar" ? "سياسة العيادة " + kind : "Clinic " + kind,
          exact: true,
        });
        await expect(dialog).toBeVisible();
        await expect(dialog).toHaveAttribute("aria-modal", "true");
        await expect(dialog).toContainText(
          lang === "ar"
            ? "سياسة عربية منشورة " + kind
            : "Published clinic policy " + kind,
        );
        const box = (await dialog.boundingBox())!;
        expect(Math.abs(box.x + box.width / 2 - 195)).toBeLessThan(2);
        expect(Math.abs(box.y + box.height / 2 - 422)).toBeLessThan(2);
        expect((await footer.boundingBox())!.height).toBe(footerHeight);
        expect(
          await page.evaluate(() => document.documentElement.scrollHeight),
        ).toBe(pageHeight);
        const close = dialog.getByRole("button", {
          name: lang === "ar" ? "إغلاق السياسة" : "Close Policy",
          exact: true,
        });
        await expect(close).toBeFocused();
        await page.keyboard.press("Shift+Tab");
        await expect(dialog.locator(".modal-content")).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(close).toBeFocused();
        await expect(page).toHaveURL(
          new RegExp(location.path === "/" ? "/$" : "/guardian$"),
        );
        await expect(username).toHaveValue("retained-draft");
        await page.keyboard.press("Escape");
        await expect(dialog).not.toBeVisible();
        await expect(link).toHaveAttribute("aria-expanded", "false");
        await expect(link).toBeFocused();
      }
      const mainBox = await page.locator("main.public-main").boundingBox();
      const footerBox = await footer.boundingBox();
      // Gecko rounds adjacent fractional layout coordinates independently.
      expect(footerBox!.y + 0.5).toBeGreaterThanOrEqual(
        mainBox!.y + mainBox!.height,
      );
      expect(
        await footer.evaluate((element) => getComputedStyle(element).position),
      ).toBe("static");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(390);
    }
  });
}

test("an unpublished clinic policy is explained without fabricating policy text", async ({
  page,
}) => {
  await shell(page, { setup: true, policies: [] });
  const footer = page.locator("footer.attribution");
  await footer
    .getByRole("button", { name: "Privacy and Data Security", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Privacy and Data Security" }),
  ).toContainText(
    "This policy will be available after the clinic publishes it.",
  );
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} footer policy displays the version beside the title`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await shell(page, { lang, path: "/guardian" });
    const title = lang === "ar" ? "سياسة العيادة terms" : "Clinic terms";
    await page.getByRole("button", { name: title, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    const version = dialog.locator(".footer-policy-version");
    await expect(version).toHaveText(
      lang === "ar" ? "الإصدار 3" : "Version 3",
    );
    await expect(
      dialog.locator(".modal-heading .footer-policy-version"),
    ).toBeVisible();
    const titleBox = (await dialog.getByRole("heading").boundingBox())!;
    const versionBox = (await version.boundingBox())!;
    expect(versionBox.y).toBeLessThan(titleBox.y + titleBox.height);
    expect(versionBox.y + versionBox.height).toBeGreaterThan(titleBox.y);
    if (lang === "ar")
      expect(versionBox.x + versionBox.width).toBeLessThan(titleBox.x);
    else expect(versionBox.x).toBeGreaterThan(titleBox.x + titleBox.width);
  });
}

test("footer leaves out a published policy the clinic hid from it", async ({
  page,
}) => {
  const hiddenArabicPrivacy = policies.map((policy) => ({
    ...policy,
    footer: !(policy.kind === "privacy" && policy.language === "ar"),
  }));
  await shell(page, { lang: "ar", policies: hiddenArabicPrivacy });
  const footer = page.locator("footer.attribution");
  await expect(
    footer.getByRole("button", { name: "سياسة العيادة terms", exact: true }),
  ).toBeVisible();
  await expect(
    footer.getByRole("button", { name: "سياسة العيادة refund", exact: true }),
  ).toBeVisible();
  await expect(
    footer.getByRole("button", { name: "سياسة العيادة privacy", exact: true }),
  ).toHaveCount(0);
  // The choice belongs to the Arabic version; the English footer keeps it.
  await page.evaluate(() => localStorage.setItem("praxisrx-language", "en"));
  await page.reload();
  await expect(
    footer.getByRole("button", { name: "Clinic privacy", exact: true }),
  ).toBeVisible();
});

test("footer links read as the published policy titles", async ({ page }) => {
  await shell(page, { lang: "ar" });
  const links = page.locator("footer.attribution .footer-policy-links button");
  await expect(links).toHaveText([
    "سياسة العيادة terms",
    "سياسة العيادة privacy",
    "سياسة العيادة refund",
  ]);
  // A kind without a published version keeps its generic name.
  await shell(page, {
    lang: "ar",
    policies: policies.filter((policy) => policy.kind !== "refund"),
  });
  await expect(links).toHaveText([
    "سياسة العيادة terms",
    "سياسة العيادة privacy",
    "شروط الاسترداد",
  ]);
});

test("footer drops the policy links when every published policy is hidden", async ({
  page,
}) => {
  await shell(page, {
    lang: "ar",
    policies: policies.map((policy) => ({ ...policy, footer: false })),
  });
  const footer = page.locator("footer.attribution");
  await expect(footer.locator(".footer-copyright")).toBeVisible();
  await expect(footer.locator(".footer-policy-links")).toHaveCount(0);
});

test("footer uses the published alternative language when the selected policy has no translation", async ({
  page,
}) => {
  await shell(page, {
    lang: "ar",
    policies: policies.filter((policy) => policy.language === "en"),
  });
  const footer = page.locator("footer.attribution");
  const link = footer.getByRole("button", {
    name: "Clinic privacy",
    exact: true,
  });
  await expect(link).toHaveAttribute("lang", "en");
  await expect(link).toHaveAttribute("dir", "ltr");
  await link.click();
  await expect(page.getByRole("dialog").locator(".policy-text")).toContainText(
    "Published clinic policy privacy",
  );
  await expect(
    page.getByRole("dialog").locator(".policy-text"),
  ).toHaveAttribute("lang", "en");
  await expect(
    page.getByRole("dialog").locator(".policy-text"),
  ).toHaveAttribute("dir", "ltr");
});

test("long published policies scroll inside the modal and close by button or backdrop", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const longContent = Array.from(
    { length: 80 },
    (_, index) => "Published policy paragraph " + index,
  ).join("\n\n");
  await shell(page, {
    setup: true,
    policies: policies.map((policy) => ({ ...policy, content: longContent })),
  });
  const trigger = page.getByRole("button", {
    name: "Clinic privacy",
    exact: true,
  });
  await trigger.click();
  const dialog = page.getByRole("dialog", {
    name: "Clinic privacy",
    exact: true,
  });
  await expect(dialog).toContainText("Published policy paragraph 79");
  const content = dialog.locator(".modal-content");
  expect(
    await content.evaluate(
      (element) => element.scrollHeight > element.clientHeight,
    ),
  ).toBe(true);
  await content.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(
    await content.evaluate((element) => element.scrollTop),
  ).toBeGreaterThan(0);
  await dialog.getByRole("button", { name: "Close Policy" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
});
