import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import {
  vaccinationEntries,
  vaccinationPreview,
} from "../src/clinical-overview-model";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    permissions?: string[];
    conflict?: boolean;
    empty?: boolean;
    historyError?: boolean;
    longContent?: boolean;
    attachmentOnly?: boolean;
    failLatestDetail?: boolean;
  } = {},
) {
  const lang = options.lang || "ar";
  const runtimeErrors: string[] = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));
  await serveRegistrationBuild(page);
  await page.clock.install({ time: new Date("2026-10-17T07:30:00Z") });
  await page.addInitScript(
    (language) => localStorage.setItem("praxisrx-language", language),
    lang,
  );
  const patients = ["آدم أحمد", "ليلى عمر", "سليم يوسف"].map((name, i) => ({
    id: `p${i + 1}`,
    name,
    patientNumber: String(2046 + i),
    dob: "2021-05-17",
    gender: "male",
    version: 1,
  }));
  const visits = patients.map((p, i) => ({
    id: `v${i + 1}`,
    patientId: p.id,
    patientName: p.name,
    patientNumber: p.patientNumber,
    patientDob: p.dob,
    status: "in_room",
    priority: i === 0 ? "urgent" : "normal",
    arrivedAt: `2026-10-17T07:${15 + i * 5}:00Z`,
    chiefComplaint:
      i === 0 ? "سعال وحرارة منذ يومين" : "Synthetic second complaint",
    observations: {
      weight: { value: 18, unit: "kg" },
      temperature: { value: 38.2, unit: "°C" },
      height: { value: 108, unit: "cm" },
    },
    version: 1,
  }));
  if (options.longContent) {
    patients[0].name = visits[0].patientName =
      "آدم أحمد محمد عبد الرحمن مصطفى محمود للاختبار";
    Object.assign(visits[0].observations, {
      pulse: { value: 90, unit: "bpm" },
      oxygen: { value: 98, unit: "%" },
    });
  }
  let liveRoom: any = null;
  const orders = [
    {
      id: "order-result",
      patientId: "p1",
      visitId: "old-visit",
      name: "CBC",
      status: "resulted",
      result: JSON.stringify({
        text: "Synthetic secretary-entered CBC result",
      }),
      version: 2,
      createdAt: "2026-10-10T08:00:00Z",
    },
    {
      id: "order-missing",
      patientId: "p1",
      visitId: "old-visit",
      name: "CRP",
      status: "ordered",
      result: null,
      version: 4,
      createdAt: "2026-10-10T08:00:00Z",
    },
  ];
  if (options.attachmentOnly) orders[0].result = null;
  const attachments: any[] = options.attachmentOnly
    ? [
        {
          id: "document",
          patientId: "p1",
          testOrderId: "order-result",
          name: "CBC-report.pdf",
        },
      ]
    : [];
  const records = [
    {
      id: "dose",
      patientId: "p1",
      kind: "vaccination_history",
      status: "signed",
      body: JSON.stringify({
        vaccineName: "MMR",
        administeredDate: "2026-08-12",
        source: "document",
      }),
      createdAt: "2026-08-12T09:00:00Z",
    },
    {
      id: "next-dose",
      patientId: "p1",
      kind: "vaccination_recommendation",
      status: "signed",
      body: JSON.stringify({
        vaccineName: "Influenza",
        targetDate: "2026-10-24",
        instructions: "Synthetic physician recommendation",
      }),
      createdAt: "2026-10-10T09:00:00Z",
    },
    {
      id: "old-dose",
      patientId: "p1",
      kind: "vaccination_recommendation",
      status: "signed",
      body: JSON.stringify({
        vaccineName: "Hepatitis A",
        targetDate: "2026-10-10",
        instructions: "Synthetic previous recommendation",
      }),
      createdAt: "2026-10-01T09:00:00Z",
    },
  ];
  const writes: { path: string; body: any }[] = [],
    reads: string[] = [];
  let socket: any;
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.replace("/api/v1", "");
    let data: any = [];
    if (request.method() !== "GET") {
      if (path === "/staff/attachments") {
        const order = orders.find((o) => o.id === "order-missing")!;
        order.status = "resulted";
        order.version += 1;
        const document = {
          id: "uploaded",
          patientId: "p1",
          testOrderId: order.id,
          name: "CRP-report.txt",
        };
        attachments.push(document);
        await route.fulfill({ json: { data: document } });
        return;
      }
      const body = request.postDataJSON();
      writes.push({ path, body });
      if (options.conflict && path.endsWith("/result"))
        return route.fulfill({
          status: 409,
          json: {
            error: { code: "conflict", message: "Synthetic order changed" },
          },
        });
      const order = orders.find(
        (o) => path === `/staff/test-orders/${o.id}/result`,
      );
      if (order) {
        Object.assign(order, {
          result: JSON.stringify(body.result),
          status: "resulted",
          version: order.version + 1,
        });
        data = order;
      } else data = { ...body, id: "saved", version: 1 };
    } else {
      reads.push(path + url.search);
      const patientId = url.searchParams.get("patientId");
      if (path === "/setup") data = { required: false };
      else if (path === "/public/clinic")
        data = {
          clinic: { nameAr: "عيادة الاختبار", nameEn: "Synthetic clinic" },
          policies: [],
        };
      else if (path === "/staff/auth/me")
        data = {
          actor: {
            id: "doctor",
            name: "Synthetic doctor",
            portal: "staff",
            workspaceRole: "doctor",
            permissions: options.permissions || [
              "patients.read",
              "clinical.read",
              "clinical.write",
              "clinical.sign",
            ],
            mustChangePassword: false,
          },
          csrf: "fixture",
        };
      else if (path === "/staff/patients") data = patients;
      else if (path.startsWith("/staff/patients/") && !path.endsWith("/growth"))
        data = patients.find((p) => path.endsWith("/" + p.id));
      else if (path === "/staff/visits")
        data = (options.empty ? [] : visits).filter(
          (v) =>
            (!patientId || v.patientId === patientId) &&
            (!url.searchParams.get("id") ||
              v.id === url.searchParams.get("id")),
        );
      else if (path === "/staff/dashboard")
        data = {
          queue: visits,
          room: liveRoom,
          tasks: [],
          counts: { waiting: 0, appointmentsToday: 3 },
        };
      else if (path === "/staff/test-orders")
        data = orders.filter((o) => o.patientId === patientId);
      else if (path.startsWith("/staff/test-orders/")) {
        data = orders.find((o) => path.endsWith("/" + o.id));
        if (
          options.failLatestDetail &&
          data?.id === "order-missing" &&
          data.version > 4
        ) {
          await route.fulfill({
            status: 503,
            json: {
              error: {
                code: "unavailable",
                message: "Synthetic order detail unavailable",
              },
            },
          });
          return;
        }
      } else if (path === "/staff/attachments") data = attachments;
      else if (path === "/staff/clinical-profiles" && options.historyError) {
        await route.fulfill({
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Synthetic history unavailable",
            },
          },
        });
        return;
      } else if (path === "/staff/clinical-profiles")
        data =
          patientId === "p1"
            ? {
                id: "profile",
                status: "signed",
                body: JSON.stringify({
                  profile: {
                    allergyAssessment: "recorded",
                    allergies: [
                      {
                        name: "Penicillin",
                        reaction: "Rash",
                        severity: "unknown",
                      },
                    ],
                  },
                }),
              }
            : patientId === "p2"
              ? {
                  id: "negative",
                  status: "signed",
                  body: JSON.stringify({
                    profile: { allergyAssessment: "none", allergies: [] },
                  }),
                }
              : null;
      else if (path === "/staff/records")
        data = records.filter(
          (r) =>
            r.patientId === patientId &&
            (!url.searchParams.get("kind") ||
              url.searchParams.get("kind")!.split(",").includes(r.kind)),
        );
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/clinical");
  return {
    writes,
    reads,
    patients,
    visits,
    orders,
    runtimeErrors,
    async arrival() {
      liveRoom = {
        patientId: "p2",
        patientName: patients[1].name,
        visitId: "v2",
        enteredAt: visits[1].arrivedAt,
      };
      socket.send(
        JSON.stringify({ action: "visit.room_entry", resource: "v2" }),
      );
    },
  };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} compact clinical overview displays actual history and captures an older order result`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1985, height: 1000 });
    const f = await fixture(page, { lang });
    const rooms = page.locator(".clinical-room-list");
    await expect(rooms.locator("button[data-visit-id]")).toHaveCount(3);
    await rooms.locator('[data-visit-id="v1"]').click();
    await expect(rooms.locator('[data-visit-id="v1"]')).toHaveAttribute(
      "data-priority",
      "urgent",
    );
    const overview = page.locator(".clinical-patient-summary");
    await expect(overview).toContainText("Penicillin");
    await expect(overview).toContainText("Rash");
    await expect(overview).toContainText("38.2");
    await expect(overview).toContainText("108");
    await expect(overview).toContainText("MMR");
    await expect(overview).toContainText("Influenza");
    await expect(overview).toContainText("7");
    const box = await page.locator(".clinical-overview").boundingBox();
    expect(box?.height).toBeLessThanOrEqual(540);
    await page.locator(".clinical-overview").screenshot({
      path: test.info().outputPath(`clinical-overview-panel-${lang}.png`),
    });
    expect(
      f.reads.some(
        (path) => path.includes("/records?") && path.includes("kind="),
      ),
    ).toBe(true);
    await overview
      .getByRole("button", {
        name: lang === "ar" ? "عرض النتيجة CBC" : "View result CBC",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      "Synthetic secretary-entered CBC result",
    );
    await page.keyboard.press("Escape");
    await overview
      .getByRole("button", {
        name: lang === "ar" ? "إدخال النتيجة CRP" : "Enter result CRP",
        exact: true,
      })
      .click();
    await page
      .getByRole("dialog")
      .getByLabel(lang === "ar" ? "النتيجة المستلمة" : "Received result", {
        exact: true,
      })
      .fill("Physician-entered historical result");
    await page
      .getByRole("dialog")
      .getByRole("button", {
        name: lang === "ar" ? "حفظ النتيجة" : "Save result",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(
      f.writes.find((w) => w.path === "/staff/test-orders/order-missing/result")
        ?.body,
    ).toEqual({
      version: 4,
      result: { text: "Physician-entered historical result" },
    });
    expect(f.runtimeErrors).toEqual([]);
    await page.screenshot({
      path: test.info().outputPath(`clinical-overview-${lang}.png`),
      fullPage: true,
    });
  });

test("patient switching retains clinical drafts and separates unknown from negative allergy history", async ({
  page,
}) => {
  await fixture(page);
  const rooms = page.locator(".clinical-room-list");
  await rooms.locator('[data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "التوثيق السريري", exact: true })
    .click();
  const history = page.locator('.clinical-note-form [name="history"]');
  await history.fill("First patient draft");
  await rooms.locator('[data-visit-id="v2"]').click();
  await expect(page.locator(".clinical-patient-summary")).not.toContainText(
    "Penicillin",
  );
  await expect(page.locator(".clinical-allergies")).toContainText(
    "لا توجد حساسية حسب التقييم المسجل",
  );
  await expect(history).toHaveValue("");
  await history.fill("Second patient draft");
  await rooms.locator('[data-visit-id="v3"]').click();
  await expect(page.locator(".clinical-allergies")).toContainText("غير معلومة");
  await rooms.locator('[data-visit-id="v1"]').click();
  await expect(history).toHaveValue("First patient draft");
});

test("historical result conflict preserves entered text and does not switch to the current visit", async ({
  page,
}) => {
  const f = await fixture(page, { conflict: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "إدخال النتيجة CRP", exact: true })
    .click();
  const result = page
    .getByRole("dialog")
    .getByLabel("النتيجة المستلمة", { exact: true });
  await result.fill("Preserved after conflict");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "حفظ النتيجة", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Synthetic order changed",
  );
  await expect(result).toHaveValue("Preserved after conflict");
  expect(f.writes).toHaveLength(1);
  expect(f.writes[0].body.version).toBe(4);
});

test("read-only doctor can view results without capture or review controls", async ({
  page,
}) => {
  await fixture(page, { permissions: ["patients.read", "clinical.read"] });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(
    page.getByRole("button", { name: "إدخال النتيجة CRP", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "عرض النتيجة CBC", exact: true })
    .click();
  await expect(page.getByRole("dialog").locator("form")).toHaveCount(0);
});

test("read-only doctor can open an attachment-only result", async ({
  page,
}) => {
  await fixture(page, {
    permissions: ["patients.read", "clinical.read"],
    attachmentOnly: true,
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "عرض النتيجة CBC", exact: true })
    .click();
  await page.getByRole("dialog").locator("summary").click();
  await expect(page.getByRole("dialog")).toContainText("CBC-report.pdf");
  await expect(page.getByRole("dialog").locator("form")).toHaveCount(0);
});

for (const failLatestDetail of [false, true])
  test(`document upload reconciles the original order without losing entered result text${failLatestDetail ? " when detail refresh fails" : ""}`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      failLatestDetail,
      permissions: [
        "patients.read",
        "clinical.read",
        "clinical.write",
        "attachments.upload",
      ],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", { name: "إدخال النتيجة CRP", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByLabel("النتيجة المستلمة", { exact: true })
      .fill("Typed before uploading report");
    await dialog.locator("summary").click();
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "CRP-report.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic CRP report"),
    });
    await dialog.locator("details form button[type=submit]").click();
    await expect(
      dialog.getByRole("button", { name: "حفظ النتيجة", exact: true }),
    ).toBeDisabled();
    if (failLatestDetail) await expect(dialog.getByRole("button", {name: "إعادة تحميل بيانات الفحص", exact: true})).toBeVisible();
    await dialog
      .getByRole("button", { name: "تحميل أحدث بيانات الفحص", exact: true })
      .click();
    await expect(
      dialog.getByLabel("النتيجة المستلمة", { exact: true }),
    ).toHaveValue("Typed before uploading report");
    await dialog
      .getByLabel("سبب تصحيح النتيجة", { exact: true })
      .fill("Add text to uploaded report");
    await dialog
      .getByRole("button", { name: "حفظ النتيجة", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(
      f.writes.find((w) => w.path === "/staff/test-orders/order-missing/result")
        ?.body,
    ).toEqual({
      version: 5,
      result: { text: "Typed before uploading report" },
      reason: "Add text to uploaded report",
    });
  });

for (const width of [390, 768, 1440])
  test(`clinical overview keeps long content inside ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1100 });
    await fixture(page, { longContent: true });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(page.locator(".clinical-patient-summary")).toContainText(
      "Influenza",
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: test.info().outputPath(`clinical-overview-${width}.png`),
      fullPage: true,
    });
  });

test("new room arrival does not steal the selected patient or clinical draft", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "التوثيق السريري", exact: true })
    .click();
  const history = page.locator('.clinical-note-form [name="history"]');
  await history.fill("Preserve selected patient during live updates");
  const dashboard = page.waitForResponse((r) =>
    r.url().includes("/staff/dashboard"),
  );
  await f.arrival();
  await dashboard;
  await expect(
    page.locator('.clinical-room-list [data-visit-id="v1"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".clinical-patient-summary h2")).toHaveText(
    "آدم أحمد",
  );
  await expect(history).toHaveValue(
    "Preserve selected patient during live updates",
  );
});

test("empty room and history errors remain explicit and usable", async ({
  page,
}) => {
  await fixture(page, { empty: true });
  await expect(page.locator(".clinical-overview-placeholder")).toBeVisible();
  await expect(page.locator(".clinical-room-option")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("failed allergy history never becomes a negative assessment", async ({
  page,
}) => {
  await fixture(page, { historyError: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(page.locator(".clinical-allergies")).toContainText(
    "Synthetic history unavailable",
  );
  await expect(page.locator(".clinical-allergies")).not.toContainText(
    "لا توجد حساسية",
  );
});

test("write-only doctor does not request protected longitudinal history", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["patients.read", "clinical.write"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(page.locator(".clinical-allergies")).toContainText("غير متاح");
  expect(
    f.reads.filter((path) =>
      /clinical-profiles|\/records\?|\/growth/.test(path),
    ),
  ).toEqual([]);
  await expect(
    page.getByRole("button", { name: "إدخال النتيجة CRP", exact: true }),
  ).toBeVisible();
});

test("dark overview retains native theme and exposes all recorded measurements", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-theme", "dark"),
  );
  await fixture(page, { longContent: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "كل القياسات (5)", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("98 %");
  await page.keyboard.press("Escape");
  await page.screenshot({
    path: test.info().outputPath("clinical-overview-dark.png"),
    fullPage: true,
  });
});

test("vaccination preview respects signed revisions, completed orders, unknown dates and calendar-day boundaries", () => {
  const recommendation = {
    id: "plan",
    kind: "vaccination_recommendation",
    status: "signed",
    body: { vaccineName: "MMR", targetDate: "2026-10-18" },
  };
  const records = [
    recommendation,
    {
      id: "old",
      kind: "vaccination_history",
      status: "signed",
      body: { vaccineName: "Old dose", administeredDate: "2026-01-02" },
    },
    {
      id: "corrected",
      sourceId: "old",
      kind: "vaccination_history",
      status: "signed",
      body: { vaccineName: "Corrected dose", administeredDate: "2026-01-03" },
    },
    {
      id: "draft",
      kind: "vaccination_recommendation",
      status: "draft",
      body: { vaccineName: "Unsigned", targetDate: "2026-10-17" },
    },
    {
      id: "undated",
      kind: "vaccination_history",
      status: "signed",
      signedAt: "2026-10-17T08:00:00Z",
      body: { vaccineName: "Unknown date" },
    },
  ];
  const entries = vaccinationEntries(records, "2026-10-17");
  expect(entries.map((e) => e.record.id)).not.toContain("old");
  expect(entries.map((e) => e.record.id)).not.toContain("draft");
  expect(entries.find((e) => e.record.id === "undated")?.date).toBe("");
  expect(entries.find((e) => e.record.id === "plan")?.days).toBe(1);
  expect(
    vaccinationEntries(records, "2026-10-18").find(
      (e) => e.record.id === "plan",
    )?.days,
  ).toBe(0);
  const completed = [
    ...records,
    {
      id: "given",
      kind: "vaccination",
      status: "signed",
      productName: "MMR",
      body: {
        doctorOrderId: "plan",
        productId: "product",
        administeredAt: "2026-10-17T08:00:00Z",
      },
    },
  ];
  expect(
    vaccinationEntries(completed, "2026-10-17").map((e) => e.record.id),
  ).not.toContain("plan");
  expect(
    vaccinationPreview(completed, "2026-10-17").map((e) => e.record.id),
  ).toContain("given");
  expect(
    vaccinationPreview(completed, "2026-10-17").find(
      (e) => e.record.id === "given",
    )?.name,
  ).toBe("MMR");
});
