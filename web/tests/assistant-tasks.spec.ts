import { test, expect, type Page } from "@playwright/test";
test.use({ serviceWorkers: "block" });
async function fixture(
  page: Page,
  options: {
    only?: boolean;
    failure?: boolean;
    uncertain?: boolean;
    review?: boolean;
    vague?: boolean;
  } = {},
) {
  await page.clock.install({ time: new Date("2030-01-14T06:00:00Z") });
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  let task: any = {
    id: "followup",
    patientId: "child",
    patientName: "نورا محمد",
    visitId: "visit",
    recordId: "record",
    title: "Review progress",
    kind: "followup",
    status: "pending",
    version: 1,
    bookingEligible: true,
    body: {
      instructions: "Review breathing",
      targetDate: options.vague ? "" : "2030-01-15",
      timeframe: options.vague ? "after recovery" : "",
      type: "review",
    },
    source: {
      recordId: "record",
      visitId: "visit",
      patientId: "child",
      targetDate: options.vague ? "" : "2030-01-15",
      timeframe: options.vague ? "after recovery" : "",
      instructions: "Review breathing",
      signedBy: "doctor",
      signedAt: "2030-01-13T09:00:00Z",
      doctorName: "Dr test",
    },
  };
  const posts: { path: string; body: any; key: string }[] = [],
    reads: string[] = [];
  let lost = false;
  const receipt = {
    task: { ...task, status: "completed", version: 2 },
    appointment: {
      id: "appointment",
      patientId: "child",
      startAt: "2030-01-15T09:00:00Z",
      status: "scheduled",
    },
  };
  const linked = {
    id: "appointment",
    startAt: "2030-01-15T09:00:00Z",
    status: "scheduled",
  };
  if (options.review)
    task = {
      ...task,
      kind: "followup_review",
      activeAppointment: linked,
      body: {
        ...task.body,
        instructions:
          "Signed recommendation changed; review existing appointment",
      },
    };
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.replace("/api/v1", "");
    reads.push(path + url.search);
    let data: any = [];
    if (req.method() !== "GET") {
      posts.push({
        path,
        body: req.postDataJSON(),
        key: req.headers()["idempotency-key"],
      });
      if (options.failure)
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "slot_unavailable",
              message: "Time no longer available",
            },
          },
        });
      if (path !== "/staff/tasks/followup/book")
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "invalid_input",
              message: "Unexpected independent mutation",
            },
          },
        });
      task = {
        ...task,
        status: "completed",
        version: 2,
        activeAppointment: linked,
      };
      data = {
        ...receipt,
        task: { ...task },
        appointment: {
          ...receipt.appointment,
          id:
            posts[posts.length - 1].body.version > 1
              ? "replacement"
              : "appointment",
        },
      };
      task.activeAppointment = { ...linked, id: data.appointment.id };
      if (options.uncertain && !lost) {
        lost = true;
        return route.abort("failed");
      }
    } else if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        clinic: { nameEn: "Synthetic clinic" },
        policies: [],
        schedule: {},
        visitTypes: [
          {
            id: "review",
            nameEn: "Review",
            nameAr: "إعادة",
            enabled: true,
            durationMinutes: 20,
            priceMinor: 8000,
          },
        ],
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "staff",
          portal: "staff",
          workspaceRole: "assistant",
          name: "Test secretary",
          permissions: [
            "tasks.manage",
            ...(options.only ? [] : ["appointments.manage", "settings.manage"]),
          ],
        },
        csrf: "csrf",
        policiesAcknowledged: true,
      };
    else if (path === "/staff/tasks")
      data = [
        task,
        {
          id: "general",
          patientId: "child",
          patientName: "نورا محمد",
          title: "Call family",
          kind: "call",
          status: "pending",
          version: 1,
          body: { instructions: "Ask about recovery" },
        },
      ];
    else if (path === "/staff/tasks/followup") data = task;
    else if (path === "/staff/tasks/followup/history")
      data = [
        {
          id: "history",
          event: options.review ? "source_review" : "created",
          recordId: "record",
          sourceVisitId: "visit",
          reason: options.review ? "Signed replacement" : "",
          createdAt: "2030-01-13T09:00:00Z",
          appointmentId: options.review ? "appointment" : null,
          appointmentStatus: options.review ? "scheduled" : null,
          appointmentStartAt: options.review ? linked.startAt : null,
        },
      ];
    else if (path.endsWith("/appointments/slots"))
      data = [
        {
          startAt: "2030-01-15T09:00:00Z",
          endAt: "2030-01-15T09:20:00Z",
          priceMinor: 8000,
        },
      ];
    else if (path.endsWith("/workflow-settings"))
      data = {
        schedule: {
          visitTypes: [
            { id: "review", enabled: true, nameEn: "Review", priceMinor: 8000 },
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
  await page.goto("/staff/assistant-tasks");
  return {
    posts,
    reads,
    cancelBooking: () => {
      task = { ...task, status: "pending", version: 3, bookingEligible: true };
      delete task.activeAppointment;
    },
  };
}
async function open(page: Page, enterTime = true) {
  await page
    .getByRole("button", { name: "Book follow-up", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  if (enterTime)
    await page.getByLabel("Appointment time", { exact: true }).fill("11:00");
}
test("followup preserves the doctor's target and books any manual date and time without availability", async ({
  page,
}) => {
  const f = await fixture(page);
  await open(page);
  await expect(
    page.getByRole("dialog").getByText("نورا محمد", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Appointment date", { exact: true }),
  ).toHaveValue("2030-01-15");
  await expect(
    page.getByRole("dialog").getByText("Dr test", { exact: false }),
  ).toBeVisible();
  const appointmentDate = page.getByLabel("Appointment date", { exact: true });
  await expect(appointmentDate).not.toHaveAttribute("min");
  await expect(appointmentDate).not.toHaveAttribute("max");
  await appointmentDate.fill("2040-02-02");
  await page.getByLabel("Appointment time", { exact: true }).fill("03:17");
  expect(f.posts).toHaveLength(0);
  await page
    .getByRole("button", { name: "Confirm follow-up booking", exact: true })
    .click();
  await expect.poll(() => f.posts.length).toBe(1);
  expect(f.posts[0]).toMatchObject({
    path: "/staff/tasks/followup/book",
    body: {
      version: 1,
      visitType: "review",
      startAt: "2040-02-02T01:17:00.000Z",
    },
  });
  expect(f.posts[0].body.patientId).toBeUndefined();
  expect(
    f.reads.filter((path) => path.includes("/appointments/slots")),
  ).toEqual([]);
  await expect(
    page.getByText("Follow-up booking confirmed", { exact: true }),
  ).toBeVisible();
});
test("booking failure keeps task pending and its draft after administration switch", async ({
  page,
}) => {
  const f = await fixture(page, { failure: true });
  await open(page);
  await page
    .getByLabel("Booking notes", { exact: true })
    .fill("Keep family agreement");
  await page
    .getByRole("button", { name: "Confirm follow-up booking", exact: true })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByText("Time no longer available", { exact: false }),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Open administration workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Return to my workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Assistant tasks", exact: true })
    .click();
  await open(page);
  await expect(page.getByLabel("Booking notes", { exact: true })).toHaveValue(
    "Keep family agreement",
  );
  expect(f.posts).toHaveLength(1);
  expect(f.posts[0].path).toBe("/staff/tasks/followup/book");
});
test("task only staff cannot book but retain other work", async ({ page }) => {
  const f = await fixture(page, { only: true });
  await expect(
    page.getByRole("button", { name: "Book follow-up", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Call family", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Appointment management access is required to book this follow-up",
      { exact: true },
    ),
  ).toBeVisible();
  expect(f.reads.some((p) => p.startsWith("/staff/patients"))).toBeFalsy();
  expect(f.posts).toHaveLength(0);
});
test("source revision shows existing appointment for review without a new booking", async ({
  page,
}) => {
  const f = await fixture(page, { review: true });
  await page
    .getByRole("button", { name: "Review task history", exact: true })
    .first()
    .click();
  await expect(
    page.getByText("Signed replacement", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Scheduled", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Book follow-up", exact: true }),
  ).toHaveCount(0);
  expect(f.posts).toHaveLength(0);
});
test("vague timeframe is displayed without inventing an appointment date", async ({
  page,
}) => {
  await fixture(page, { vague: true });
  await open(page);
  await expect(
    page.getByText("after recovery", { exact: false }).first(),
  ).toBeVisible();
  await expect(
    page.getByLabel("Appointment date", { exact: true }),
  ).toHaveValue("");
  await expect(
    page.getByRole("button", {
      name: "Confirm follow-up booking",
      exact: true,
    }),
  ).toBeDisabled();
});
test("uncertain atomic task booking retries the identical body and key", async ({
  page,
}) => {
  const f = await fixture(page, { uncertain: true });
  await open(page);
  await page
    .getByRole("button", { name: "Confirm follow-up booking", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Retry same booking", exact: true })
    .click();
  await expect(
    page.getByText("Follow-up booking confirmed", { exact: true }),
  ).toBeVisible();
  expect(f.posts).toHaveLength(2);
  expect(f.posts[0]).toEqual(f.posts[1]);
});

test("cancelled linked appointment permits explicit current-task review before a new booking", async ({
  page,
}) => {
  const f = await fixture(page);
  await open(page);
  await page
    .getByLabel("Booking notes", { exact: true })
    .fill("Preserve family agreement");
  await page
    .getByRole("button", { name: "Confirm follow-up booking", exact: true })
    .click();
  await expect(
    page.getByText("Follow-up booking confirmed", { exact: true }),
  ).toBeVisible();
  f.cancelBooking();
  await page
    .getByRole("button", { name: "Refresh tasks", exact: true })
    .click();
  await open(page, false);
  await expect(
    page.getByRole("button", {
      name: "Confirm follow-up booking",
      exact: true,
    }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Use reviewed current task", exact: true })
    .click();
  await expect(page.getByLabel("Booking notes", { exact: true })).toHaveValue(
    "Preserve family agreement",
  );
  await page
    .getByRole("button", { name: "Confirm follow-up booking", exact: true })
    .click();
  await expect.poll(() => f.posts.length).toBe(2);
  expect(f.posts[1].body.version).toBe(3);
  expect(f.posts[1].key).not.toBe(f.posts[0].key);
  expect(f.posts.every((r) => r.path === "/staff/tasks/followup/book")).toBe(
    true,
  );
});
test("task filters survive workspace switches and issue bounded server filters", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByLabel("Task kind", { exact: true }).selectOption("followup");
  await page.getByLabel("Due date", { exact: true }).selectOption("overdue");
  await page.getByLabel("Task status", { exact: true }).selectOption("");
  await expect
    .poll(() =>
      f.reads.some(
        (p) =>
          p.includes("kind=followup") &&
          p.includes("due=overdue") &&
          !p.includes("status=pending"),
      ),
    )
    .toBe(true);
  await page
    .getByRole("button", { name: "Open administration workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Return to my workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Assistant tasks", exact: true })
    .click();
  await expect(page.getByLabel("Task kind", { exact: true })).toHaveValue(
    "followup",
  );
  await expect(page.getByLabel("Due date", { exact: true })).toHaveValue(
    "overdue",
  );
  await expect(page.getByLabel("Task status", { exact: true })).toHaveValue("");
});

test("general task completion draft survives administration and refresh", async ({
  page,
}) => {
  await fixture(page);
  const card = page.locator(".card").filter({
    has: page.getByRole("heading", { name: "Call family", exact: true }),
  });
  await card
    .getByRole("button", { name: "Complete task", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Complete task",
    exact: true,
  });
  await dialog
    .getByLabel("Completion record", { exact: true })
    .fill("Family will bring the report tomorrow");
  await dialog
    .getByRole("button", { name: "Back to tasks", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Refresh tasks", exact: true })
    .click();
  await card
    .getByRole("button", { name: "Complete task", exact: true })
    .click();
  await expect(
    dialog.getByLabel("Completion record", { exact: true }),
  ).toHaveValue("Family will bring the report tomorrow");
  await dialog
    .getByRole("button", { name: "Back to tasks", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Open administration workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Return to my workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Assistant tasks", exact: true })
    .click();
  await card
    .getByRole("button", { name: "Complete task", exact: true })
    .click();
  await expect(
    dialog.getByLabel("Completion record", { exact: true }),
  ).toHaveValue("Family will bring the report tomorrow");
});
