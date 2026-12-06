import type { Page } from "@playwright/test";
import type { BookingTestResult } from "../src/reception/reception-model";
import { allAllowedHolidayAvailability } from "./helpers/holiday-availability-fixture";
export async function bookingRequestFixture(
  page: Page,
  options: {
    guardian?: boolean;
    arabic?: boolean;
    occupied?: boolean;
    expired?: boolean;
    legacy?: boolean;
    reviewOnly?: boolean;
    stale?: boolean;
    failure?: string;
    uncertain?: boolean;
    cancelAfterUncertain?: boolean;
    expireDuringApproval?: boolean;
    now?: string;
    testResults?: BookingTestResult[];
    /** Guardian booking rules; unset keeps the form's pre-rules behavior. */
    rules?: Record<string, unknown>;
    schedule?: {
      weeklyHours: { day: number; opens: string; closes: string }[];
    };
  } = {},
) {
  await page.clock.install({
    time: new Date(options.now ?? "2030-01-14T06:00:00Z"),
  });
  await page.addInitScript((ar) => {
    localStorage.setItem("praxisrx-language", ar ? "ar" : "en");
    localStorage.setItem("praxisrx-theme", "light");
  }, !!options.arabic);
  const child = {
    id: "child",
    name: "نورا محمد",
    dob: "2023-05-02",
    gender: "female",
    verified: true,
    version: 1,
  };
  let booking: any = {
    id: "request",
    patientId: "child",
    patientName: child.name,
    guardianId: "guardian",
    guardianName: "محمد أحمد",
    startAt: options.expired ? "2030-01-13T09:00:00Z" : "2030-01-14T09:00:00Z",
    dayOnly: !!options.guardian,
    visitType: "consult",
    priority: "normal",
    chiefComplaint: "Cough for two days",
    notes: "Parent's original note",
    status: "pending",
    effectiveStatus:
      options.expired && options.guardian ? "expired" : "pending",
    version: 1,
    createdAt: "2030-01-13T07:00:00Z",
    testResults: options.testResults,
  };
  const appointment = {
    id: "legacy",
    patientId: child.id,
    patientName: child.name,
    startAt: "2030-01-14T11:00:00Z",
    endAt: "2030-01-14T11:20:00Z",
    bookingDay: "2030-01-14",
    bookingOrder: 2,
    visitType: "consult",
    priority: "normal",
    status: "scheduled",
    source: "guardian",
    priceMinor: 15000,
    version: 1,
    chiefComplaint: options.testResults ? booking.chiefComplaint : undefined,
    guardianRequestNotes: options.testResults ? booking.notes : undefined,
    notes: options.testResults ? "Reception notes" : undefined,
    testResults: options.testResults,
  };
  const posts: { path: string; body: any; key: string }[] = [];
  const reads: string[] = [];
  let slotsRead = 0,
    failed = false;
  const receipts = new Map<string, any>();
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.replace("/api/v1", "");
    let data: any = [];
    if (req.method() === "GET" && path.endsWith("/application-access")) {
      return route.fulfill({
        json: {
          data: [
            "patients",
            "guardians",
            "appointments",
            "clinical",
            "results",
            "documents",
            "payments",
            "charges",
            "refunds",
            "attachments",
          ].map((id) => ({
            id,
            closed: false,
            version: 1,
            canClose: false,
            canOpen: false,
          })),
        },
      });
    }
    if (req.method() === "GET") reads.push(path + url.search);
    if (req.method() !== "GET") {
      const body = req.postDataJSON();
      posts.push({ path, body, key: req.headers()["idempotency-key"] });
      const key = req.headers()["idempotency-key"];
      if (receipts.has(key))
        return route.fulfill({ json: { data: receipts.get(key) } });
      if (options.uncertain && !failed) {
        failed = true;
        booking = {
          ...booking,
          status: "approved",
          effectiveStatus: "approved",
          version: 2,
          appointmentId: "confirmed",
          appointmentStatus: "scheduled",
          appointmentStartAt: booking.startAt,
        };
        const historical = {
          request: { ...booking },
          appointment: {
            ...appointment,
            id: "confirmed",
            startAt: booking.startAt,
            status: "scheduled",
          },
          outcome: "approved",
        };
        receipts.set(key, historical);
        if (options.cancelAfterUncertain)
          booking = { ...booking, appointmentStatus: "cancelled" };
        return route.abort("failed");
      }
      if (options.failure && path.endsWith("/approve"))
        return route.fulfill({
          status: options.failure === "binding" ? 404 : 403,
          json: {
            error: {
              code:
                options.failure === "binding"
                  ? "not_found"
                  : "policy_acknowledgement_required",
              message: "Current original guardian authority is unavailable",
            },
          },
        });
      if (options.stale && path.endsWith("/approve") && !failed) {
        failed = true;
        booking = { ...booking, version: 2, notes: "Server updated note" };
        return route.fulfill({
          status: 409,
          json: {
            error: { code: "conflict", message: "Review changed request" },
          },
        });
      }
      if (path === "/guardian/booking-requests") {
        booking = {
          ...booking,
          ...body,
          status: "pending",
          effectiveStatus: "pending",
        };
        data = booking;
      } else if (
        path === "/guardian/booking-requests/request" &&
        req.method() === "PATCH"
      ) {
        const files = new Map<
          string,
          NonNullable<BookingTestResult["attachments"]>[number]
        >(
          (booking.testResults as BookingTestResult[] | undefined)
            ?.flatMap((entry) => entry.attachments ?? [])
            .map((file) => [file.id, file]),
        );
        booking = {
          ...booking,
          ...body,
          startAt: `${body.day}T09:00:00Z`,
          version: booking.version + 1,
          testResults: body.testResults.map(
            (entry: BookingTestResult & { attachmentIds: string[] }) => ({
              ...entry,
              attachments: entry.attachmentIds.map((id) => files.get(id)),
            }),
          ),
        };
        data = booking;
      } else if (path.endsWith("/approve")) {
        if (
          (options.expired && options.guardian) ||
          options.expireDuringApproval
        ) {
          booking = {
            ...booking,
            status: "expired",
            effectiveStatus: "expired",
            version: 2,
          };
          data = { request: booking, appointment: null, outcome: "expired" };
        } else if (options.occupied && !body.startAt)
          return route.fulfill({
            status: 409,
            json: {
              error: {
                code: "slot_unavailable",
                message: "Selected time unavailable",
              },
            },
          });
        else {
          booking = {
            ...booking,
            status: "approved",
            effectiveStatus: "approved",
            version: booking.version + 1,
            appointmentId: "confirmed",
            appointmentStatus: "scheduled",
            appointmentStartAt: body.startAt || booking.startAt,
          };
          data = {
            request: booking,
            appointment: {
              ...appointment,
              id: "confirmed",
              startAt: booking.appointmentStartAt,
            },
            outcome: "approved",
          };
        }
      } else if (
        path.includes("/booking-requests/") &&
        (path.endsWith("/reject") || path.endsWith("/cancel"))
      ) {
        const status = path.endsWith("/reject") ? "rejected" : "cancelled";
        booking = {
          ...booking,
          status,
          effectiveStatus: status,
          reason: body.reason,
          version: booking.version + 1,
        };
        data = { request: booking, appointment: null, outcome: status };
      } else if (path.endsWith("/legacy/cancel")) {
        appointment.status = "cancelled";
        appointment.version++;
        data = appointment;
      } else
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "booking_review_required",
              message: "Reception approval required",
            },
          },
        });
    } else if (path.endsWith("/holidays/availability"))
      data = allAllowedHolidayAvailability(url, "2030-01-14");
    else if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        guardianPortalEnabled: true,
        clinic: {
          nameAr: "عيادة الاختبار للأطفال",
          nameEn: "Synthetic clinic",
        },
        schedule: options.schedule ?? {},
        policies: [],
        visitTypes: [
          {
            id: "consult",
            nameAr: "كشف",
            nameEn: "Consultation",
            durationMinutes: 20,
            priceMinor: 15000,
            enabled: true,
          },
        ],
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: options.guardian ? "guardian" : "reviewer",
          portal: options.guardian ? "guardian" : "staff",
          workspaceRole: options.guardian ? undefined : "assistant",
          name: "موظف الاختبار",
          permissions: options.guardian
            ? []
            : options.reviewOnly
              ? ["appointments.review"]
              : ["appointments.review", "appointments.manage"],
          mustChangePassword: false,
        },
        csrf: "synthetic-csrf",
        policiesAcknowledged: true,
      };
    else if (path === "/guardian/booking-rules") data = options.rules ?? [];
    else if (path === "/guardian/children")
      data = { patients: [child], requests: [], patientsHasMore: false };
    else if (path.endsWith("/booking-requests/request")) data = booking;
    else if (
      path === "/guardian/booking-requests" &&
      url.searchParams.get("status") === "history"
    ) {
      const requests = [booking].filter(
        (row) => row.effectiveStatus !== "pending",
      );
      data = { requests, total: requests.length };
    } else if (path.endsWith("/booking-requests"))
      data = [booking].filter(
        (r) =>
          !url.searchParams.get("status") ||
          url.searchParams.get("status") === "all" ||
          url.searchParams.get("status") === r.effectiveStatus,
      );
    else if (path.endsWith("/appointments/slots")) {
      slotsRead++;
      data = options.expired
        ? []
        : [
            {
              startAt: options.occupied
                ? "2030-01-14T10:00:00Z"
                : "2030-01-14T09:00:00Z",
              endAt: "2030-01-14T10:20:00Z",
              priceMinor: 15000,
            },
          ];
    } else if (path.endsWith("/appointments"))
      data = options.legacy
        ? [appointment]
        : booking.appointmentId
          ? [
              {
                ...appointment,
                id: booking.appointmentId,
                startAt: booking.appointmentStartAt,
                status: booking.appointmentStatus,
              },
            ]
          : [];
    else if (path.endsWith("/reception/day"))
      data = {
        day: "2030-01-14",
        serverNow: "2030-01-14T06:00:00Z",
        nextDayAt: "2030-01-14T22:00:00Z",
        rows: [],
        counts: {
          expected: 0,
          waiting: 0,
          inRoom: 0,
          postConsultation: 0,
          previous: 0,
        },
        room: null,
        hasMore: false,
      };
    else if (path.endsWith("/reception/preferences"))
      data = {
        version: 0,
        layout: "appointments",
        queueShare: 55,
        density: "comfortable",
        columns: ["name"],
        views: [],
      };
    else if (path.endsWith("/workflow-settings"))
      data = {
        schedule: {
          visitTypes: [
            {
              id: "consult",
              nameAr: "كشف",
              nameEn: "Consultation",
              enabled: true,
              priceMinor: 15000,
            },
          ],
        },
        vitals: { fields: [] },
      };
    await route.fulfill({
      json: { data },
      headers: {
        "X-Has-More": "false",
        "X-Page-Limit": "25",
        "X-Page-Offset": "0",
      },
    });
  });
  await page.goto(
    options.guardian ? "/guardian/appointments" : "/staff/booking-review",
  );
  return { posts, reads, slotReads: () => slotsRead, current: () => booking };
}
