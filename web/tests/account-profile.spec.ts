import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

async function account(
  page: Page,
  {
    lang = "en",
    portal = "staff",
    forced = false,
    closed = false,
    fail = false,
    holdPassword = false,
    legacyName = false,
  }: {
    lang?: string;
    portal?: "staff" | "guardian";
    forced?: boolean;
    closed?: boolean;
    fail?: boolean;
    holdPassword?: boolean;
    legacyName?: boolean;
  } = {},
) {
  await page.addInitScript((lang) => {
    localStorage.setItem("praxisrx-language", lang);
    localStorage.setItem("praxisrx-theme", "light");
  }, lang);
  const sockets: WebSocketRoute[] = [];
  await page.routeWebSocket("**/api/v1/*/events", (route) =>
    sockets.push(route),
  );
  const profile = {
    id: "own-account",
    username: "ahmed.mahmoud",
    nameAr: "أحمد محمود",
    nameEn: "Ahmed Mahmoud",
    email: "ahmed@example.com",
    phone: "01000000001",
    address: "Preserve guardian address",
    avatar: "",
  };
  const writes: { path: string; body: any; csrf?: string }[] = [];
  const preferences: { language?: string; theme?: string } = {};
  const permissions = portal === "staff" ? ["queue.read"] : [];
  let profileFailure = fail;
  let avatarFailure = false;
  let csrf = "session-csrf";
  let sessionValid = true;
  let passwordPending = false;
  let releasePassword: (() => void) | undefined;
  const actor = () => ({
    id: profile.id,
    name: profile.nameAr,
    portal,
    workspaceRole: portal === "staff" ? "assistant" : undefined,
    permissions,
    mustChangePassword: forced,
    language: preferences.language,
    theme: preferences.theme,
  });
  const profilePath =
    portal === "staff" ? "/staff/auth/profile" : "/guardian/profile";
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.replace("/api/v1", "");
    if (req.method() !== "GET")
      writes.push({
        path,
        body: req.postDataJSON(),
        csrf: req.headers()["x-csrf-token"],
      });
    let data: any = [];
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        guardianPortalEnabled: true,
        clinic: {
          nameAr: "عيادة الخطوات الصغيرة",
          nameEn: "Little Steps Clinic",
        },
        policies: [],
        visitTypes: [],
      };
    else if (path.endsWith("/auth/me")) {
      if (!sessionValid || passwordPending)
        return route.fulfill({
          status: 401,
          json: { error: { code: "unauthorized", message: "Session expired" } },
        });
      data = {
        actor: actor(),
        csrf,
        policiesAcknowledged: true,
      };
    } else if (path === profilePath + "/avatar") {
      if (avatarFailure)
        return route.fulfill({
          status: 503,
          json: {
            error: { code: "unavailable", message: "Photo save unavailable" },
          },
        });
      profile.avatar = req.postDataJSON().avatar;
      data = { avatar: profile.avatar };
    } else if (path === profilePath + "/preferences") {
      Object.assign(preferences, req.postDataJSON());
      data = preferences;
    } else if (path === profilePath) {
      if (req.method() === "GET" && profileFailure)
        return route.fulfill({
          status: 503,
          json: {
            error: { code: "unavailable", message: "Profile unavailable" },
          },
        });
      if (req.method() === "PUT") Object.assign(profile, req.postDataJSON());
      data = legacyName
        ? { ...profile, name: profile.nameAr, nameAr: undefined }
        : profile;
    } else if (path.endsWith("/auth/change-password")) {
      if (
        !forced &&
        req.postDataJSON().currentPassword === "Incorrect password"
      )
        return route.fulfill({
          status: 401,
          json: {
            error: {
              code: "invalid_credentials",
              message: "Incorrect current password",
            },
          },
        });
      if (holdPassword) {
        passwordPending = true;
        await new Promise<void>((resolve) => {
          releasePassword = resolve;
        });
        passwordPending = false;
      }
      forced = false;
      csrf = "rotated-csrf";
      data = {
        actor: actor(),
        csrf: "rotated-csrf",
        policiesAcknowledged: true,
      };
    } else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions).map((row) =>
        row.id === (portal === "staff" ? "team" : "guardians")
          ? { ...row, closed }
          : row,
      );
    else if (path.endsWith("/reception/day"))
      data = {
        day: "2026-10-20",
        serverNow: "2026-10-20T09:00:00Z",
        nextDayAt: "2026-10-20T21:00:00Z",
        rows: [],
        counts: {
          expected: 0,
          waiting: 0,
          inRoom: 0,
          postConsultation: 0,
          previous: 0,
        },
        rooms: [],
      };
    else if (path.endsWith("/home")) data = {};
    await route.fulfill({ json: { data } });
  });
  await page.goto(portal === "staff" ? "/staff/dashboard" : "/guardian/home");
  if (!forced) {
    const accountButton = page.locator(".account-button:visible");
    const moreName = lang === "ar" ? "المزيد" : "More";
    const moreButton = page
      .locator(".touch-nav")
      .getByRole("button", { name: moreName, exact: true });
    await expect(accountButton.or(moreButton)).toBeVisible({ timeout: 15000 });
    if (await moreButton.isVisible()) {
      await moreButton.click();
      await page
        .getByRole("dialog", { name: moreName })
        .locator(".touch-sheet-account")
        .click();
    } else {
      await accountButton.click();
    }
  }
  return {
    profile,
    writes,
    profilePath,
    sockets,
    passwordPending: () => passwordPending,
    releasePassword: () => releasePassword?.(),
    expireSession: () => {
      sessionValid = false;
    },
    setAvatarFailure: (value: boolean) => {
      avatarFailure = value;
    },
    setFailure: (value: boolean) => {
      profileFailure = value;
    },
  };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} global toast closes from its X button and a later save still notifies`, async ({
    page,
  }) => {
    await account(page, { lang });
    const form = page.locator(".account-personal-form");
    const closeName = lang === "ar" ? "إغلاق الرسالة" : "Dismiss Notification";
    for (const phone of ["01000000008", "01000000009"]) {
      await form
        .getByRole("button", {
          name: lang === "ar" ? "تعديل" : "Edit",
          exact: true,
        })
        .click();
      await form.locator('[data-phone-name="phone"]').fill(phone);
      await form.locator('[type="submit"]').click();
      const toast = page.locator(".toast");
      await expect(toast).toBeVisible();
      const close = toast.getByRole("button", { name: closeName, exact: true });
      await expect(close).toHaveCount(1);
      await close.click();
      await expect(toast).toHaveCount(0);
      await expect(form.locator('[data-phone-name="phone"]')).toHaveValue(phone);
    }
  });

for (const lang of ["ar", "en"] as const)
  for (const portal of ["staff", "guardian"] as const)
    test(`${lang} ${portal} profile photo saves, survives reload, cancels and deletes`, async ({
      page,
    }) => {
      test.setTimeout(150000);
      const f = await account(page, { lang, portal });
      const card = page.locator(".account-identity");
      const photo = {
        name: "avatar.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAEUlEQVR4nGNgaOj4jxePDAUAi0aBwVpyj8IAAAAASUVORK5CYII=",
          "base64",
        ),
      };
      let localImage = photo.buffer;
      // WebKit routes local image reads through the page's image interceptor.
      await page.route("**/*", (route) =>
        route.request().resourceType() === "image" &&
        route.request().url().startsWith("blob:")
          ? route.fulfill({ contentType: photo.mimeType, body: localImage })
          : route.fallback(),
      );
      const input = card.locator('input[type="file"]');
      // The display-preference buttons reuse the same Save/Cancel wording, so
      // the photo controls are addressed inside their own action row.
      const photoActions = card.locator(".account-photo-actions");
      const save = photoActions.getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      });
      const cancel = photoActions.getByRole("button", {
        name: lang === "ar" ? "إلغاء" : "Cancel",
        exact: true,
      });
      const remove = card.getByRole("button", {
        name: lang === "ar" ? "حذف الصورة" : "Remove Photo",
        exact: true,
      });
      await expect(save).toHaveCount(0);
      await expect(cancel).toHaveCount(0);
      await expect(card.locator(".account-identity-eyebrow")).toHaveCount(0);
      await expect(card.locator("dt")).toHaveCount(1);
      await expect(card.locator(".account-photo-help")).toHaveCount(0);
      await input.setInputFiles(photo);
      await expect(save).toBeEnabled({ timeout: 15000 });
      const cameraBox = (await card
        .locator(".account-avatar-edit")
        .boundingBox())!;
      const deleteBox = (await remove.boundingBox())!;
      expect(Math.abs(cameraBox.y - deleteBox.y)).toBeLessThan(2);
      expect(
        cameraBox.x + cameraBox.width <= deleteBox.x ||
          deleteBox.x + deleteBox.width <= cameraBox.x,
      ).toBe(true);
      await expect(card.locator("img")).toBeVisible();
      await cancel.click();
      await expect(card.locator("img")).toHaveCount(0);
      await input.setInputFiles(photo);
      await expect(save).toBeEnabled({ timeout: 15000 });
      f.setAvatarFailure(true);
      await save.click();
      await expect(card.getByRole("alert")).toHaveText(
        "Photo save unavailable",
      );
      await expect(card.locator("img")).toBeVisible();
      expect(f.profile.avatar).toBe("");
      f.setAvatarFailure(false);
      await save.click();
      await expect(save).toHaveCount(0);
      expect(f.profile.avatar).toMatch(/^data:image\/jpeg;base64,/);
      const saved = f.profile.avatar;
      expect(
        f.writes.filter((w) => w.path.endsWith("/avatar")).at(-1)?.body,
      ).toEqual({ avatar: saved });
      await page.reload();
      await page.locator(".account-button").click();
      await expect(card.locator("img")).toHaveAttribute("src", saved);
      await input.setInputFiles(photo);
      await expect(save).toHaveCount(0);
      localImage = Buffer.from(
        await page.evaluate(() => {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 8;
          const context = canvas.getContext("2d")!;
          context.fillStyle = "#ff0000";
          context.fillRect(0, 0, 8, 8);
          return canvas.toDataURL("image/png").split(",")[1];
        }),
        "base64",
      );
      await input.setInputFiles({ ...photo, buffer: localImage });
      await expect(save).toBeEnabled({ timeout: 15000 });
      await cancel.click();
      await expect(card.locator("img")).toHaveAttribute("src", saved);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(card).toBeInViewport();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.locator(".account-profile").screenshot({
        path: test
          .info()
          .outputPath(`profile-photo-${lang}-${portal}-mobile.png`),
        animations: "disabled",
      });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await card.screenshot({
        path: test.info().outputPath(`profile-photo-${lang}-${portal}.png`),
        animations: "disabled",
      });
      localImage = Buffer.from("invalid image");
      await input.setInputFiles({
        name: "invalid.png",
        mimeType: "image/png",
        buffer: Buffer.from("invalid image"),
      });
      await expect(card.getByRole("alert")).toBeVisible();
      await expect(card.locator("img")).toHaveAttribute("src", saved);
      await remove.click();
      await expect.poll(() => f.profile.avatar).toBe("");
      await expect(save).toHaveCount(0);
      await page.reload();
      await page.locator(".account-button").click();
      await expect(card.locator("img")).toHaveCount(0);
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} own profile saves allowed fields and keeps drafts across tabs`, async ({
    page,
  }) => {
    const f = await account(page, { lang, legacyName: true });
    const root = page.locator(".account-profile");
    await expect(root.locator('[name="username"]')).toHaveValue(
      f.profile.username,
    );
    const personal = root.locator(".account-personal-form");
    await expect(personal.locator('[name="nameAr"]')).toHaveValue(
      f.profile.nameAr,
    );
    await expect(personal.locator('[name="nameEn"]')).toHaveValue(
      f.profile.nameEn,
    );
    await expect(personal.locator('[name="username"]')).toHaveAttribute(
      "readonly",
      "",
    );
    await expect(personal.locator('[name="nameAr"]')).toBeDisabled();
    await personal
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await personal.locator('[data-phone-name="phone"]').focus();
    await page.keyboard.press("Tab");
    const username = personal.locator('[name="username"]');
    await expect(username).toBeFocused();
    await username.locator("..").screenshot({
      path: test.info().outputPath(`username-focus-${lang}.png`),
      animations: "disabled",
    });
    await personal.locator('[name="nameAr"]').fill("Updated account name");
    await personal.locator('[name="nameEn"]').fill("Updated Account Name");
    await personal.locator('[name="email"]').fill("updated@example.com");
    await personal.locator('[data-phone-name="phone"]').fill("01000000009");
    await root
      .getByRole("tab", {
        name: lang === "ar" ? "الأمان وكلمة المرور" : "Security and Password",
        exact: true,
      })
      .click();
    await root
      .getByRole("tab", {
        name: lang === "ar" ? "البيانات الشخصية" : "Personal Details",
        exact: true,
      })
      .click();
    await expect(personal.locator('[name="nameAr"]')).toHaveValue(
      "Updated account name",
    );
    await expect(personal.locator('[name="nameEn"]')).toHaveValue(
      "Updated Account Name",
    );
    await expect(personal.locator('[name="email"]')).toHaveValue(
      "updated@example.com",
    );
    await personal.locator('[type="submit"]').click();
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0]).toMatchObject({
      path: f.profilePath,
      body: {
        nameAr: "Updated account name",
        nameEn: "Updated Account Name",
        email: "updated@example.com",
        phone: "+20 1000000009",
      },
      csrf: "session-csrf",
    });
    expect(Object.keys(f.writes[0].body).sort()).toEqual([
      "email",
      "nameAr",
      "nameEn",
      "phone",
    ]);
    await personal
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await personal.locator('[name="nameAr"]').fill("Discard this draft");
    await personal
      .getByRole("button", {
        name: lang === "ar" ? "إلغاء" : "Cancel",
        exact: true,
      })
      .click();
    await expect(personal.locator('[name="nameAr"]')).toHaveValue(
      "Updated account name",
    );
    await expect(
      root.getByRole("button", {
        name: lang === "ar" ? "العودة إلى مساحة العمل" : "Back to workspace",
        exact: true,
      }),
    ).toHaveCount(0);
    await page.locator(".system-header-workspace-home").click();
    await expect(root).toHaveCount(0);
    await expect(page).toHaveURL(/\/staff\/dashboard$/);
  });

test("guardian account profile preserves its existing address", async ({
  page,
}) => {
  const f = await account(page, { portal: "guardian" });
  const form = page.locator(".account-personal-form");
  await form.getByRole("button", { name: "Edit", exact: true }).click();
  await form.locator('[name="nameAr"]').fill("Updated guardian");
  await form.locator('[name="nameEn"]').fill("Updated Guardian");
  await form.locator('[name="email"]').fill("guardian@example.com");
  await form.locator('[type="submit"]').click();
  expect(f.writes[0].body).toEqual({
    nameAr: "Updated guardian",
    nameEn: "Updated Guardian",
    email: "guardian@example.com",
    phone: "01000000001",
  });
  expect(f.profile.address).toBe("Preserve guardian address");
});

for (const portal of ["staff", "guardian"] as const)
  test(`${portal} display preferences save and apply on the next sign-in`, async ({
    page,
  }) => {
    const f = await account(page, { portal, lang: "ar" });
    const card = page.locator(".account-identity");
    const language = card.locator("#account-preference-language");
    const theme = card.locator("#account-preference-theme");
    const save = card.getByRole("button", {
      name: "حفظ",
      exact: true,
    });
    await expect(language).toHaveValue("ar");
    await expect(theme).toHaveValue("light");
    await expect(save).toBeDisabled();
    await language.selectOption("en");
    await theme.selectOption("dark");
    await expect(save).toBeEnabled();
    // Cancel restores the saved choices and writes nothing to the account.
    await card.getByRole("button", { name: "إلغاء", exact: true }).click();
    await expect(language).toHaveValue("ar");
    await expect(theme).toHaveValue("light");
    expect(f.writes).toHaveLength(0);
    await language.selectOption("en");
    await theme.selectOption("dark");
    if (test.info().project.name === "chromium")
      await card.screenshot({
        path: test.info().outputPath(`profile-preferences-ar-${portal}.png`),
        animations: "disabled",
      });
    await save.click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0]).toMatchObject({
      path: f.profilePath + "/preferences",
      body: { language: "en", theme: "dark" },
      csrf: "session-csrf",
    });
    if (test.info().project.name === "chromium")
      await page.locator(".account-identity").screenshot({
        path: test.info().outputPath(`profile-preferences-${portal}.png`),
        animations: "disabled",
      });
    // The browser keeps its own Arabic and light defaults, so the next
    // sign-in can only get English and dark from the saved account settings.
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark", {
      timeout: 15000,
    });
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator(".account-button")).toBeVisible();
  });

for (const portal of ["staff", "guardian"] as const)
  test(`${portal} header display toggles save to the account`, async ({
    page,
  }) => {
    const f = await account(page, { portal, lang: "ar" });
    const card = page.locator(".account-identity");
    const header = page.locator(".preference-controls");
    await header.locator(".preference-icon[aria-pressed]").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await header.getByRole("button", { name: "اللغة", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    // The profile shows the header choices as saved account values.
    await expect(card.locator("#account-preference-theme")).toHaveValue("dark");
    await expect(card.locator("#account-preference-language")).toHaveValue(
      "en",
    );
    await expect(
      card.getByRole("button", { name: "Save", exact: true }),
    ).toBeDisabled();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(f.writes).toMatchObject([
      {
        path: f.profilePath + "/preferences",
        body: { theme: "dark" },
        csrf: "session-csrf",
      },
      {
        path: f.profilePath + "/preferences",
        body: { language: "en" },
        csrf: "session-csrf",
      },
    ]);
    // The browser resets to Arabic and light on reload, so English and dark
    // can only come back from the account.
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark", {
      timeout: 15000,
    });
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

for (const portal of ["staff", "guardian"] as const)
  test(`${portal} security validates confirmation, retains failed fields and rotates session`, async ({
    page,
  }) => {
    const f = await account(page, { portal });
    await page
      .getByRole("tab", { name: "Security and Password", exact: true })
      .click();
    const form = page.locator(".account-password-form");
    await form.locator('[name="currentPassword"]').fill("Incorrect password");
    await form.locator('[name="newPassword"]').fill("New Password 123!");
    await form
      .locator('[name="confirmPassword"]')
      .fill("Different password 456!");
    await form.locator('[type="submit"]').click();
    await expect(form.getByRole("alert")).toContainText(
      "Passwords do not match",
    );
    expect(f.writes).toHaveLength(0);
    await form.locator('[name="confirmPassword"]').fill("New Password 123!");
    await form.locator('[type="submit"]').click();
    await expect(form.getByRole("alert")).toContainText(
      "Incorrect current password",
    );
    await expect(form.locator('[name="newPassword"]')).toHaveValue(
      "New Password 123!",
    );
    await form
      .locator('[name="currentPassword"]')
      .fill("Correct password 123!");
    await form.locator('[type="submit"]').click();
    await expect(form.locator('[name="newPassword"]')).toHaveValue("");
    await expect(page.locator(".account-profile")).toBeVisible();
    await f.sockets[0].close({ code: 1008, reason: "Old session expired" });
    await expect.poll(() => f.sockets.length).toBeGreaterThan(1);
    await expect(page.locator(".account-profile")).toBeVisible();
    expect(f.writes.at(-1)?.body).toEqual({
      currentPassword: "Correct password 123!",
      password: "New Password 123!",
    });
    await page
      .getByRole("tab", { name: "Personal Details", exact: true })
      .click();
    await page
      .locator(".account-personal-form")
      .getByRole("button", { name: "Edit", exact: true })
      .click();
    await page
      .locator('.account-personal-form [data-phone-name="phone"]')
      .fill("01000000008");
    await page.locator('.account-personal-form [type="submit"]').click();
    await expect.poll(() => f.writes.at(-1)?.csrf).toBe("rotated-csrf");
  });

test("profile retry does not block password access", async ({ page }) => {
  const f = await account(page, { fail: true });
  await expect(page.locator(".account-profile")).toContainText(
    "Profile unavailable",
  );
  await page
    .getByRole("tab", { name: "Security and Password", exact: true })
    .click();
  await expect(
    page.locator('.account-password-form [name="newPassword"]'),
  ).toBeVisible();
  f.setFailure(false);
  await page
    .getByRole("tab", { name: "Personal Details", exact: true })
    .click();
  await page.locator('.account-profile [role="alert"] button').click();
  await expect(
    page.locator('.account-personal-form [name="nameAr"]'),
  ).toHaveValue(f.profile.nameAr);
});

test("background read failure and retry retain unsaved personal details", async ({
  page,
}) => {
  const f = await account(page);
  const form = page.locator(".account-personal-form");
  await form.getByRole("button", { name: "Edit", exact: true }).click();
  await form.locator('[name="nameAr"]').fill("Unsaved name");
  await form.locator('[data-phone-name="phone"]').fill("01000000007");
  f.setFailure(true);
  f.sockets[0].send(
    JSON.stringify({ action: "patient.merge", resource: "synthetic" }),
  );
  await expect(page.locator('.account-profile [role="alert"]')).toContainText(
    "Profile unavailable",
  );
  await expect(form.locator('[name="nameAr"]')).toHaveValue("Unsaved name");
  f.setFailure(false);
  await page.locator('.account-profile [role="alert"] button').click();
  await expect(page.locator('.account-profile [role="alert"]')).toHaveCount(0);
  await expect(form.locator('[name="nameAr"]')).toHaveValue("Unsaved name");
  await expect(form.locator('[data-phone-name="phone"]')).toHaveValue("01000000007");
});

test("an expired server session still signs out the profile", async ({
  page,
}) => {
  const f = await account(page);
  f.expireSession();
  await f.sockets[0].close({ code: 1008, reason: "Session expired" });
  await expect(page.locator(".account-profile")).toHaveCount(0);
  await expect(page.locator('input[name="username"]')).toBeVisible();
});

for (const portal of ["staff", "guardian"] as const)
  test(`${portal} waits for a pending password rotation before checking a closed socket`, async ({
    page,
  }) => {
    const f = await account(page, { portal, holdPassword: true });
    await page
      .getByRole("tab", { name: "Security and Password", exact: true })
      .click();
    const form = page.locator(".account-password-form");
    await form
      .locator('[name="currentPassword"]')
      .fill("Correct password 123!");
    await form.locator('[name="newPassword"]').fill("New Password 123!");
    await form.locator('[name="confirmPassword"]').fill("New Password 123!");
    await form.locator('[type="submit"]').click();
    await expect.poll(f.passwordPending).toBe(true);
    const prematureRead = page
      .waitForRequest((req) => req.url().endsWith(`/${portal}/auth/me`), {
        timeout: 1000,
      })
      .catch(() => null);
    await f.sockets[0].close({ code: 1008, reason: "Rotating session" });
    expect(await prematureRead).toBeNull();
    await expect(page.locator(".account-profile")).toBeVisible();
    f.releasePassword();
    await expect(form.locator('[name="newPassword"]')).toHaveValue("");
    await expect.poll(() => f.sockets.length).toBeGreaterThan(1);
    await expect(page.locator(".account-profile")).toBeVisible();
  });

test("temporary-password gate cannot expose personal details", async ({
  page,
}) => {
  const f = await account(page, { forced: true });
  await expect(page.locator(".account-profile")).toHaveCount(0);
  await expect(page.locator('[name="currentPassword"]')).toHaveCount(0);
  await page.locator('[name="newPassword"]').fill("Permanent password 123!");
  await page
    .locator('[name="confirmPassword"]')
    .fill("Permanent password 123!");
  await page.locator('form [type="submit"]').click();
  await expect(page.locator(".reception-home")).toBeVisible();
  expect(f.writes[0].body).toEqual({ password: "Permanent password 123!" });
});

for (const portal of ["staff", "guardian"] as const)
  for (const lang of ["ar", "en"] as const)
    for (const width of [390, 900, 1487])
      test(`${portal} ${lang} profile layout stays stable across tabs at ${width}px`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 768 });
        await account(page, { portal, lang });
        await expect(
          page.locator('.account-personal-form [data-phone-name="phone"]'),
        ).toHaveValue("1000000001");
        await page.evaluate(() => document.fonts.ready);
        const geometry = () =>
          page.evaluate(() =>
            Object.fromEntries(
              [
                ".account-identity",
                ".account-profile-content",
                ".workspace > .attribution",
              ].map((selector) => {
                const rect = document
                  .querySelector(selector)!
                  .getBoundingClientRect();
                return [
                  selector,
                  { top: rect.top + scrollY, height: rect.height },
                ];
              }),
            ),
          );
        const personal = await geometry();
        await page.locator("#account-tab-security").click();
        await expect(page.getByRole("tabpanel")).toHaveCount(1);
        await expect(
          page.getByRole("textbox", {
            name: lang === "ar" ? "الاسم بالعربية" : "Name in Arabic",
          }),
        ).toHaveCount(0);
        const security = await geometry();
        await page.locator("#account-tab-personal").click();
        const returned = await geometry();
        for (const [state, cards] of Object.entries({
          personal,
          security,
          returned,
        })) {
          expect
            .soft(cards[".account-identity"].height, `${state} card heights`)
            .toBeCloseTo(cards[".account-profile-content"].height, 1);
        }
        for (const selector of Object.keys(personal)) {
          expect
            .soft(security[selector].height, `${selector} height`)
            .toBeCloseTo(personal[selector].height, 0);
          expect
            .soft(security[selector].top, `${selector} position`)
            .toBeCloseTo(personal[selector].top, 0);
          expect
            .soft(
              returned[selector].height,
              `${selector} height after returning`,
            )
            .toBeCloseTo(personal[selector].height, 0);
        }
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
      });

for (const width of [320, 390, 1487])
  test(`Arabic profile fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1058 });
    await account(page, { lang: "ar" });
    await expect(
      page.locator('.account-personal-form [data-phone-name="phone"]'),
    ).toHaveValue("1000000001");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`profile-personal-${width}.png`),
      fullPage: true,
    });
    await page
      .getByRole("tab", { name: "الأمان وكلمة المرور", exact: true })
      .click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`profile-security-${width}.png`),
      fullPage: true,
    });
  });
