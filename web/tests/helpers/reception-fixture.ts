import { expect, type Page, type WebSocketRoute } from "@playwright/test";
import { openApplicationStates } from "./application-access-fixture";
import { allAllowedHolidayAvailability } from "./holiday-availability-fixture";
import { defaultRegistrationSources } from "../../src/registration/registration-sources-model";
import { defaultPaymentMethods } from "../../src/finance/payment-methods-model";
export const defaultIntakeSettings = {
  fields: [
    {
      key: "chiefComplaint",
      nameAr: "الشكوى الرئيسية",
      nameEn: "Chief complaint",
      unit: "",
      required: true,
    },
    {
      key: "weight",
      nameAr: "الوزن",
      nameEn: "Weight",
      unit: "kg",
      required: true,
    },
    {
      key: "temperature",
      nameAr: "درجة الحرارة",
      nameEn: "Temperature",
      unit: "°C",
      required: true,
    },
    {
      key: "height",
      nameAr: "الطول",
      nameEn: "Height",
      unit: "cm",
      required: false,
    },
  ],
  visitTypes: [{ id: "exam", requiredFields: [] }],
};

export async function openReceptionFilters(
  page: Page,
  panel: "queue" | "appointments",
  lang = "en",
) {
  const toggle = page
    .locator(
      panel === "queue" ? ".reception-queue-panel" : ".reception-booking-panel",
    )
    .getByRole("button", {
      name: lang === "ar" ? "تصفية" : "Filters",
      exact: true,
    });
  if ((await toggle.getAttribute("aria-expanded")) === "false")
    await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

export async function receptionFixture(
  page: Page,
  {
    permissions,
    lang = "en",
    theme = "light",
    path = "/staff/reception",
    role = "assistant",
    portal = "staff",
    prepareDay,
    paginateDay = false,
    applicationScopes,
    appointmentRows,
    workflowMode,
    messagesSummary,
  }: {
    permissions: string[];
    lang?: string;
    theme?: string;
    path?: string;
    role?: string;
    portal?: string;
    prepareDay?: (day: any) => any;
    paginateDay?: boolean;
    applicationScopes?: Record<string, Record<string, number>>;
    appointmentRows?: any[];
    workflowMode?: "separate" | "combined";
    messagesSummary?: { unread: number; awaiting: number };
  },
) {
  await page.addInitScript(
    ({ lang, theme }) => {
      localStorage.setItem("praxisrx-language", lang);
      localStorage.setItem("praxisrx-theme", theme);
    },
    { lang, theme },
  );
  let socket: WebSocketRoute | undefined;
  let connectionCount = 0;
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
    connectionCount++;
  });
  const requests: string[] = [],
    mutations: {
      path: string;
      method: string;
      body: any;
      key: string | undefined;
    }[] = [];
  let day: any = {
    day: "2026-10-13",
    serverNow: "2026-10-13T09:00:00Z",
    nextDayAt: "2026-10-13T21:00:00Z",
    rows: [
      {
        id: "appointment:a1",
        kind: "visit",
        patientId: "p1",
        canonicalPatientId: "p1",
        patientName: "Little Nour",
        dob: "2023-05-01",
        appointmentId: "a1",
        visitId: "v1",
        version: 1,
        status: "waiting",
        slotAt: "2026-10-13T09:00:00Z",
        arrivedAt: "2026-10-13T08:50:00Z",
        operatingDay: "2026-10-13",
        queueOrder: 1,
        visitType: "exam",
        priority: "normal",
        source: "staff",
        notes: "",
      },
    ],
    counts: {
      expected: 0,
      waiting: 1,
      inRoom: 0,
      postConsultation: 0,
      previous: 0,
    },
    room: null,
    hasMore: false,
  };
  let prefs = {
    version: 0,
    layout: "split",
    queueShare: 55,
    density: "comfortable",
    columns: [
      "name",
      "status",
      "slot",
      "arrival",
      "visitType",
      "priority",
      "source",
    ],
    views: [],
  };
  let conflict = false;
  let appointmentHasMore = false;
  let messageSummary = messagesSummary
    ? { ...messagesSummary }
    : { unread: 0, awaiting: 0 };
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    requests.push(path + url.search);
    if (req.method() !== "GET")
      mutations.push({
        path,
        method: req.method(),
        body: req.postDataJSON(),
        key: req.headers()["idempotency-key"],
      });
    let data: any = [];
    if (path.endsWith("/holidays/availability"))
      data = allAllowedHolidayAvailability(url, day.day);
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    else if (path.endsWith("/staff/drafts/key"))
      data = {
        version: 1,
        userId: "reception-1",
        keyId: "abcdefghijklmnop",
        key: Buffer.alloc(32, 7).toString("base64url"),
      };
    else if (path.endsWith("/registration-sources"))
      data = { value: defaultRegistrationSources(), version: 0 };
    else if (path.endsWith("/payment-methods"))
      data = { value: defaultPaymentMethods(), version: 0 };
    else if (path.endsWith("/setup"))
      data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: {
          nameEn: "Little Steps Clinic",
          nameAr: "عيادة الخطوات الصغيرة",
        },
        visitTypes: [
          { id: "exam", nameEn: "Examination", nameAr: "كشف", enabled: true },
        ],
        policies: [],
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "reception-1",
          name: "Reception colleague",
          portal,
          workspaceRole: role,
          ...(workflowMode ? { workflowMode } : {}),
          permissions,
          mustChangePassword: false,
          ...(applicationScopes
            ? { applicationScopesConfigured: true, applicationScopes }
            : {}),
        },
        csrf: "fixture",
      };
    else if (path.endsWith("/reception/day")) {
      const offset = Number(url.searchParams.get("offset") || 0);
      const limit = Number(url.searchParams.get("limit") || 200);
      data = paginateDay
        ? {
            ...day,
            rows: day.rows.slice(offset, offset + limit),
            hasMore: offset + limit < day.rows.length,
          }
        : day;
    } else if (path.endsWith("/reception/intake-settings"))
      data = defaultIntakeSettings;
    else if (path.endsWith("/staff/growth-standards"))
      data = {
        value: {
          defaultReference: "who",
          defaultMetric: "weight",
          references: [],
        },
        version: 0,
      };
    else if (path.endsWith("/reception/booking-position"))
      data = {
        day: url.searchParams.get("day") || day.day,
        nextBookingOrder: 3,
      };
    else if (path.endsWith("/reception/slots"))
      data = [
        {
          startAt: `${day.day}T09:00:00Z`,
          priceMinor: 2500,
          visitType: "exam",
          priority: "normal",
        },
      ];
    else if (path.endsWith("/reception/preferences")) {
      if (req.method() === "PUT") {
        if (conflict) {
          await route.fulfill({
            status: 409,
            json: {
              error: {
                code: "conflict",
                message: "Preferences changed. Your view is retained.",
              },
            },
          });
          return;
        }
        prefs = { ...req.postDataJSON(), version: prefs.version + 1 };
      }
      data = prefs;
    } else if (path.endsWith("/appointments"))
      data =
        url.searchParams.get("countsOnly") === "true"
          ? { scheduled: 1, cancelled: 0 }
          : appointmentRows || [
              {
                id: "a2",
                patientId: "p2",
                patientName: "Little Adam",
                startAt: "2026-10-14T09:00:00Z",
                status: "confirmed",
                visitType: "exam",
                version: 1,
              },
            ];
    else if (path.endsWith("/dashboard"))
      data = { queue: [], room: null, counts: {} };
    else if (path.endsWith("/register")) data = null;
    else if (path.endsWith("/preparation")) data = { visit: day.rows[0] };
    else if (path.endsWith("/financial-summary")) data = {};
    else if (path.endsWith("/staff/messages/summary")) data = messageSummary;
    await route.fulfill({
      json: { data },
      headers: {
        "X-Has-More": String(
          path.endsWith("/appointments")
            ? appointmentHasMore
            : path.endsWith("/reception/day") && data.hasMore,
        ),
        "X-Page-Limit": paginateDay
          ? url.searchParams.get("limit") || "200"
          : "200",
      },
    });
  });
  if (prepareDay) day = prepareDay(day);
  await page.goto(path);
  await expect(page.locator("#startup-screen")).toHaveCount(0, { timeout: 15000 });
  await expect(page.locator("main")).toBeVisible();
  return {
    requests,
    mutations,
    setAppointmentHasMore: (value: boolean) => {
      appointmentHasMore = value;
    },
    pushEvent: (action: string) =>
      socket?.send(JSON.stringify({ action, resource: "queue" })),
    connectionCount: () => connectionCount,
    disconnect: () =>
      socket?.close({ code: 1012, reason: "Synthetic restart" }),
    setDay: (value: any) => {
      day = value;
    },
    setMessagesSummary: (value: { unread: number; awaiting: number }) => {
      messageSummary = value;
    },
    day: () => day,
    preferences: () => structuredClone(prefs),
    setPreferences: (value: any) => {
      prefs = value;
    },
    setConflict: (value: boolean) => {
      conflict = value;
    },
  };
}
