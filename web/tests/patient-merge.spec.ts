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
    openVisitSide?: "source" | "target";
    loseMergeResponse?: boolean;
    rejectFirstMerge?: boolean;
    lang?: "ar" | "en";
    realistic?: boolean;
    theme?: "light" | "dark";
    rejectMergedPreview?: boolean;
    noBindings?: boolean;
    pagedVisits?: boolean;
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
      nationalId: "32005140112357",
      contacts: [
        {
          name: "Synthetic parent",
          relationship: "Parent",
          phone: "01055555555",
        },
      ],
      version: 1,
    },
    target = {
      ...source,
      id: "target",
      patientNumber: "1842",
      phone: options.realistic ? "01012345679" : source.phone,
      address: options.realistic ? "القاهرة - النزهة" : "Current Garden",
      ...(options.realistic && { dobEstimated: true }),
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
    else if (
      path.includes("merge-preview") &&
      merged &&
      options.rejectMergedPreview
    )
      return r.fulfill({
        status: 404,
        json: { error: { code: "not_found", message: "Item is unavailable" } },
      });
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
        openVisits: options.openVisitSide
          ? [
              {
                id: "single-open",
                patientId: options.openVisitSide,
                status: "waiting",
              },
            ]
          : [],
        bindingDecisions: options.noBindings
          ? []
          : [
              {
                bindingId: "binding",
                contactName: options.realistic ? "أمينة حسن" : "Mother",
                relationship: options.realistic ? "الأم" : "parent",
              },
            ],
        conflicts: options.conflicts || [],
        reviewToken: revision,
      };
    else if (path === "/staff/patients/source/merge-visits") {
      const visits = options.pagedVisits
        ? Array.from({ length: 26 }, (_, i) => ({
            id: `visit-${i}`,
            kind: "visit",
            patientNumber: "2406",
            side: "source",
            status: "post_consultation",
            lifecycle: "closed",
            visitTypeNameAr: "كشف",
            visitTypeNameEn: "Examination",
            arrivedAt: "2026-10-20T08:00:00Z",
            queueOrder: i + 1,
          }))
        : [
            {
              id: "future",
              kind: "booking",
              patientNumber: "1842",
              side: "target",
              status: "scheduled",
              priority: "urgent",
              visitType: "consult",
              visitTypeNameAr: "متابعة",
              visitTypeNameEn: "Follow-up",
              bookingDay: "2026-10-25",
              bookingOrder: 3,
              startAt: "2026-10-25T09:00:00Z",
              endAt: "2026-10-25T09:20:00Z",
              arrivedAt: "2026-10-25T09:05:00Z",
              createdAt: "2026-10-19T08:00:00Z",
              notes: "Booking note",
              chiefComplaint: "Booking complaint",
              doctorNote: "Booking doctor note",
              paymentMode: "cash",
            },
            {
              id: "open",
              kind: "visit",
              patientNumber: "2406",
              side: "source",
              status: "waiting",
              lifecycle: "open",
              visitTypeNameAr: "كشف",
              visitTypeNameEn: "Examination",
              appointmentStartAt: "2026-10-24T08:00:00Z",
              arrivedAt: "2026-10-24T08:00:00Z",
              priority: "normal",
              queueOrder: 2,
            },
            {
              id: "closed",
              kind: "visit",
              patientNumber: "9034",
              side: "source",
              status: "post_consultation",
              lifecycle: "closed",
              visitTypeNameAr: "كشف",
              visitTypeNameEn: "Examination",
              arrivedAt: "2026-10-20T08:00:00Z",
              queueOrder: 1,
              visitType: "consult",
              registrationOrigin: "booking",
              bookingCreatedAt: "2026-10-19T08:00:00Z",
              source: "staff",
              priority: "normal",
              paymentMode: "cash",
              chiefComplaint: "Persistent cough",
              notes: "Reviewed registration",
              doctorNote: "Review breathing",
              observations: { weight: { value: 20, unit: "kg" } },
              roomSessions: [
                {
                  enteredAt: "2026-10-20T08:01:00Z",
                  exitedAt: "2026-10-20T08:11:00Z",
                },
              ],
            },
          ];
      const offset = Number(u.searchParams.get("offset") || 0);
      const limit = Number(u.searchParams.get("limit") || 25);
      return r.fulfill({
        json: { data: visits.slice(offset, offset + limit) },
        headers: {
          "X-Has-More": String(offset + limit < visits.length),
          "X-Page-Limit": String(limit),
          "X-Page-Offset": String(offset),
        },
      });
    } else if (path === "/staff/patients/source/merge") {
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
    expireReview(nextRevision = "review-2") {
      revision = nextRevision;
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
      await expect(group.locator(".merge-clear-file")).toHaveCount(1);
      await expect(group.getByRole("listbox")).toHaveCount(0);
    }
    const reference = page.getByRole("group", {
      name: ar ? "الملف المرجعي" : "Reference file",
      exact: true,
    });
    const clearReference = page.getByRole("button", {
      name: ar ? "مسح الملف المرجعي" : "Clear reference file",
      exact: true,
    });
    await clearReference.click();
    await reference.getByRole("combobox").fill(f.source.address);
    await reference.getByRole("option").click();
    const sameFileMessage = page.getByRole("alert").filter({
      hasText: ar
        ? "تم اختيار المريض نفسه في الملف المصدر والملف المرجعي. اختر ملفين مختلفين للمتابعة."
        : "The same patient is selected as both the source and reference file. Choose two different files to continue.",
    });
    await expect(sameFileMessage).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: ar ? "إعادة المحاولة" : "Retry",
        exact: true,
      }),
    ).toHaveCount(0);
    const reviewButton = page.getByRole("button", {
      name: ar ? "مراجعة الملفين المختارين" : "Review selected files",
      exact: true,
    });
    await expect(reviewButton).toBeDisabled();
    await page.screenshot({
      path: test.info().outputPath(`merge-same-file-${lang}.png`),
      fullPage: true,
    });
    await clearReference.click();
    await expect(sameFileMessage).toHaveCount(0);
    await reference.getByRole("combobox").fill(f.target.address);
    await reference.getByRole("option").click();
    await expect(sameFileMessage).toHaveCount(0);
    await expect(reviewButton).toBeEnabled();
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
    name: "Patient details comparison",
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

test("clearing the source file resets both selections and the reviewed pair without a mutation", async ({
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
  ).toHaveValue("");
  await expect(page.locator(".merge-clear-file")).toHaveCount(0);
  await expect(page.getByLabel("Merge reason", { exact: true })).toHaveCount(0);
  expect(f.posts).toHaveLength(0);
});
async function selectPair(page: Page, review = true, lang: "ar" | "en" = "en") {
  const files = page.locator(".merge-file-selection > fieldset"),
    source = files.first(),
    target = files.nth(1);
  await source.getByRole("combobox").fill("Maya");
  await source.getByRole("option").filter({ hasText: "Old Garden" }).click();
  await target.getByRole("combobox").fill("Maya");
  await target
    .getByRole("option")
    .filter({ hasText: "Current Garden" })
    .click();
  if (review)
    await page
      .getByRole("button", {
        name:
          lang === "ar" ? "مراجعة الملفين المختارين" : "Review selected files",
        exact: true,
      })
      .click();
}

for (const lang of ["ar", "en"] as const)
  for (const via of ["home", "history"] as const)
    test(`${lang} merge starts without previous files after ${via} re-entry`, async ({
      page,
    }) => {
      const f = await fixture(page, undefined, false, { lang });
      await selectPair(page, false);
      await expect(page.locator(".merge-clear-file")).toHaveCount(2);
      await page
        .getByRole("button", {
          name: lang === "ar" ? "العودة إلى الرئيسية" : "Back to home",
          exact: true,
        })
        .click();
      // Finish leaving the retained page before testing a fresh history entry.
      await expect(
        page.getByRole("button", {
          name: lang === "ar" ? "دمج المرضى" : "Merge patient files",
          exact: true,
        }),
      ).toBeVisible();
      if (via === "history") await page.goBack();
      else
        await page
          .getByRole("button", {
            name: lang === "ar" ? "دمج المرضى" : "Merge patient files",
            exact: true,
          })
          .click();
      const fields = page.locator(".merge-file-search").getByRole("combobox");
      await expect(fields).toHaveCount(2);
      await expect(fields.first()).toHaveValue("");
      await expect(fields.nth(1)).toHaveValue("");
      await expect(page.locator(".merge-clear-file")).toHaveCount(0);
      await expect(page.getByRole("table")).toHaveCount(0);
      expect(f.posts).toHaveLength(0);
    });

test("family link review and merge reason appear only after reviewing the selected files", async ({
  page,
}) => {
  await fixture(page);
  await selectPair(page, false);
  const family = page.locator(".merge-family-card");
  const reason = page.getByLabel("Merge reason", { exact: true });
  await expect(family).toHaveCount(0);
  await expect(reason).toHaveCount(0);
  await page
    .getByRole("button", { name: "Review selected files", exact: true })
    .click();
  await expect(family).toHaveCount(1);
  await expect(reason).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: "Review family links in the source file",
      exact: true,
    }),
  ).toBeVisible();
});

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
  await page
    .getByRole("button", { name: "Reception workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Merge patient files", exact: true })
    .click();
  const source = page.getByRole("group", { name: "Source file", exact: true });
  await expect(source.getByRole("combobox")).toHaveValue("");
  const target = page.getByRole("group", {
    name: "Reference file",
    exact: true,
  });
  await selectPair(page);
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
  await expect(target.getByRole("combobox")).toHaveValue("");
  await expect(page.getByRole("table")).toHaveCount(0);
  expect(f.posts).toHaveLength(0);
});

async function completeDecisions(page: Page, lang: "ar" | "en" = "en") {
  await page
    .getByLabel(lang === "ar" ? "سبب الدمج" : "Merge reason", { exact: true })
    .fill("Verified same child");
  await page
    .getByRole("combobox", {
      name:
        lang === "ar" ? "القرار لجهة الاتصال Mother" : "Decision for Mother",
      exact: true,
    })
    .selectOption("retain-source");
  await page
    .getByLabel(
      lang === "ar"
        ? "سبب القرار لجهة الاتصال Mother"
        : "Decision reason for Mother",
      { exact: true },
    )
    .fill("Keep original proof");
}
test("Arabic merge candidate cards show all approved patient badges and the linked visits", async ({
  page,
}) => {
  const f = await fixture(page, undefined, false, {
    lang: "ar",
    realistic: true,
  });
  const source = page.getByRole("group", { name: "الملف المصدر", exact: true });
  await source.getByRole("combobox").fill("نور");
  await source
    .getByRole("option")
    .filter({ hasText: f.source.address })
    .click();
  const candidate = page.locator(".merge-duplicate-card");
  for (const [field, value] of Object.entries({
    file: "1842",
    gender: "ذكر",
    phone: f.target.phone,
    address: f.target.address,
    dob: "2020/05/14",
  })) {
    await expect(candidate.locator(`[data-field="${field}"]`)).toContainText(
      value,
    );
  }
  await expect(candidate.locator(".patient-national-id-badge")).toContainText(
    f.target.nationalId,
  );
  await expect(candidate).toContainText("Synthetic parent");
  await expect(source.getByRole("combobox")).toHaveValue(f.source.name);
  await expect(source.locator(".merge-clear-file")).toHaveCount(1);
  await page.screenshot({
    path: test.info().outputPath("merge-duplicate-cards-ar.png"),
    fullPage: true,
    animations: "disabled",
  });
  await candidate.click();
  await page
    .getByRole("button", { name: "مراجعة الملفين المختارين", exact: true })
    .click();
  await expect(page.getByText(/^سبب الدمج\s*\*?$/)).toHaveCount(1);
  await expect(
    page
      .getByRole("table", { name: "مقارنة بيانات المريض", exact: true })
      .getByRole("columnheader"),
  ).toHaveText(["البيان", "الملف المصدر", "الملف المرجعي"]);
  // Numeric dates and the estimated-date prefix share a left-to-right run.
  const birthDateRow = page.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: "تاريخ الميلاد", exact: true }),
  });
  await expect(birthDateRow.getByRole("cell").nth(1)).toHaveText(
    "≈ 2020/05/14",
  );
  await expect(
    birthDateRow.getByRole("cell").nth(1).locator("bdi"),
  ).toHaveAttribute("dir", "ltr");
  await expect(
    page.getByRole("heading", {
      name: "الزيارات المرتبطة بالملفين",
      exact: true,
    }),
  ).toBeVisible();
  await page.locator(".merge-linked-visits > summary").click();
  await expect(page.locator(".merge-visit-card")).toHaveCount(3);
  await expect(page.locator('[data-linked-id="closed"]')).toContainText(
    "مغلقة",
  );
  await expect(page.locator(".merge-visit-card header")).toHaveCount(0);
  const bookingCard = page.locator('[data-linked-id="future"]');
  for (const label of [
    "حالة الزيارة",
    "تاريخ الزيارة",
    "وقت الحجز",
    "وقت الحضور",
    "طريقة الدفع",
    "الشكوى",
    "ملاحظات الزيارة",
    "ملاحظة للطبيب",
  ])
    await expect(bookingCard).toContainText(label);
  await expect(bookingCard).toContainText("3");
  expect(f.posts).toHaveLength(0);
});

test("empty merge family state is centered and linked visits paginate without dropping earlier entries", async ({
  page,
}) => {
  await fixture(page, undefined, false, {
    noBindings: true,
    pagedVisits: true,
  });
  await selectPair(page);
  const area = page.locator(".merge-family-decisions");
  const empty = area.locator(".merge-family-empty");
  await expect(empty).toContainText(
    "No family links in the source file require a decision.",
  );
  const outer = await area.boundingBox(),
    inner = await empty.boundingBox();
  expect(
    Math.abs(outer!.x + outer!.width / 2 - inner!.x - inner!.width / 2),
  ).toBeLessThan(2);
  expect(
    Math.abs(outer!.y + outer!.height / 2 - inner!.y - inner!.height / 2),
  ).toBeLessThan(2);
  await page.locator(".merge-linked-visits > summary").click();
  await expect(page.locator(".merge-visit-card")).toHaveCount(25);
  await page
    .getByRole("button", { name: "Load more visits", exact: true })
    .click();
  await expect(page.locator(".merge-visit-card")).toHaveCount(26);
  await expect(page.locator('[data-linked-id="visit-0"]')).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Load more visits", exact: true }),
  ).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} merge uses full-width family decisions, actions below the short reason and collapsed visit detail tables at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 });
      await fixture(
        page,
        ["patients.read", "patients.merge", "clinical.read"],
        false,
        { lang },
      );
      await selectPair(page, true, lang);
      const reason = page.getByLabel(
        lang === "ar" ? "سبب الدمج" : "Merge reason",
        { exact: true },
      );
      await expect(reason).toHaveAttribute("type", "text");
      const family = await page.locator(".merge-family-card").boundingBox();
      const form = await page.locator(".merge-confirmation-form").boundingBox();
      const reasonBox = await reason.boundingBox();
      expect(Math.abs(family!.width - form!.width)).toBeLessThan(2);
      expect(reasonBox!.y).toBeGreaterThanOrEqual(family!.y + family!.height);
      const actions = await page.locator(".merge-actions").boundingBox();
      expect(actions!.y).toBeGreaterThanOrEqual(
        reasonBox!.y + reasonBox!.height,
      );
      expect(Math.abs(reasonBox!.x - actions!.x)).toBeLessThan(2);
      expect(Math.abs(reasonBox!.width - actions!.width)).toBeLessThan(2);
      const visits = page.locator(".merge-linked-visits");
      await expect(visits).not.toHaveAttribute("open", "");
      await visits.locator("summary").click();
      const table = page.locator(
        '[data-linked-id="closed"] table.patient-visit-details',
      );
      await expect(table).toBeVisible();
      const cardBox = await page
        .locator('[data-linked-id="closed"]')
        .boundingBox();
      const columns = visits.locator(".merge-visit-column");
      await expect(columns).toHaveCount(2);
      const sourceColumn = columns.filter({
        has: page.locator('[data-linked-id="closed"]'),
      });
      const targetColumn = columns.filter({
        has: page.locator('[data-linked-id="future"]'),
      });
      await expect(sourceColumn.locator(".merge-visit-card")).toHaveCount(2);
      await expect(sourceColumn.locator('[data-side="target"]')).toHaveCount(0);
      await expect(targetColumn.locator(".merge-visit-card")).toHaveCount(1);
      const sourceBox = await sourceColumn.boundingBox();
      const targetBox = await targetColumn.boundingBox();
      if (width > 850) {
        expect(Math.abs(sourceBox!.y - targetBox!.y)).toBeLessThan(2);
        expect(Math.abs(sourceBox!.x - targetBox!.x)).toBeGreaterThan(
          sourceBox!.width,
        );
      } else
        expect(targetBox!.y).toBeGreaterThan(sourceBox!.y + sourceBox!.height);
      const listBox = await sourceColumn
        .locator(".merge-visit-column-items")
        .boundingBox();
      expect(Math.abs(cardBox!.width - listBox!.width)).toBeLessThan(2);
      for (const value of [
        "Persistent cough",
        "Reviewed registration",
        "Review breathing",
        "20",
        "00:10:00",
      ])
        await expect(table).toContainText(value);
      await expect(table).toContainText(
        lang === "ar"
          ? "القياسات والعلامات الحيوية"
          : "Measurements and vital signs",
      );
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath(`merge-details-${lang}-${width}.png`),
        fullPage: true,
      });
      await visits.locator("summary").click();
      await expect(table).not.toBeVisible();
    });

test("confirmed merge clears selection on return and retains its receipt after reselecting", async ({
  page,
}) => {
  const f = await fixture(
    page,
    ["patients.read", "patients.merge", "settings.manage"],
    false,
    { rejectMergedPreview: true },
  );
  await selectPair(page);
  await completeDecisions(page);
  await page
    .getByRole("button", { name: "Confirm reviewed merge", exact: true })
    .click();
  // The receipt belongs to the selected pair; the global toast has its own lifetime.
  const success = page.locator('.patient-merge .merge-notice[role="status"]');
  await expect(success).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Review selected files", exact: true }),
  ).toBeDisabled();
  await expect(page.locator('.patient-merge [role="alert"]')).toHaveCount(0);
  await page
    .getByRole("button", { name: "Open administration workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Return to my workspace", exact: true })
    .click();
  await expect(page.locator(".merge-clear-file")).toHaveCount(0);
  await expect(success).toHaveCount(0);
  await selectPair(page, false);
  await expect(success).toBeVisible();
  await expect(page.locator('.patient-merge [role="alert"]')).toHaveCount(0);
  expect(f.posts).toHaveLength(1);
  expect(f.commits).toBe(1);
});

test("merge compares files and requires every reasoned original-family decision without identity lookup", async ({
  page,
}) => {
  const f = await fixture(page);
  await selectPair(page);
  await expect(
    page.getByRole("heading", { name: "Patient details comparison" }),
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
  await expect(page.locator(".merge-clear-file")).toHaveCount(0);
  await selectPair(page, false);
  await expect(page.getByLabel("Merge reason", { exact: true })).toHaveCount(0);
  await page
    .getByRole("button", { name: "Review selected files", exact: true })
    .click();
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

for (const loseMergeResponse of [false, true])
  test(`${loseMergeResponse ? "uncertain merge with lost response" : "confirmed merge with lost outcome read"} recovers the same attempt after re-entry without another merge`, async ({
    page,
  }) => {
    const f = await fixture(
      page,
      ["patients.read", "patients.merge"],
      !loseMergeResponse,
      { loseMergeResponse },
    );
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
      .getByRole("button", { name: "Back to home", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Merge patient files", exact: true })
      .click();
    await expect(page.locator(".merge-clear-file")).toHaveCount(0);
    await selectPair(page, false);
    const retry = page.getByRole("button", {
      name: "Retry same attempt and review outcome",
      exact: true,
    });
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(
      page.getByRole("status").filter({ hasText: "Merge confirmed" }),
    ).toBeVisible();
    expect(f.posts).toHaveLength(loseMergeResponse ? 2 : 1);
    expect(f.commits).toBe(1);
    if (loseMergeResponse) {
      expect(f.posts[1].body).toEqual(f.posts[0].body);
      expect(f.posts[1].headers["idempotency-key"]).toBe(
        f.posts[0].headers["idempotency-key"],
      );
      expect(f.posts[1].headers["x-merge-review"]).toBe(
        f.posts[0].headers["x-merge-review"],
      );
    }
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

for (const side of ["source", "target"] as const)
  test(`one open visit on the ${side} file permits reviewed merge`, async ({
    page,
  }) => {
    const f = await fixture(page, undefined, false, { openVisitSide: side });
    await selectPair(page);
    await completeDecisions(page);
    const confirm = page.getByRole("button", {
      name: "Confirm reviewed merge",
      exact: true,
    });
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(
      page.getByRole("status").filter({ hasText: "Merge confirmed" }),
    ).toBeVisible();
    expect(f.commits).toBe(1);
  });

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} open-visit conflicts prevent confirmation with space below the comparison at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 1058 });
      const f = await fixture(page, undefined, false, {
        lang,
        conflicts: ["two_open_visits"],
      });
      await selectPair(page, true, lang);
      await completeDecisions(page, lang);
      await expect(page.getByRole("alert")).toContainText(
        lang === "ar"
          ? "يُسمح بزيارة مفتوحة واحدة فقط لدى أحدهما"
          : "Only one open visit on either file is allowed",
      );
      const table = await page.locator(".merge-table-scroll").boundingBox();
      const conflict = page
        .locator(".merge-confirmation-form")
        .getByRole("alert");
      const alert = await conflict.boundingBox();
      expect(alert!.y - (table!.y + table!.height)).toBeGreaterThanOrEqual(12);
      const reason = await page.locator(".merge-reason-card").boundingBox();
      expect(alert!.y + alert!.height).toBeLessThanOrEqual(reason!.y);
      await expect(
        page.getByRole("button", {
          name:
            lang === "ar"
              ? "تأكيد الدمج بعد المراجعة"
              : "Confirm reviewed merge",
          exact: true,
        }),
      ).toBeDisabled();
      expect(f.posts).toHaveLength(0);
      await page.screenshot({
        path: testInfo.outputPath("merge-conflict-spacing.png"),
        fullPage: true,
      });
    });

for (const changed of [false, true])
  for (const width of [1440, 390])
    test(`review refresh preserves page position and loaded visits at ${width}px with ${changed ? "a new" : "the same"} snapshot`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      const f = await fixture(page, undefined, false, { pagedVisits: true });
      await selectPair(page);
      await page.locator(".merge-linked-visits > summary").click();
      await page
        .getByRole("button", { name: "Load more visits", exact: true })
        .click();
      await expect(page.locator(".merge-visit-card")).toHaveCount(26);
      await expect(
        page.getByRole("button", { name: "Load more visits", exact: true }),
      ).toHaveCount(0);
      await completeDecisions(page);
      await page.evaluate(() => document.fonts.ready);
      const review = page.getByRole("button", {
        name: "Review selected files",
        exact: true,
      });
      await review.scrollIntoViewIfNeeded();

      let releaseReview!: () => void,
        releaseBackground!: () => void,
        startReview!: () => void;
      const reviewGate = new Promise<void>((resolve) => {
        releaseReview = resolve;
      });
      const backgroundGate = new Promise<void>((resolve) => {
        releaseBackground = resolve;
      });
      const reviewStarted = new Promise<void>((resolve) => {
        startReview = resolve;
      });
      let previewReads = 0,
        visitReads = 0;
      await page.route(
        "**/api/v1/staff/patients/source/merge-preview?**",
        async (route) => {
          if (++previewReads === 1) {
            startReview();
            await reviewGate;
          } else await backgroundGate;
          await route.fallback();
        },
      );
      await page.route(
        "**/api/v1/staff/patients/source/merge-visits?**",
        async (route) => {
          visitReads++;
          await backgroundGate;
          await route.fallback();
        },
      );
      const geometry = () =>
        page.evaluate(() => ({
          scrollY,
          height: document.documentElement.scrollHeight,
          visitsHeight: document
            .querySelector(".merge-linked-visits")!
            .getBoundingClientRect().height,
          reasonTop:
            document
              .querySelector(".merge-reason-card")!
              .getBoundingClientRect().top + scrollY,
        }));
      const before = await geometry();
      if (changed) f.expireReview();
      try {
        await review.click();
        await reviewStarted;
        await expect(review).toBeDisabled();
        releaseReview();
        await expect(review).toBeEnabled();
        const after = await geometry();
        await testInfo.attach("review-layout", {
          body: JSON.stringify({ before, after, visitReads }),
          contentType: "application/json",
        });
        await expect(
          page.locator(".patient-merge .state[aria-busy=true]"),
        ).toHaveCount(0);
        await expect(
          page.getByText("Files or obligations changed; review again", {
            exact: true,
          }),
        ).toHaveCount(0);
        expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1);
        expect(
          Math.abs(after.visitsHeight - before.visitsHeight),
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(after.reasonTop - before.reasonTop),
        ).toBeLessThanOrEqual(1);
        expect(Math.abs(after.scrollY - before.scrollY)).toBeLessThanOrEqual(1);
        expect(visitReads).toBe(0);
        if (changed) f.expireReview("review-3");
      } finally {
        releaseReview();
        releaseBackground();
      }
      await expect(page.locator(".merge-visit-card")).toHaveCount(26);
      const confirm = page.getByRole("button", {
        name: "Confirm reviewed merge",
        exact: true,
      });
      if (changed) {
        await expect(
          page.getByText("Files or obligations changed; review again", {
            exact: true,
          }),
        ).toBeVisible();
        await expect(confirm).toBeDisabled();
      } else await expect(confirm).toBeEnabled();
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
    const comparison = page.getByRole("table", {
      name:
        lang === "ar" ? "مقارنة بيانات المريض" : "Patient details comparison",
      exact: true,
    });
    const tableBox = await comparison.boundingBox();
    const detailBox = await comparison
      .getByRole("columnheader")
      .nth(0)
      .boundingBox();
    const sourceBox = await comparison
      .getByRole("columnheader")
      .nth(1)
      .boundingBox();
    const referenceBox = await comparison
      .getByRole("columnheader")
      .nth(2)
      .boundingBox();
    // Both files share the space left after the compact detail-label column.
    expect(Math.abs(referenceBox!.width - sourceBox!.width)).toBeLessThan(2);
    expect(
      Math.abs(
        detailBox!.width +
          sourceBox!.width +
          referenceBox!.width -
          tableBox!.width,
      ),
    ).toBeLessThan(2);
    await page.screenshot({
      path: testInfo.outputPath(`merge-${width}-${lang}-${theme}.png`),
      fullPage: true,
      animations: "disabled",
    });
    expect(f.posts).toHaveLength(0);
  });
