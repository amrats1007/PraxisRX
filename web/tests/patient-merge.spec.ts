import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
test.use({ serviceWorkers: "block" });
async function fixture(
  page: Page,
  permissions = ["patients.read", "patients.merge"],
  loseCurrentRead = false,
  options: {
    conflicts?: string[];
    loseMergeResponse?: boolean;
    rejectFirstMerge?: boolean;
    lang?: "ar" | "en";
    realistic?: boolean;
    theme?: "light" | "dark";
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    ({ lang, theme }) => {
      localStorage.setItem("praxisrx-language", lang);
      localStorage.setItem("praxisrx-theme", theme);
      (window as any).mergeConnectionLoss = 0;
      window.addEventListener("praxisrx-connection", (e: any) => {
        if (e.detail === false) (window as any).mergeConnectionLoss++;
      });
    },
    { lang: options.lang || "en", theme: options.theme || "light" },
  );
  const source = {
      id: "source",
      patientNumber: "2406",
      name: options.realistic ? "نور أحمد حسن" : "Maya Hassan",
      dob: options.realistic ? "2020-05-14" : "2020-05-12",
      phone: options.realistic ? "01012345678" : "01000000000",
      address: options.realistic ? "القاهرة - مدينة نصر" : "Old Garden",
      gender: options.realistic ? "male" : "female",
      version: 1,
    },
    target = {
      ...source,
      id: "target",
      patientNumber: "1842",
      phone: options.realistic ? "01012345679" : source.phone,
      address: options.realistic ? "القاهرة - النزهة" : "Current Garden",
    };
  let revision = "review-1",
    merged = false,
    commits = 0,
    socket: WebSocketRoute | undefined;
  const receipts = new Set<string>();
  const posts: any[] = [],
    reads: string[] = [];
  await page.routeWebSocket("**/api/v1/staff/events", (r) => {
    socket = r;
  });
  await page.route("**/api/v1/**", async (r) => {
    const req = r.request(),
      u = new URL(req.url()),
      path = u.pathname.replace("/api/v1", "");
    reads.push(path);
    let data: any = [];
    if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    else if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        clinic: { nameEn: "Synthetic clinic", nameAr: "عيادة تجريبية" },
        policies: [],
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "staff",
          portal: "staff",
          workspaceRole: "assistant",
          name: "Merge staff",
          permissions,
        },
        csrf: "csrf",
        policiesAcknowledged: true,
      };
    else if (path === "/staff/patients") data = [source, target];
    else if (path === "/staff/patients/source/duplicates") data = [target];
    else if (path.includes("merge-preview"))
      data = {
        source,
        target,
        activeAppointments: [
          {
            id: "ap",
            patientId: "source",
            startAt: options.realistic
              ? "2026-10-20T08:00:00Z"
              : "2030-01-14T08:00:00Z",
            status: "scheduled",
          },
        ],
        openVisits: [],
        bindingDecisions: [
          {
            bindingId: "binding",
            contactName: options.realistic ? "أمينة حسن" : "Mother",
            relationship: options.realistic ? "الأم" : "parent",
          },
        ],
        conflicts: options.conflicts || [],
        reviewToken: revision,
      };
    else if (path === "/staff/patients/source/merge") {
      posts.push({ body: req.postDataJSON(), headers: req.headers() });
      const key = req.headers()["idempotency-key"];
      if (!key?.trim())
        return r.fulfill({
          status: 400,
          json: {
            error: {
              code: "idempotency_required",
              message: "Command identifier required",
            },
          },
        });
      if (options.rejectFirstMerge && posts.length === 1) revision = "review-2";
      if (!receipts.has(key) && req.headers()["x-merge-review"] !== revision)
        return r.fulfill({
          status: 409,
          json: {
            error: { code: "merge_review_changed", message: "Review changed" },
          },
        });
      if (!receipts.has(key)) {
        commits++;
        receipts.add(key);
        merged = true;
        if (options.loseMergeResponse) return r.abort("failed");
      }
      data = { id: "source", targetId: "target" };
    } else if (path === "/staff/patients/source") {
      if (merged && loseCurrentRead) {
        loseCurrentRead = false;
        return r.abort("failed");
      }
      data = {
        ...source,
        canonicalId: merged ? "target" : undefined,
        history: [],
        duplicates: [target],
      };
    }
    await r.fulfill({
      json: { data },
      headers: {
        "X-Has-More": "false",
        "X-Page-Limit": "25",
        "X-Page-Offset": "0",
      },
    });
  });
  await page.goto("/staff/patient-merge");
  return {
    source,
    target,
    posts,
    reads,
    get commits() {
      return commits;
    },
    expireReview() {
      revision = "review-2";
    },
    change() {
      revision = "review-2";
      socket?.send(
        JSON.stringify({ action: "patient.merge", resource: "another-child" }),
      );
    },
  };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} merge searches use the desk patient results and all four search terms`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 1440 : 390, height: 1000 });
    const f = await fixture(page, undefined, false, { lang });
    const searches: URLSearchParams[] = [];
    await page.route("**/api/v1/staff/patients?**", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      searches.push(params);
      const query = (params.get("search") || "").toLowerCase();
      const matches = [f.source, f.target].filter((patient) =>
        [
          patient.name,
          patient.patientNumber,
          patient.phone,
          patient.address,
        ].some((value) => value.toLowerCase().includes(query)),
      );
      await route.fulfill({ json: { data: matches } });
    });
    for (const [which, title, patient] of [
      ["source", ar ? "الملف المصدر" : "Source file", f.source],
      ["target", ar ? "الملف المرجعي" : "Reference file", f.target],
    ] as const) {
      const group = page.getByRole("group", { name: title, exact: true });
      const input = group.getByRole("combobox");
      await expect(input).toHaveAttribute(
        "placeholder",
        ar
          ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
          : "Patient name, patient number, phone or address",
      );
      for (const query of [
        patient.name,
        patient.patientNumber,
        patient.phone,
        patient.address,
      ]) {
        const before = searches.length;
        await input.fill(query);
        await expect
          .poll(() =>
            searches
              .slice(before)
              .some(
                (params) =>
                  params.get("search") === query &&
                  params.get("limit") === "10",
              ),
          )
          .toBe(true);
        await expect(
          group
            .getByRole("option")
            .filter({ hasText: patient.address })
            .locator('.patient-search-result [data-field="address"]'),
        ).toHaveText(patient.address);
      }
      await input.press("ArrowDown");
      await expect(group.getByRole("option", { selected: true })).toContainText(
        patient.address,
      );
      await page.screenshot({
        path: test.info().outputPath(`merge-search-${lang}-${which}.png`),
        fullPage: true,
      });
      await input.press("Enter");
      await expect(input).toHaveValue(patient.name);
      await expect(group.locator(".merge-selected-file bdi")).toHaveText(
        patient.patientNumber,
      );
      await expect(group.getByRole("listbox")).toHaveCount(0);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(f.posts).toHaveLength(0);
  });

test("reviewed merge aligns matching patient fields and exposes both values", async ({
  page,
}) => {
  const f = await fixture(page);
  await selectPair(page);
  const comparison = page.getByRole("table", {
    name: "Reviewed comparison",
    exact: true,
  });
  await expect(comparison.getByRole("columnheader")).toHaveText([
    "Detail",
    "Source file",
    "Reference file",
  ]);
  const address = comparison.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: "Address", exact: true }),
  });
  await expect(address.getByRole("cell")).toHaveText([
    f.source.address,
    f.target.address,
  ]);
  await expect(
    comparison.getByRole("rowheader", { name: "Age", exact: true }),
  ).toBeVisible();
  expect(f.posts).toHaveLength(0);
});

test("clearing a chosen merge file clears the reviewed pair without a mutation", async ({
  page,
}) => {
  const f = await fixture(page);
  await selectPair(page);
  await page
    .getByRole("button", { name: "Clear source file", exact: true })
    .click();
  await expect(
    page
      .getByRole("group", { name: "Source file", exact: true })
      .getByRole("combobox"),
  ).toHaveValue("");
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(
    page
      .getByRole("group", { name: "Reference file", exact: true })
      .getByRole("combobox"),
  ).toHaveValue(f.target.name);
  expect(f.posts).toHaveLength(0);
});
async function selectPair(page: Page) {
  const source = page.getByRole("group", { name: "Source file" }),
    target = page.getByRole("group", { name: "Reference file" });
  await source.getByRole("combobox").fill("Maya");
  await source.getByRole("option").filter({ hasText: "Old Garden" }).click();
  await target.getByRole("combobox").fill("Maya");
  await target
    .getByRole("option")
    .filter({ hasText: "Current Garden" })
    .click();
  await page
    .getByRole("button", { name: "Review selected files", exact: true })
    .click();
}

test("an explicitly cleared source stays empty after leaving a patient context and returning", async ({
  page,
}) => {
  const f = await fixture(page, [
    "patients.read",
    "patients.merge",
    "settings.manage",
  ]);
  await page.goto("/staff/patient-file");
  await page
    .getByRole("combobox", {
      name: "Find the patient first",
      exact: true,
    })
    .fill("Maya");
  await page.getByRole("option").filter({ hasText: "Old Garden" }).click();
  await page.locator("header .clinic-header-brand").click();
  await page
    .getByRole("button", { name: "Merge patient files", exact: true })
    .click();
  const source = page.getByRole("group", { name: "Source file", exact: true });
  await expect(source.getByRole("combobox")).toHaveValue(f.source.name);
  const target = page.getByRole("group", {
    name: "Reference file",
    exact: true,
  });
  await target.getByRole("combobox").fill("Maya");
  await target
    .getByRole("option")
    .filter({ hasText: "Current Garden" })
    .click();
  await page
    .getByRole("button", { name: "Review selected files", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Clear source file", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Open administration workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Return to my workspace", exact: true })
    .click();
  await expect(source.getByRole("combobox")).toHaveValue("");
  await expect(page.getByRole("table")).toHaveCount(0);
  expect(f.posts).toHaveLength(0);
});

async function completeDecisions(page: Page) {
  await page
    .getByLabel("Merge reason", { exact: true })
    .fill("Verified same child");
  await page.getByLabel("Decision for Mother").selectOption("retain-source");
  await page
    .getByLabel("Decision reason for Mother")
    .fill("Keep original proof");
}
test("merge compares files and requires every reasoned original-family decision without identity lookup", async ({
  page,
}) => {
  const f = await fixture(page);
  await selectPair(page);
  await expect(
    page.getByRole("heading", { name: "Reviewed comparison" }),
  ).toBeVisible();
  await expect(page.getByText("Mother", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirm reviewed merge", exact: true }),
  ).toBeDisabled();
  await page
    .getByLabel("Merge reason", { exact: true })
    .fill("Registry verified the same child");
  await page.getByLabel("Decision for Mother").selectOption("retain-source");
  await page
    .getByLabel("Decision reason for Mother")
    .fill("Keep original child proof only");
  await page
    .getByRole("button", { name: "Confirm reviewed merge", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Merge confirmed" }),
  ).toBeVisible();
  expect(f.posts).toHaveLength(1);
  expect(f.posts[0].body).toEqual({
    targetId: "target",
    version: 1,
    reason: "Registry verified the same child",
    bindingResolutions: [
      {
        bindingId: "binding",
        action: "retain-source",
        reason: "Keep original child proof only",
      },
    ],
  });
  expect(f.posts[0].headers["x-merge-review"]).toBe("review-1");
  expect(
    f.reads.some((x) => x === "/staff/guardians" || x === "/staff/bindings"),
  ).toBe(false);
});
test("merge live changed comparison requires reload and preserves deliberate reasons", async ({
  page,
}) => {
  const f = await fixture(page, [
    "patients.read",
    "patients.merge",
    "settings.manage",
  ]);
  await selectPair(page);
  await page
    .getByLabel("Merge reason", { exact: true })
    .fill("Verified duplicate");
  await page.getByLabel("Decision for Mother").selectOption("retain-source");
  await page
    .getByLabel("Decision reason for Mother")
    .fill("Retain original evidence");
  f.change();
  await expect(
    page.getByText("Files or obligations changed; review again", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirm reviewed merge", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Review selected files", exact: true })
    .click();
  await expect(page.getByLabel("Merge reason", { exact: true })).toHaveValue(
    "Verified duplicate",
  );
  await page
    .getByRole("button", { name: "Open administration workspace" })
    .click();
  await page.getByRole("button", { name: "Return to my workspace" }).click();
  await expect(page).toHaveURL(/\/staff\/patient-merge$/);
  await expect(page.getByLabel("Merge reason", { exact: true })).toHaveValue(
    "Verified duplicate",
  );
  expect(f.posts).toHaveLength(0);
});
test("merge-only account cannot open protected patient comparison", async ({
  page,
}) => {
  const f = await fixture(page, ["patients.merge"]);
  await expect(
    page.getByRole("heading", { name: "Patient merge", exact: true }),
  ).toHaveCount(0);
  expect(f.reads.some((x) => x.startsWith("/staff/patients"))).toBe(false);
});

test("confirmed merge with lost outcome read verifies the same receipt without another merge", async ({
  page,
}) => {
  const f = await fixture(page, ["patients.read", "patients.merge"], true);
  await selectPair(page);
  await page
    .getByLabel("Merge reason", { exact: true })
    .fill("Verified same child");
  await page.getByLabel("Decision for Mother").selectOption("retain-source");
  await page.getByLabel("Decision reason for Mother").fill("Source proof");
  await page
    .getByRole("button", { name: "Confirm reviewed merge", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).mergeConnectionLoss))
    .toBeGreaterThan(0);
  await expect(
    page.getByRole("button", {
      name: "Retry same attempt and review outcome",
      exact: true,
    }),
  ).toBeEnabled({ timeout: 20000 });
  await expect(
    page.getByRole("status").filter({ hasText: "Merge confirmed" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Retry same attempt and review outcome",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Merge confirmed" }),
  ).toBeVisible();
  expect(f.posts).toHaveLength(1);
});

test("a file cannot be selected as its own merge reference", async ({
  page,
}) => {
  const f = await fixture(page);
  for (const name of ["Source file", "Reference file"]) {
    const group = page.getByRole("group", { name, exact: true });
    await group.getByRole("combobox").fill("Maya");
    await group.getByRole("option").filter({ hasText: "Old Garden" }).click();
  }
  await expect(
    page.getByRole("button", { name: "Review selected files", exact: true }),
  ).toBeDisabled();
  expect(f.posts).toHaveLength(0);
});

test("open-visit conflicts prevent confirmation even with complete decisions", async ({
  page,
}) => {
  const f = await fixture(page, undefined, false, {
    conflicts: ["two_open_visits"],
  });
  await selectPair(page);
  await completeDecisions(page);
  await expect(page.getByRole("alert")).toContainText(
    "A conflict prevents merge",
  );
  await expect(
    page.getByRole("button", { name: "Confirm reviewed merge", exact: true }),
  ).toBeDisabled();
  expect(f.posts).toHaveLength(0);
});

test("confirmation refresh detects changes even if their live event was missed", async ({
  page,
}) => {
  const f = await fixture(page);
  await selectPair(page);
  await completeDecisions(page);
  f.expireReview();
  await page
    .getByRole("button", { name: "Confirm reviewed merge", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Confirm reviewed merge", exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("alert").first()).toContainText("review again");
  expect(f.posts).toHaveLength(0);
});

test("server conflict between final review and commit requires deliberate review again", async ({
  page,
}) => {
  const f = await fixture(page, undefined, false, { rejectFirstMerge: true });
  await selectPair(page);
  await completeDecisions(page);
  const confirm = page.getByRole("button", {
    name: "Confirm reviewed merge",
    exact: true,
  });
  await confirm.click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Review changed" }),
  ).toBeVisible();
  await expect(confirm).toBeDisabled();
  await page
    .getByRole("button", { name: "Review selected files", exact: true })
    .click();
  await expect(page.getByLabel("Merge reason", { exact: true })).toHaveValue(
    "Verified same child",
  );
  await expect(page.getByLabel("Decision reason for Mother")).toHaveValue(
    "Keep original proof",
  );
  await confirm.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Merge confirmed" }),
  ).toBeVisible();
  expect(f.posts).toHaveLength(2);
  expect(f.commits).toBe(1);
  expect(f.posts[1].headers["x-merge-review"]).toBe("review-2");
  expect(f.posts[1].headers["idempotency-key"]).not.toBe(
    f.posts[0].headers["idempotency-key"],
  );
});

test("lost merge response locks the pair and retries identical request only once", async ({
  page,
}) => {
  const f = await fixture(page, undefined, false, { loseMergeResponse: true });
  await selectPair(page);
  await completeDecisions(page);
  await page
    .getByRole("button", { name: "Confirm reviewed merge", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).mergeConnectionLoss))
    .toBeGreaterThan(0);
  await expect(
    page
      .getByRole("group", { name: "Source file", exact: true })
      .getByRole("combobox"),
  ).toBeDisabled();
  await expect(
    page
      .getByRole("group", { name: "Reference file", exact: true })
      .getByRole("combobox"),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Clear source file", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Clear reference file", exact: true }),
  ).toBeDisabled();
  const retry = page.getByRole("button", {
    name: "Retry same attempt and review outcome",
    exact: true,
  });
  await expect(retry).toBeEnabled({ timeout: 20000 });
  await retry.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Merge confirmed" }),
  ).toBeVisible();
  expect(f.posts).toHaveLength(2);
  expect(f.commits).toBe(1);
  expect(f.posts[0].headers["idempotency-key"]).toMatch(/^[0-9a-f-]{36}$/i);
  expect(f.posts[1].body).toEqual(f.posts[0].body);
  expect(f.posts[1].headers["x-merge-review"]).toBe(
    f.posts[0].headers["x-merge-review"],
  );
  expect(f.posts[1].headers["idempotency-key"]).toBe(
    f.posts[0].headers["idempotency-key"],
  );
});

test("Arabic merge reviews and confirms the selected original family decision", async ({
  page,
}, testInfo) => {
  const f = await fixture(page, undefined, false, { lang: "ar" });
  for (const [name, address] of [
    ["الملف المصدر", "Old Garden"],
    ["الملف المرجعي", "Current Garden"],
  ]) {
    const group = page.getByRole("group", { name, exact: true });
    await group.getByRole("combobox").fill("Maya");
    await group.getByRole("option").filter({ hasText: address }).click();
  }
  await page
    .getByRole("button", { name: "مراجعة الملفين المختارين", exact: true })
    .click();
  await page
    .getByLabel("سبب الدمج", { exact: true })
    .fill("تم التحقق من تطابق هوية المريض");
  await page
    .getByRole("combobox", { name: "القرار لجهة الاتصال Mother", exact: true })
    .selectOption("retain-source");
  await page
    .getByLabel("سبب القرار لجهة الاتصال Mother", { exact: true })
    .fill("الاحتفاظ بإثبات القرابة في الملف الأصلي");
  await page
    .getByRole("button", { name: "تأكيد الدمج بعد المراجعة", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "تم تأكيد الدمج" }),
  ).toBeVisible();
  expect(f.commits).toBe(1);
  expect(f.posts[0].body.reason).toBe("تم التحقق من تطابق هوية المريض");
  await page.screenshot({
    path: `../.local/patient-merge-verification-20261019/merge-ar-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

for (const { width, lang, theme } of [
  { width: 1487, lang: "ar", theme: "light" },
  { width: 768, lang: "ar", theme: "light" },
  { width: 390, lang: "ar", theme: "light" },
  { width: 320, lang: "ar", theme: "light" },
  { width: 1487, lang: "en", theme: "dark" },
  { width: 390, lang: "ar", theme: "dark" },
] as const)
  test(`selected merge comparison fits ${width}px ${lang} ${theme}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1058 });
    await page.clock.setFixedTime(new Date("2026-10-20T08:00:00Z"));
    const f = await fixture(page, undefined, false, {
      lang,
      theme,
      realistic: true,
    });
    for (const [title, patient] of [
      [lang === "ar" ? "الملف المصدر" : "Source file", f.source],
      [lang === "ar" ? "الملف المرجعي" : "Reference file", f.target],
    ] as const) {
      const group = page.getByRole("group", { name: title, exact: true });
      await group.getByRole("combobox").fill(patient.name);
      await group
        .getByRole("option")
        .filter({ hasText: patient.address })
        .click();
    }
    await page
      .getByRole("button", {
        name:
          lang === "ar" ? "مراجعة الملفين المختارين" : "Review selected files",
        exact: true,
      })
      .click();
    await page
      .getByLabel(lang === "ar" ? "سبب الدمج" : "Merge reason", { exact: true })
      .fill("تم التحقق من تطابق هوية المريض.");
    await page
      .getByRole("combobox", {
        name:
          lang === "ar"
            ? "القرار لجهة الاتصال أمينة حسن"
            : "Decision for أمينة حسن",
        exact: true,
      })
      .selectOption("retain-source");
    await page
      .getByLabel(
        lang === "ar"
          ? "سبب القرار لجهة الاتصال أمينة حسن"
          : "Decision reason for أمينة حسن",
        { exact: true },
      )
      .fill("الاحتفاظ بإثبات القرابة في الملف الأصلي.");
    await expect(page.getByRole("table")).toBeVisible();
    await expect(
      page.getByRole("button", {
        name:
          lang === "ar" ? "تأكيد الدمج بعد المراجعة" : "Confirm reviewed merge",
        exact: true,
      }),
    ).toBeEnabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`merge-${width}-${lang}-${theme}.png`),
      fullPage: true,
      animations: "disabled",
    });
    expect(f.posts).toHaveLength(0);
  });
