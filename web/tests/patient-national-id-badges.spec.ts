import { expect, test, type Page, type Locator } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
const nationalId = "32305010112347";
const patient = {
  id: "national-patient",
  patientNumber: "2046",
  name: "Nour Synthetic",
  dob: "2023-05-01",
  gender: "female",
  phone: "01011111111",
  address: "Synthetic address",
  nationalId,
  version: 1,
};
const withoutId = {
  ...patient,
  id: "no-national-id",
  patientNumber: "2047",
  name: "No ID Synthetic",
  nationalId: "",
};

async function setup(
  page: Page,
  lang: "ar" | "en",
  role = "assistant",
  portal = "staff",
  path = "/staff/reception",
  permissions = ["*"],
) {
  await page.setViewportSize({ width: 390, height: 1000 });
  await serveRegistrationBuild(page);
  const f = await receptionFixture(page, {
    lang,
    role,
    portal,
    path,
    permissions,
  });
  await page.route(/\/api\/v1\/staff\/patients(?:\?.*)?$/, (route) =>
    route.fulfill({ json: { data: [patient, withoutId] } }),
  );
  await page.route("**/api/v1/staff/patients/" + patient.id, (route) =>
    route.fulfill({ json: { data: patient } }),
  );
  await page.route("**/api/v1/guardian/children**", (route) =>
    route.fulfill({
      json: { data: { patients: [patient, withoutId], requests: [] } },
    }),
  );
  const visit = {
    ...f.day().rows[0],
    id: "national-visit",
    visitId: "national-visit",
    patientId: patient.id,
    patientNumber: patient.patientNumber,
    canonicalPatientId: patient.id,
    patientName: patient.name,
    nationalId,
    status: "in_room",
    patientDob: patient.dob,
  };
  f.setDay({ ...f.day(), rows: [{ ...visit, status: "waiting" }], room: null });
  await page.route("**/api/v1/staff/visits?**", (route) =>
    route.fulfill({ json: { data: [visit] } }),
  );
  await page.route("**/api/v1/staff/dashboard**", (route) =>
    route.fulfill({
      json: {
        data: {
          queue: [{ ...visit, status: "waiting" }],
          room: visit,
        },
      },
    }),
  );
  await page.route(/\/api\/v1\/(staff|guardian)\/appointments\?/, (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "national-booking",
            patientId: patient.id,
            canonicalPatientId: patient.id,
            patientNumber: patient.patientNumber,
            patientName: patient.name,
            nationalId,
            dob: patient.dob,
            bookingDay: f.day().day,
            bookingOrder: 1,
            status: "scheduled",
            visitType: "exam",
            priority: "normal",
            source: "staff",
            version: 1,
          },
        ],
      },
    }),
  );
  await page.reload();
  return f;
}

async function checkBadge(
  scope: Locator,
  lang: "ar" | "en",
  showNameIcon = true,
) {
  const nameIcon = scope.locator(".patient-name-icon");
  await expect(nameIcon).toHaveCount(showNameIcon ? 1 : 0);
  if (showNameIcon) {
    await expect(nameIcon).toBeVisible();
    await expect(nameIcon).toHaveAttribute("aria-hidden", "true");
    await expect(nameIcon.locator("svg")).toHaveClass(/lucide-user-round/);
    const iconBox = (await nameIcon.boundingBox())!;
    expect(Math.abs(iconBox.width - iconBox.height)).toBeLessThanOrEqual(1);
  }
  const badge = scope.locator(".patient-national-id-badge");
  await expect(badge).toHaveCount(1);
  const strip = scope.locator(".reception-badge-strip");
  if (await strip.count()) {
    for (let i = 0; i < 4 && !(await badge.isVisible()); i++) {
      await strip
        .getByRole("button", {
          name:
            lang === "ar"
              ? "إظهار الشارات جهة اليسار"
              : "Show Badges to the Right",
        })
        .click();
    }
  }
  await expect(badge).toBeVisible();
  await expect(badge).toHaveText(nationalId);
  await expect(badge).toHaveAttribute(
    "data-tooltip",
    `${lang === "ar" ? "الرقم القومى" : "National ID"}: ${nationalId}`,
  );
  await expect(badge.locator("bdi")).toHaveText(nationalId);
  await expect(badge.locator("bdi")).toHaveAttribute("dir", "ltr");
  await expect(badge.locator("svg")).toHaveCount(1);
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} national ID stays off queue and booking rows and accompanies search and registration`, async ({
    page,
  }) => {
    await setup(page, lang);
    const queue = page.locator(".reception-queue-panel");
    await expect(queue.locator("tbody tr").first()).toContainText(patient.name);
    await expect(queue.locator(".patient-national-id-badge")).toHaveCount(0);
    await expect(
      page.locator(".reception-booking-panel tbody tr").first(),
    ).toContainText(patient.name);
    await expect(
      page.locator(".reception-booking-panel .patient-national-id-badge"),
    ).toHaveCount(0);
    await page.locator(".reception-queue-panel").screenshot({
      path: test.info().outputPath(`national-id-queue-${lang}-390.png`),
    });
    const search = page
      .locator(".reception-patient-search")
      .getByRole("combobox");
    await search.fill("Nour");
    const option = page.getByRole("option").filter({ hasText: patient.name });
    await checkBadge(option, lang);
    const line = option.locator(
      ".patient-search-result-name .patient-name-label",
    );
    const person = (await line.locator(".patient-name-icon").boundingBox())!;
    const text = (await line.locator(".patient-name-text").boundingBox())!;
    if (lang === "ar")
      expect(person.x).toBeGreaterThanOrEqual(text.x + text.width);
    else expect(person.x + person.width).toBeLessThanOrEqual(text.x);
    await page.getByRole("listbox").screenshot({
      path: test.info().outputPath(`national-id-search-${lang}-390.png`),
    });
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.getByRole("listbox").screenshot({
      path: test.info().outputPath(`patient-person-search-${lang}-1280.png`),
    });
    await page.setViewportSize({ width: 390, height: 1000 });
    await expect(
      page
        .getByRole("option")
        .filter({ hasText: withoutId.name })
        .locator(".patient-national-id-badge"),
    ).toHaveCount(0);
    await option.click();
    const dialog = page.getByRole("dialog");
    await checkBadge(dialog.locator(".reception-registration-identity"), lang);
    await expect(dialog.locator(".patient-national-id-badge")).toBeVisible();
    await dialog.screenshot({
      path: test.info().outputPath(`national-id-registration-${lang}-390.png`),
    });
    await expect(page.locator("body")).not.toContainText("undefined");
  });

  test(`${lang} national ID badges stay off the patient directory and profile`, async ({
    page,
  }) => {
    await setup(page, lang, "assistant", "staff", "/staff/patients");
    const entry = page
      .locator(".patient-directory tbody tr")
      .filter({ hasText: patient.name });
    await expect(
      page.locator(".patient-directory .patient-national-id-badge"),
    ).toHaveCount(0);
    await expect(
      page
        .locator(".patient-directory tbody tr")
        .filter({ hasText: withoutId.name })
        .locator(".patient-national-id-badge"),
    ).toHaveCount(0);
    await entry.click();
    const profileBadge = page.locator(
      ".patient-profile .patient-national-id-badge",
    );
    await expect(profileBadge).toHaveCount(0);
    await expect(page.locator(".patient-profile-summary")).toContainText(
      nationalId,
    );
  });

  test(`${lang} doctor home omits national IDs like the reception home previews`, async ({
    page,
  }) => {
    await setup(page, lang, "doctor", "staff", "/staff/dashboard");
    await expect(
      page.locator(
        ".doctor-home-room-row .patient-national-id-badge, .doctor-home-waiting-row .patient-national-id-badge",
      ),
    ).toHaveCount(0);
  });

  test(`${lang} national ID stays off all reception and doctor home previews`, async ({
    page,
  }) => {
    const f = await setup(page, lang, "assistant", "staff", "/staff/dashboard");
    const waiting = page.locator(".reception-home-waiting tbody tr").first();
    await expect(waiting).toContainText(patient.name);
    await expect(waiting.locator(".patient-name-icon")).toHaveCount(0);
    await expect(waiting.locator(".patient-national-id-badge")).toHaveCount(0);
    f.setDay({ ...f.day(), room: { ...f.day().rows[0], status: "in_room" } });
    await page.reload();
    await expect(
      page.locator(".reception-home-room .patient-national-id-badge"),
    ).toHaveCount(0);
    await page.route("**/api/v1/staff/auth/me", (route) =>
      route.fulfill({
        json: {
          data: {
            actor: {
              id: "s1",
              name: "Synthetic doctor",
              portal: "staff",
              workspaceRole: "doctor",
              permissions: ["*"],
            },
            csrf: "fixture",
          },
        },
      }),
    );
    await page.reload();
    await expect(
      page.locator(
        ".doctor-home-room-row .patient-national-id-badge, .doctor-home-waiting-row .patient-national-id-badge",
      ),
    ).toHaveCount(0);
  });

  test(`${lang} room identity retains national ID while clinical summary omits its duplicate header`, async ({
    page,
  }) => {
    await setup(page, lang, "doctor", "staff", "/staff/clinical");
    const room = page
      .locator(".clinical-room-option")
      .filter({ hasText: patient.name });
    await checkBadge(room, lang);
    await room.click();
    await expect(room).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".clinical-overview-identity")).toHaveCount(0);
    await expect(
      page.locator(".clinical-patient-summary .clinical-allergies"),
    ).toBeVisible();
    if (lang === "ar")
      await page.screenshot({
        path: test.info().outputPath("patient-person-clinical.png"),
        fullPage: true,
      });
  });

  test(`${lang} reception patient file omits the removed identity banner`, async ({
    page,
  }) => {
    await setup(page, lang, "assistant", "staff", "/staff/patient-file");
    const search = page.locator(".patient-file-search").getByRole("combobox");
    await search.fill("Nour");
    await page.getByRole("option").filter({ hasText: patient.name }).click();
    await expect(page.locator(".patient-file-header")).toHaveCount(0);
    await expect(search).toHaveValue(patient.name);
  });

  test(`${lang} guardian sees registered national IDs on linked children only`, async ({
    page,
  }) => {
    await setup(page, lang, "guardian", "guardian", "/guardian");
    // Home summary cards leave the national ID to the Patients page.
    await expect(
      page.locator(".guardian-child-card").filter({ hasText: patient.name }),
    ).toBeVisible();
    await expect(
      page.locator(".guardian-child-card .patient-national-id-badge"),
    ).toHaveCount(0);
    if (lang === "ar")
      await page.screenshot({
        path: test.info().outputPath("patient-person-guardian.png"),
        fullPage: true,
      });
    await page.goto("/guardian/children");
    await checkBadge(
      page.locator("tbody tr").filter({ hasText: patient.name }),
      lang,
    );
    await page.goto("/guardian/appointments");
    // Confirmed bookings, pending requests and request history show the
    // patient name without the national ID badge.
    await expect(
      page.locator(
        ".guardian-confirmed-list .patient-national-id-badge, .guardian-booking-request-list .patient-national-id-badge",
      ),
    ).toHaveCount(0);
    const picker = page.locator(".patient-picker");
    await picker.locator("select").selectOption(patient.id);
    // The booking form shows only the picker: no name icon, no summary card,
    // and the ID stays in the table.
    await expect(
      picker.locator(".patient-picker-selection > .patient-name-icon"),
    ).toHaveCount(0);
    await expect(page.locator(".guardian-patient-summary")).toHaveCount(0);
    await expect(picker.locator(".patient-national-id-badge")).toHaveCount(0);
  });

  test(`${lang} operational accounts without patient read never display a national ID badge`, async ({
    page,
  }) => {
    await setup(page, lang, "assistant", "staff", "/staff/reception", [
      "queue.read",
      "appointments.manage",
    ]);
    await expect(page.locator(".reception-queue-panel tbody tr")).toHaveCount(
      1,
    );
    await expect(
      page.locator(".reception-queue-panel tbody tr .patient-name-icon"),
    ).toHaveCount(1);
    await expect(page.locator(".patient-national-id-badge")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(nationalId);
  });
}
