import { expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./registration-design-fixture";
import { openApplicationStates } from "./application-access-fixture";

/**
 * A signed-in doctor on the doctor home with every API read mocked; shared by
 * the desktop doctor specs and the touch device specs.
 */
export async function doctorFixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    permissions?: string[];
    visit?: Record<string, unknown>;
    patientName?: string;
    dashboard?: Record<string, unknown>;
    bookings?: Record<string, unknown>[];
    bookingCount?: number;
    pageSize?: number;
    messagesSummary?: { unread: number; awaiting: number };
  } = {},
) {
  const lang = options.lang || "en";
  const permissions = options.permissions || [
    "patients.read",
    "clinical.read",
    "clinical.write",
    "clinical.create",
    "appointments.manage",
    "visits.manage",
    "settings.manage",
  ];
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
  const bookingQueries: string[] = [];
  const queueQueries: string[] = [];
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname.replace("/api/v1", "");
    if (route.request().method() === "GET") reads.push(path);
    let data: any = [];
    let hasMore = false;
    const pageLimit = Math.min(
      Number(url.searchParams.get("limit") || 200),
      options.pageSize || 500,
    );
    const offset = Number(url.searchParams.get("offset") || 0);
    const pageRows = (rows: any[]) => {
      hasMore = offset + pageLimit < rows.length;
      return rows.slice(offset, offset + pageLimit);
    };
    if (route.request().method() !== "GET") {
      const body = route.request().postDataJSON();
      writes.push({ path, body });
      data = { ...body, id: "saved", version: 1 };
    } else if (path === "/setup") data = { required: false };
    else if (path === "/public/clinic")
      data = {
        clinic: {
          nameEn: "Synthetic clinic",
        },
        visitTypes: [
          {
            id: "exam",
            nameEn: "Examination",
            nameAr: "كشف جديد",
            enabled: true,
          },
        ],
        policies: [],
      };
    else if (path === "/staff/auth/me")
      data = {
        actor: {
          id: "doctor",
          name: "Synthetic doctor",
          portal: "staff",
          workspaceRole: "doctor",
          permissions,
          mustChangePassword: false,
        },
        csrf: "fixture",
      };
    else if (path === "/staff/dashboard") {
      data = options.dashboard || {
        counts: {
          waiting: 1,
          appointmentsToday: 1,
          completedToday: 0,
          inRoom: options.visit ? 1 : 0,
        },
        queue: [],
        room: options.visit
          ? {
              patientId: child.id,
              patientName: child.name,
              visitId: options.visit.id,
              enteredAt: options.visit.arrivedAt,
            }
          : null,
      };
      if (options.pageSize)
        data = { ...data, queue: pageRows(data.queue || []) };
    } else if (path === "/staff/reception/day") {
      queueQueries.push(url.search);
      const dashboard: any = options.dashboard || {
        queue: [],
        room: options.visit
          ? {
              ...options.visit,
              visitId: options.visit.id,
              patientName: child.name,
            }
          : null,
        counts: { waiting: 1, inRoom: options.visit ? 1 : 0 },
      };
      data = {
        day: dashboard.day || "2026-10-23",
        serverNow: dashboard.serverNow || new Date().toISOString(),
        nextDayAt: dashboard.nextDayAt || "2026-12-31T21:00:00Z",
        rows: pageRows(dashboard.queue || []),
        rooms: dashboard.rooms || (dashboard.room ? [dashboard.room] : []),
        counts: dashboard.counts || dashboard,
      };
    } else if (path === "/staff/patients") data = [child];
    else if (path === "/staff/patients/child-1") data = child;
    else if (path === "/staff/application-access")
      data = openApplicationStates(permissions);
    else if (path === "/staff/messages/summary")
      data = options.messagesSummary || { unread: 0, awaiting: 0 };
    else if (path === "/staff/clinical-master-data")
      data = {
        version: 1,
        value: {
          examinationFields: [
            {
              id: "general",
              nameAr: "الحالة العامة",
              nameEn: "General condition",
              type: "textarea",
              enabled: true,
              required: true,
              options: [],
            },
          ],
        },
      };
    else if (path === "/staff/visits")
      data = options.visit ? [options.visit] : [];
    else if (path === "/staff/patient-visit-history")
      data = {
        items: options.visit ? [{ ...options.visit, kind: "visit" }] : [],
      };
    else if (
      options.visit &&
      path === `/staff/visits/${options.visit.id}/timeline`
    )
      data = [
        {
          id: "arrival",
          action: "visit.arrive",
          occurredAt: options.visit.arrivedAt,
          snapshotAvailable: true,
          details: options.visit,
        },
      ];
    else if (path === "/staff/records")
      data = writes
        .filter((call) => call.path === "/staff/records")
        .map((call) => ({ ...call.body, id: "saved", version: 1 }));
    else if (path === "/staff/appointments") {
      bookingQueries.push(url.search);
      data =
        url.searchParams.get("countsOnly") === "true"
          ? {
              scheduled:
                options.bookingCount ??
                (options.bookings || [appointment]).length,
            }
          : pageRows(options.bookings || [appointment]);
    }
    await route.fulfill({
      json: { data },
      headers: {
        "X-Has-More": String(hasMore),
        "X-Page-Limit": String(pageLimit),
      },
    });
  });
  await page.goto("/staff/dashboard");
  await expect(
    page.getByRole("navigation", {
      name: lang === "ar" ? "تطبيقات الطبيب" : "Doctor Applications",
    }),
  ).toBeVisible({ timeout: 15000 });
  return { writes, child, reads, bookingQueries, queueQueries };
}

/** A visit already in the room, with a complaint and one measurement. */
export const designVisit = {
  id: "design-visit",
  patientId: "child-1",
  patientName: "Synthetic child",
  arrivedAt: "2026-10-17T07:15:00Z",
  status: "in_room",
  chiefComplaint: "Routine follow-up",
  observations: { weight: { value: 14, unit: "kg" } },
  version: 1,
};
