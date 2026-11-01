import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

const titles = {
  terms: { ar: "شروط الاستخدام", en: "Terms of use" },
  privacy: { ar: "الخصوصية", en: "Privacy policy" },
  refund: { ar: "الاسترداد", en: "Refund policy" },
};
const kinds = ["terms", "privacy", "refund"] as const;
const defaults = kinds.flatMap((kind) =>
  (["ar", "en"] as const).map((language) => ({
    id: `${kind}-${language}-1`,
    kind,
    language,
    title: titles[kind][language],
    content: readFileSync(
      new URL(
        `../../internal/auth/default-policies/${kind}-${language}.txt`,
        import.meta.url,
      ),
      "utf8",
    )
      .replace(/\r\n/g, "\n")
      .trim(),
    version: 1,
    published: true,
  })),
);

async function clinicPolicies(
  page: Page,
  lang: "ar" | "en",
  options: { publicPage?: boolean; setup?: boolean } = {},
) {
  const permissions = ["settings.manage"];
  let publicPage = !!options.publicPage;
  const policies = structuredClone(defaults);
  const writes: Record<string, unknown>[] = [];
  let failNextWrite = false;
  const current = () =>
    policies.filter(
      (row) =>
        row.published &&
        !policies.some(
          (other) =>
            other.published &&
            other.kind === row.kind &&
            other.language === row.language &&
            other.version > row.version,
        ),
    );
  await page.addInitScript(
    (language) => localStorage.setItem("praxisrx-language", language),
    lang,
  );
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/setup"))
      data = { required: !!options.setup, development: true };
    else if (path.endsWith("/auth/me")) {
      if (publicPage) {
        await route.fulfill({
          status: 401,
          json: { error: { code: "unauthorized", message: "Sign in" } },
        });
        return;
      }
      data = {
        actor: {
          id: "synthetic-admin",
          name: "Synthetic admin",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "synthetic-csrf",
      };
    } else if (path.endsWith("/staff/application-access"))
      data = openApplicationStates(permissions);
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Test clinic" },
        policies: current(),
        visitTypes: [],
        guardianPortalEnabled: true,
      };
    else if (path.endsWith("/public/policies")) data = current();
    else if (path.endsWith("/staff/policies")) {
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        writes.push(body);
        if (failNextWrite) {
          failNextWrite = false;
          await route.fulfill({
            status: 500,
            json: {
              error: {
                code: "internal",
                message: "Synthetic policy save failure",
              },
            },
          });
          return;
        }
        const version =
          Math.max(
            0,
            ...policies
              .filter(
                (row) =>
                  row.kind === body.kind && row.language === body.language,
              )
              .map((row) => row.version),
          ) + 1;
        const row = {
          ...body,
          id: `${body.kind}-${body.language}-${version}`,
          version,
        };
        policies.push(row);
        data = row;
      } else data = [...policies].sort((a, b) => b.version - a.version);
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto(
    options.publicPage
      ? options.setup
        ? "/"
        : "/guardian"
      : "/staff/admin/policies?section=versions",
  );
  if (options.publicPage)
    await expect(page.locator('input[name="username"]')).toBeVisible();
  await expect(page.locator("footer.attribution")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return {
    policies,
    writes,
    openPublicPage: async () => {
      publicPage = true;
      await page.goto("/guardian");
    },
    failNext: () => {
      failNextWrite = true;
    },
  };
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} default policy texts are readable before setup and at sign-in`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const setup of [true, false]) {
      await clinicPolicies(page, lang, { publicPage: true, setup });
      for (const kind of kinds) {
        const row = defaults.find(
          (policy) => policy.kind === kind && policy.language === lang,
        )!;
        const label =
          lang === "ar"
            ? titles[kind].ar
            : kind === "privacy"
              ? "Privacy"
              : kind === "refund"
                ? "Refund"
                : titles.terms.en;
        const link = page
          .locator("footer.attribution")
          .getByRole("button", { name: label, exact: true });
        await link.scrollIntoViewIfNeeded();
        await link.click();
        const dialog = page.getByRole("dialog", {
          name: row.title,
          exact: true,
        });
        const text = dialog.locator(".policy-text");
        await expect(text).toHaveText(row.content);
        await expect(text).toHaveAttribute("lang", lang);
        await expect(text).toHaveAttribute(
          "dir",
          lang === "ar" ? "rtl" : "ltr",
        );
        expect(await text.textContent()).toBe(row.content);
        await dialog
          .getByRole("button", {
            name: lang === "ar" ? "إغلاق السياسة" : "Close policy",
            exact: true,
          })
          .click();
      }
    }
  });

  test(`${lang} administrator edits a default as a published new version and can cancel without saving`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const fixture = await clinicPolicies(page, lang);
    const original = defaults.find(
      (row) => row.kind === "terms" && row.language === lang,
    )!;
    const originalRow = page
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", { name: original.title, exact: true }),
      })
      .filter({ has: page.getByRole("cell", { name: lang, exact: true }) });
    await originalRow
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    const form = page.locator("form");
    await expect(
      form.getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      form.getByRole("button", {
        name: lang === "ar" ? "إلغاء" : "Cancel",
        exact: true,
      }),
    ).toBeVisible();
    await expect(form.locator(".form-actions")).toHaveCSS(
      "border-block-start-width",
      "0px",
    );
    await form.screenshot({
      path: test.info().outputPath(`policy-edit-form-${lang}.png`),
    });
    await expect(form.locator('[name="kind"]')).toHaveValue("terms");
    await expect(form.locator('[name="kind"]')).toBeDisabled();
    await expect(form.locator('[name="language"]')).toHaveValue(lang);
    await expect(form.locator('[name="language"]')).toBeDisabled();
    await expect(form.locator('[name="title"]')).toHaveValue(original.title);
    await expect(form.locator('[name="content"]')).toHaveValue(
      original.content,
    );
    await expect(form.locator('[name="published"]')).toHaveValue("true");
    const title =
      lang === "ar" ? "شروط العيادة المعدلة" : "Updated clinic terms";
    const content =
      lang === "ar"
        ? "نص عدّله الأدمن للعيادة.\nتواصل مع العيادة للاستفسار."
        : "Text edited by the clinic administrator.\nContact the clinic with questions.";
    await form.locator('[name="title"]').fill(title);
    await form.locator('[name="content"]').fill(content);
    await form
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect(page.locator("form")).toHaveCount(0);
    expect(fixture.writes).toEqual([
      { kind: "terms", language: lang, title, content, published: true },
    ]);
    expect(fixture.policies.find((row) => row.id === original.id)).toEqual(
      original,
    );
    expect(
      fixture.policies.filter(
        (row) => row.kind !== "terms" || row.language !== lang,
      ),
    ).toEqual(
      defaults.filter((row) => row.kind !== "terms" || row.language !== lang),
    );
    await page.reload();
    const updated = page
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: title, exact: true }) });
    await expect(
      updated.getByRole("cell", { name: "2", exact: true }),
    ).toBeVisible();
    await updated
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await expect(page.locator('[name="content"]')).toHaveValue(content);
    await page.locator('[name="content"]').fill("Unsaved change");
    await page
      .getByRole("button", {
        name: lang === "ar" ? "إلغاء" : "Cancel",
        exact: true,
      })
      .click();
    await expect(page.locator("form")).toHaveCount(0);
    expect(fixture.writes).toHaveLength(1);
    await fixture.openPublicPage();
    await page
      .locator("footer.attribution")
      .getByRole("button", {
        name: lang === "ar" ? "شروط الاستخدام" : "Terms of use",
        exact: true,
      })
      .click();
    await expect(
      page
        .getByRole("dialog", { name: title, exact: true })
        .locator(".policy-text"),
    ).toHaveText(content);
  });

  test(`${lang} failed edits retain the text and saving a draft leaves the published default available`, async ({
    page,
  }) => {
    const fixture = await clinicPolicies(page, lang);
    const original = defaults.find(
      (row) => row.kind === "privacy" && row.language === lang,
    )!;
    await page
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", { name: original.title, exact: true }),
      })
      .filter({ has: page.getByRole("cell", { name: lang, exact: true }) })
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    const form = page.locator("form");
    const draft =
      lang === "ar" ? "مسودة خصوصية معدلة" : "Updated privacy draft";
    await form.locator('[name="content"]').fill(draft);
    await form.locator('[name="published"]').selectOption("false");
    fixture.failNext();
    const save = form.getByRole("button", {
      name: lang === "ar" ? "حفظ" : "Save",
      exact: true,
    });
    await save.click();
    await expect(page.getByRole("alert")).toContainText(
      "Synthetic policy save failure",
    );
    await expect(form.locator('[name="content"]')).toHaveValue(draft);
    await expect(form.locator('[name="published"]')).toHaveValue("false");
    expect(fixture.policies).toEqual(defaults);
    await save.click();
    await expect(page.locator("form")).toHaveCount(0);
    expect(fixture.policies.at(-1)).toMatchObject({
      kind: "privacy",
      language: lang,
      content: draft,
      published: false,
      version: 2,
    });
    await fixture.openPublicPage();
    await page
      .locator("footer.attribution")
      .getByRole("button", {
        name: lang === "ar" ? "الخصوصية" : "Privacy",
        exact: true,
      })
      .click();
    await expect(
      page
        .getByRole("dialog", { name: original.title, exact: true })
        .locator(".policy-text"),
    ).toHaveText(original.content);
  });
}
