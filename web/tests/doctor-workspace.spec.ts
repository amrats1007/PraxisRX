import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

function doctorHome(page: Page, lang: "ar" | "en" = "en") {
  return page.locator("header.system-header").getByRole("button", {
    name: lang === "ar" ? "مساحة الطبيب" : "Doctor workspace",
    exact: true,
  });
}

async function doctor(
  page: Page,
  options: {
    lang?: "ar" | "en";
    permissions?: string[];
    visit?: Record<string, unknown>;
    patientName?: string;
    dashboard?: Record<string, unknown>;
  } = {},
) {
  const lang = options.lang || "en";
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (language) => localStorage.setItem("praxisrx-language", language),
    lang,
  );
  const child = {
    id: "child-1",
    patientNumber: "2046",
    name: options.patientName || "Synthetic child",
    dob: "2023-08-01",
    gender: "male",
    phone: "01000000001",
    version: 1,
  };
  const appointment = {
    id: "a1",
    patientId: child.id,
    patientName: child.name,
    bookingDay: "2026-10-17",
    bookingOrder: 2,
    status: "scheduled",
    visitType: "exam",
    notes: "Appointment notes",
    version: 1,
  };
  const writes: { path: string; body: any }[] = [];
  const reads: string[] = [];
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname.replace("/api/v1", "");
    if (route.request().method() === "GET") reads.push(path);
    let data: any = [];
    if (route.request().method() !== "GET") {
      const body = route.request().postDataJSON();
      writes.push({ path, body });
      data = { ...body, id: "saved", version: 1 };
    } else if (path === "/setup") data = { required: false };
    else if (path === "/public/clinic")
      data = {
        clinic: {
          nameEn: "Synthetic clinic",
          visitTypes: [
            { id: "exam", nameEn: "Examination", nameAr: "كشف", enabled: true },
          ],
        },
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
            "appointments.manage",
            "visits.manage",
            "chat.use",
            "settings.manage",
          ],
          mustChangePassword: false,
        },
        csrf: "fixture",
      };
    else if (path === "/staff/dashboard")
      data = options.dashboard || {
        counts: { waiting: 1, appointmentsToday: 1, completedToday: 0 },
        queue: [],
        tasks: [],
        room: options.visit
          ? {
              patientId: child.id,
              patientName: child.name,
              visitId: options.visit.id,
              enteredAt: options.visit.arrivedAt,
            }
          : null,
      };
    else if (path === "/staff/patients") data = [child];
    else if (path === "/staff/patients/child-1") data = child;
    else if (path === "/staff/visits")
      data = options.visit ? [options.visit] : [];
    else if (path === "/staff/appointments") data = [appointment];
    else if (path === "/staff/chat")
      data = [{ id: "t1", patientId: child.id, title: "Child follow-up" }];
    else if (path === "/staff/chat/t1/messages")
      data = [
        {
          id: "m1",
          actorId: "guardian",
          body: "Please review",
          createdAt: "2026-10-17T06:30:00Z",
        },
      ];
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/dashboard");
  await expect(
    page.getByRole("navigation", {
      name: lang === "ar" ? "تطبيقات الطبيب" : "Doctor applications",
    }),
  ).toBeVisible();
  return { writes, child, reads };
}

for (const lang of ["ar", "en"] as const) {
  test(`doctor ${lang} has application cards and keeps administration separate`, async ({
    page,
  }) => {
    const { writes } = await doctor(page, { lang });
    const nav = page.locator(".doctor-app-cards");
    await expect(page.locator(".staff-home .doctor-app-cards")).toBeVisible();
    await expect(nav.getByRole("button")).toHaveCount(3);
    await expect(
      nav.getByRole("button", {
        name: lang === "ar" ? "الرسائل" : "Messages",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", {
        name: lang === "ar" ? "مسارات العمل" : "Workflows",
        exact: true,
      }),
    ).toHaveCount(0);
    expect(
      await nav
        .locator("strong")
        .evaluateAll((labels) =>
          labels.every((label) => label.scrollWidth <= label.clientWidth),
        ),
    ).toBe(true);
    await expect(
      page.locator(".sidebar, .mobile-overlay, .menu-button"),
    ).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      lang === "ar" ? "رعاية مرضاك، خطوة بخطوة" : "Patient care, step by step",
    );
    await nav
      .getByRole("button", {
        name: lang === "ar" ? "الكشف على المرضى" : "Clinical workspace",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/clinical$/);
    await expect(nav).toHaveCount(0);
    await expect(doctorHome(page, lang)).toBeVisible();
    await page
      .getByRole("button", {
        name:
          lang === "ar" ? "فتح مساحة الإدارة" : "Open administration workspace",
        exact: true,
      })
      .click();
    await expect(page.locator(".doctor-app-cards, .sidebar")).toHaveCount(0);
    await page
      .getByRole("button", {
        name:
          lang === "ar" ? "العودة إلى مساحة عملي" : "Return to my workspace",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/clinical$/);
    await expect(nav).toHaveCount(0);
    await doctorHome(page, lang).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/staff\/dashboard$/);
    await expect(nav).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/staff\/clinical$/);
    await expect(nav).toHaveCount(0);
    await doctorHome(page, lang).click();
    await expect(nav).toBeVisible();
    expect(writes).toEqual([]);
  });
}

test("doctor cards respect grants and remain accessible on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await doctor(page, { permissions: ["patients.read", "clinical.write"] });
  await expect(page.locator(".doctor-app-cards button")).toHaveCount(3);
  await expect(page.locator(".doctor-app-cards")).not.toContainText(
    "Appointments",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

for (const lang of ["ar", "en"] as const) {
  test(`doctor ${lang} opens the shared patient file and retains its selection`, async ({
    page,
  }) => {
    const { child, reads, writes } = await doctor(page, {
      lang,
      visit: designVisit,
    });
    const openFile = () =>
      page
        .locator(".doctor-app-cards")
        .getByRole("button", {
          name: lang === "ar" ? "ملفات المرضى" : "Patient files",
          exact: true,
        })
        .click();
    await openFile();
    await expect(page).toHaveURL(/\/staff\/patient-file$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      lang === "ar" ? "ملفات المرضى" : "Patient files",
    );
    await expect(page.locator(".doctor-app-cards, .sidebar")).toHaveCount(0);
    await page
      .getByRole("combobox", {
        name: lang === "ar" ? "ابحث عن ملف المريض" : "Find a patient file",
      })
      .fill(child.name);
    await page.getByRole("option").filter({ hasText: child.name }).click();
    await expect(page.locator(".patient-file-header")).toContainText(
      child.name,
    );
    await expect(
      page.getByRole("button", {
        name: lang === "ar" ? "العودة لمكتب الاستقبال" : "Return to reception",
        exact: true,
      }),
    ).toHaveCount(0);
    await page
      .getByRole("tab", {
        name: lang === "ar" ? "الزيارات السريرية" : "Clinical visits",
        exact: true,
      })
      .click();
    await expect(page.getByRole("tabpanel")).toContainText(
      designVisit.chiefComplaint,
    );
    await doctorHome(page, lang).click();
    await openFile();
    await expect(page.locator(".patient-file-header")).toContainText(
      child.name,
    );
    await expect(page.getByRole("tab", { selected: true })).toHaveText(
      lang === "ar" ? "الزيارات السريرية" : "Clinical visits",
    );
    await expect(page.getByRole("tabpanel")).toContainText(
      designVisit.chiefComplaint,
    );
    expect(reads).toContain("/staff/patients/child-1");
    expect(writes).toHaveLength(0);
  });
}

test("doctor patient files expose only granted sections", async ({ page }) => {
  const { child, reads, writes } = await doctor(page, {
    permissions: ["patients.read", "clinical.write"],
  });
  await page
    .locator(".doctor-app-cards")
    .getByRole("button", {
      name: "Patient files",
      exact: true,
    })
    .click();
  await page
    .getByRole("combobox", { name: "Find a patient file" })
    .fill(child.name);
  await page.getByRole("option").filter({ hasText: child.name }).click();
  await expect(page.getByRole("tab")).toHaveText([
    "Overview",
    "Patient details",
  ]);
  await page.getByRole("tab", { name: "Patient details", exact: true }).click();
  await expect(page.getByRole("tabpanel")).toContainText(child.phone);
  expect(
    reads.some((path) =>
      /\/(visits|records|clinical-profiles|appointments|test-orders|charges|chat)(?:\/|$)/.test(
        path,
      ),
    ),
  ).toBe(false);
  expect(writes).toHaveLength(0);
});

test("write-only doctor cannot open patient files without a file grant", async ({
  page,
}) => {
  const { reads, writes } = await doctor(page, {
    permissions: ["clinical.write"],
  });
  await expect(page.locator(".doctor-app-cards button")).toHaveCount(2);
  await expect(
    page.locator(".doctor-app-cards").getByRole("button", {
      name: "Patient files",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.goto("/staff/patient-file");
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await expect(page.locator(".patient-file")).toHaveCount(0);
  expect(
    reads.some((path) =>
      /\/(patients|visits|records|clinical-profiles)(?:\/|$)/.test(path),
    ),
  ).toBe(false);
  expect(writes).toHaveLength(0);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 768, 1440, 1920]) {
    test(`doctor ${lang} applications fit ${width}px with aligned header and no page overflow`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await doctor(page, { lang });
      const nav = page.locator(".doctor-app-cards");
      await expect(nav.getByRole("button")).toHaveCount(3);
      for (const app of await nav.getByRole("button").all()) {
        await app.click();
        if (new URL(page.url()).pathname === "/staff/clinical") {
          await expect(page.locator(".page-heading")).toHaveCount(0);
          await expect(page.locator(".clinical-overview")).toBeVisible();
          await expect(page.locator(".clinical-room-list")).toBeVisible();
          await expect(
            page.locator(".clinical-workspace > .toolbar"),
          ).toHaveCount(0);
          await expect(
            page.locator(".clinical-workspace .patient-picker"),
          ).toHaveCount(0);
        } else {
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        }
        const alignment = await page
          .locator(".system-header")
          .evaluate((bar) => {
            const bounds = bar.getBoundingClientRect(),
              style = getComputedStyle(bar),
              content = document
                .querySelector(".workspace-main")!
                .getBoundingClientRect();
            const workspaceStyle = getComputedStyle(
              document.querySelector(".workspace-main")!,
            );
            return {
              left:
                bounds.left +
                parseFloat(style.paddingLeft) -
                content.left -
                parseFloat(workspaceStyle.paddingLeft),
              right:
                bounds.right -
                parseFloat(style.paddingRight) -
                content.right +
                parseFloat(workspaceStyle.paddingRight),
              fullWidth: Math.abs(
                bounds.width - document.documentElement.clientWidth,
              ),
            };
          });
        expect(Math.abs(alignment.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(alignment.right)).toBeLessThanOrEqual(1);
        expect(alignment.fullWidth).toBeLessThanOrEqual(1);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        if (lang === "ar" && [390, 1920].includes(width)) {
          await page.screenshot({
            path: test
              .info()
              .outputPath(
                `doctor-${new URL(page.url()).pathname.split("/").at(-1)}-ar-${width}.png`,
              ),
            fullPage: true,
          });
        }
        await doctorHome(page, lang).click();
      }
    });
  }

test("patient context and an unsaved clinical note survive home navigation", async ({
  page,
}) => {
  await doctor(page, { visit: designVisit });
  const nav = page.locator(".doctor-app-cards");
  await nav
    .getByRole("button", { name: "Clinical workspace", exact: true })
    .click();
  await page
    .locator('.clinical-room-list [data-visit-id="design-visit"]')
    .click();
  await page
    .getByRole("button", { name: "Clinical note", exact: true })
    .click();
  const history = page.locator('.clinical-note-form [name="history"]');
  await history.fill("Unsaved note retained");
  await expect(nav).toHaveCount(0);
  await doctorHome(page).click();
  await nav
    .getByRole("button", { name: "Clinical workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Clinical note", exact: true })
    .click();
  await expect(history).toHaveValue("Unsaved note retained");
});
for (const removed of ["patients", "appointments"])
  test("removed doctor " + removed + " link returns home", async ({ page }) => {
    const { reads, writes } = await doctor(page);
    await page.goto("/staff/" + removed);
    await expect(page).toHaveURL(/\/staff\/dashboard$/);
    await expect(page.locator(".doctor-app-cards button")).toHaveCount(3);
    await expect(
      page.locator(".doctor-patients,.doctor-appointments"),
    ).toHaveCount(0);
    expect(reads.some((path) => path === "/staff/appointments")).toBe(false);
    expect(writes).toHaveLength(0);
  });

test("removed doctor messages deep link returns home without chat requests", async ({
  page,
}) => {
  const { reads, writes } = await doctor(page);
  await page.goto("/staff/chat");
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await expect(
    page.getByRole("heading", {
      name: "Patient care, step by step",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".doctor-chat, .staff-home-workflow")).toHaveCount(
    0,
  );
  expect(reads.some((path) => /\/chat(?:\/|$)/.test(path))).toBe(false);
  expect(writes).toHaveLength(0);
});

const designVisit = {
  id: "design-visit",
  patientId: "child-1",
  patientName: "Synthetic child",
  arrivedAt: "2026-10-17T07:15:00Z",
  status: "in_room",
  chiefComplaint: "Routine follow-up",
  observations: { weight: { value: 14, unit: "kg" } },
  version: 1,
};

for (const width of [320, 768, 1487]) {
  test(`populated doctor home fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1058 });
    const patientName = "آدم أحمد محمد عبد الرحمن مصطفى محمود للاختبار";
    await doctor(page, {
      lang: "ar",
      patientName,
      permissions: [
        "patients.read",
        "clinical.read",
        "clinical.write",
        "appointments.manage",
        "visits.manage",
        "tasks.manage",
      ],
      dashboard: {
        counts: { waiting: 1, appointmentsToday: 2, completedToday: 1 },
        room: {
          patientName,
          patientId: "child-1",
          visitId: "design-visit",
          enteredAt: designVisit.arrivedAt,
        },
        queue: [
          { ...designVisit, patientName },
          {
            ...designVisit,
            id: "waiting-visit",
            status: "waiting",
            patientName,
          },
        ],
        tasks: [
          {
            id: "task-1",
            patientId: "child-1",
            patientName,
            visitId: "design-visit",
            title: "مراجعة نتيجة الفحص",
          },
        ],
      },
    });
    await expect(
      page.getByRole("heading", {
        name: "أوامر الطبيب التي تحتاج التنفيذ",
        exact: true,
      }),
    ).toHaveCount(0);
    for (const screen of ["الرئيسية"]) {
      await doctorHome(page, "ar").click();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: test.info().outputPath(`populated-${screen}-${width}.png`),
        fullPage: true,
      });
    }
  });
}

async function openDesignNote(page: Page, lang: "ar" | "en") {
  await page
    .getByRole("button", {
      name: lang === "ar" ? "متابعة الزيارة" : "Continue visit",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", {
      name: lang === "ar" ? "التوثيق السريري" : "Clinical note",
      exact: true,
    })
    .click();
  await expect(
    page.locator('.clinical-room-option[aria-pressed="true"]'),
  ).toHaveAttribute("data-visit-id", designVisit.id);
  await expect(page.locator(".clinical-overview-identity")).toHaveCount(0);
}

for (const lang of ["ar", "en"] as const) {
  test(`clinical ${lang} summary keeps visit facts and saves the actual draft fields`, async ({
    page,
  }) => {
    const { writes } = await doctor(page, { lang, visit: designVisit });
    await openDesignNote(page, lang);
    const summary = page.locator(".clinical-patient-summary");
    await expect(summary).toContainText(designVisit.chiefComplaint);
    await expect(summary).toContainText("14 kg");
    await expect(
      summary.getByRole("button", {
        name: lang === "ar" ? "تغيير الطفل" : "Change child",
        exact: true,
      }),
    ).toHaveCount(0);
    const form = page.locator(".clinical-note-form");
    const taskChoice = form.getByRole("checkbox", {
      name: lang === "ar" ? "طلب مهمة من المساعد" : "Request assistant task",
      exact: true,
    });
    await taskChoice.check();
    await expect(form.locator('[name="taskTitle"]')).toBeVisible();
    await taskChoice.uncheck();
    await expect(form.locator('[name="taskTitle"]')).toHaveCount(0);
    await form.locator('[name="history"]').fill("History retained");
    await form
      .locator('[name="examination"]')
      .fill("Normal synthetic examination");
    await form.locator('[name="diagnosis"]').fill("Synthetic diagnosis");
    await expect(form.locator('[name="diagnosis"]')).toHaveAttribute(
      "list",
      "praxisrx-diagnoses",
    );
    await form.locator('[name="instructions"]').fill("Synthetic instructions");
    await expect(
      form.locator('[data-note-field="history"] .clinical-note-count'),
    ).toContainText("16");
    await form
      .getByRole("button", {
        name: lang === "ar" ? "حفظ المسودة" : "Save draft",
        exact: true,
      })
      .click();
    await expect
      .poll(
        () => writes.filter((call) => call.path === "/staff/records").length,
      )
      .toBe(1);
    expect(
      writes.find((call) => call.path === "/staff/records")?.body,
    ).toMatchObject({
      patientId: "child-1",
      visitId: designVisit.id,
      kind: "note",
      body: {
        history: "History retained",
        examination: "Normal synthetic examination",
        diagnosis: "Synthetic diagnosis",
        instructions: "Synthetic instructions",
      },
    });
    await expect(form.locator('[name="history"]')).toHaveValue("");
    await expect(
      form.locator('[data-note-field="history"] .clinical-note-count'),
    ).toContainText("0");
  });
}

for (const width of [320, 768, 1487]) {
  test(`selected clinical design handles long patient names at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1058 });
    await doctor(page, {
      lang: "ar",
      visit: designVisit,
      patientName: "آدم أحمد محمد عبد الرحمن مصطفى محمود للاختبار",
    });
    await openDesignNote(page, "ar");
    const dimensions = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewport: innerWidth,
      outside: [...document.querySelectorAll("*")]
        .map((el) => ({
          tag: el.tagName,
          className: el.className,
          name: el.getAttribute("name"),
          scroll: el.scrollWidth,
          client: el.clientWidth,
          rect: el.getBoundingClientRect().toJSON(),
        }))
        .filter(
          (el) =>
            el.rect.width > 0 &&
            (el.rect.left < -1 ||
              el.rect.right > innerWidth + 1 ||
              el.scroll > el.client + 1),
        )
        .slice(0, 18),
    }));
    await page.screenshot({
      path: test.info().outputPath(`clinical-selected-${width}.png`),
      fullPage: true,
    });
    expect(
      dimensions.documentWidth,
      JSON.stringify(dimensions.outside),
    ).toBeLessThanOrEqual(dimensions.viewport);
    for (const field of await page
      .locator(".clinical-note-field input, .clinical-note-field textarea")
      .all())
      await expect(field).toBeVisible();
  });
}
