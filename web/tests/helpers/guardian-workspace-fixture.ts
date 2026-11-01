import type { Page } from "@playwright/test";
import { serveRegistrationBuild } from "./registration-design-fixture";
export const child = {
  id: "synthetic-child",
  name: "Synthetic Child",
  dob: "2023-05-02",
  gender: "female",
  phone: "+201000000001",
  address: "Synthetic address",
  relationship: "parent",
  version: 1,
};
export const request = {
  id: "synthetic-request",
  name: "Pending Child",
  dob: "2024-02-02",
  gender: "male",
  relationship: "parent",
  status: "pending",
};

export async function guardianWorkspaceFixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    path?: string;
    authenticated?: boolean;
    empty?: boolean;
    childrenError?: boolean;
    more?: boolean;
    twoChildren?: boolean;
    mustChangePassword?: boolean;
    policiesAcknowledged?: boolean;
  } = {},
) {
  await serveRegistrationBuild(page);
  // At this UTC time the clinic's Cairo calendar is already October 12.
  await page.clock.install({ time: new Date("2026-10-11T22:00:00Z") });
  await page.addInitScript((lang) => {
    localStorage.setItem("praxisrx-language", lang);
    localStorage.setItem("praxisrx-theme", "light");
  }, options.lang || "en");
  const appointments = [
    {
      id: "today-appointment",
      patientId: child.id,
      patientName: child.name,
      startAt: "2026-10-12T10:00:00Z",
      endAt: "2026-10-12T10:20:00Z",
      visitType: "consultation",
      priority: "normal",
      status: "scheduled",
      priceMinor: 20000,
      version: 1,
    },
  ];
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/v1", "");
    let data: unknown;
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic") {
      data = {
        guardianPortalEnabled: true,
        clinic: {
          nameAr: "عيادة اصطناعية للأطفال",
          nameEn: "Synthetic children's clinic",
          specialtyAr: "طب الأطفال",
          specialtyEn: "Pediatrics",
          phone: "+201000000001",
          address: "Synthetic street",
        },
        schedule: {},
        policies: [],
        visitTypes: [
          {
            id: "consultation",
            nameAr: "كشف",
            nameEn: "Consultation",
            enabled: true,
            priceMinor: 20000,
          },
        ],
      };
    } else if (path.endsWith("/application-access")) {
      data = [
        "patients",
        "guardians",
        "appointments",
        "clinical",
        "results",
        "documents",
        "payments",
        "charges",
        "refunds",
        "chat",
        "attachments",
      ].map((id) => ({
        id,
        closed: false,
        version: 1,
        canClose: false,
        canOpen: false,
      }));
    } else if (path.endsWith("/auth/me")) {
      if (options.authenticated === false) {
        await route.fulfill({
          status: 401,
          json: { error: { code: "unauthorized", message: "Sign in" } },
        });
        return;
      }
      data = {
        actor: {
          id: "synthetic-guardian",
          portal: "guardian",
          name: "Synthetic Guardian",
          permissions: [],
          mustChangePassword: options.mustChangePassword || false,
        },
        csrf: "synthetic-csrf",
        policiesAcknowledged: options.policiesAcknowledged ?? true,
      };
    } else if (path === "/guardian/children") {
      if (options.childrenError) {
        await route.fulfill({
          status: 503,
          json: {
            error: { code: "unavailable", message: "Children unavailable" },
          },
        });
        return;
      }
      const continuation = Number(url.searchParams.get("offset") || 0) > 0;
      data = {
        patients: options.empty
          ? []
          : continuation
            ? [{ ...child, id: "second-child", name: "Second Child" }]
            : options.twoChildren
              ? [child, { ...child, id: "second-child", name: "Second Child" }]
              : [child],
        requests: options.empty || continuation ? [] : [request],
        patientsHasMore: !!options.more && !continuation,
        requestsHasMore: false,
      };
      await route.fulfill({
        json: { data },
        headers: {
          "X-Has-More": String(!!options.more && !continuation),
          "X-Page-Limit": "25",
          "X-Page-Offset": continuation ? "25" : "0",
        },
      });
      return;
    } else if (path === "/guardian/booking-requests") {
      data = options.empty
        ? []
        : [
            {
              id: "synthetic-booking-request",
              patientId: child.id,
              patientName: child.name,
              guardianId: "synthetic-guardian",
              startAt: "2026-10-13T10:00:00Z",
              visitType: "consultation",
              priority: "normal",
              chiefComplaint: "",
              notes: "",
              status: "pending",
              effectiveStatus: "pending",
              version: 1,
            },
          ];
    } else if (path === "/guardian/appointments") {
      data =
        options.empty || url.searchParams.get("day") !== "2026-10-12"
          ? []
          : appointments;
    } else if (path === "/guardian/financial-summary") {
      data = {
        chargesMinor: 20000,
        receiptsMinor: 10000,
        refundsMinor: 0,
        accountBalanceMinor: 10000,
        chargeOutstandingMinor: 10000,
        unallocatedCreditMinor: 0,
        asOf: "2026-10-12T08:00:00Z",
      };
    } else if (path === "/guardian/policies") data = { policies: [] };
    else if (path === "/guardian/clinical-profiles") data = {};
    else if (path === "/guardian/growth") data = {};
    else if (path === "/guardian/payment-channels") data = [];
    else if (path === "/guardian/profile")
      data = { name: "Synthetic Guardian" };
    else if (path.startsWith("/guardian/")) data = [];
    else {
      await route.fulfill({
        status: 404,
        json: {
          error: { code: "not_found", message: "Unexpected fixture route" },
        },
      });
      return;
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto(options.path || "/guardian");
}
