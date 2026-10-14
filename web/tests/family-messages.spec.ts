import { test, expect, type Page } from "@playwright/test";
test.use({ serviceWorkers: "block" });
async function fixture(page: Page, registry = false) {
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  const reads: string[] = [],
    sends: any[] = [],
    created: any[] = [];
  const patients = [
      {
        id: "child-a",
        name: "Maya Hassan",
        phone: "01000000000",
        dob: "2020-05-12",
        address: "Garden A",
      },
      {
        id: "child-b",
        name: "Omar Hassan",
        phone: "01000000001",
        dob: "2022-05-12",
        address: "Garden B",
      },
    ],
    threads = [
      {
        id: "thread-a",
        patientId: "child-a",
        guardianId: "parent-a",
        title: "Maya discussion",
        members: [
          { id: "staff", name: "Reception", portal: "staff" },
          { id: "parent-a", name: "Mother Maya", portal: "guardian" },
        ],
      },
      {
        id: "thread-b",
        patientId: "child-b",
        guardianId: "parent-b",
        title: "Omar discussion",
        members: [
          { id: "staff", name: "Reception", portal: "staff" },
          { id: "parent-b", name: "Father Omar", portal: "guardian" },
        ],
      },
    ],
    messages: Record<string, any[]> = { "thread-a": [], "thread-b": [] };
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.route("**/api/v1/**", async (r) => {
    const req = r.request(),
      u = new URL(req.url()),
      p = u.pathname.replace("/api/v1", "");
    if (req.method() === "GET") reads.push(p + u.search);
    let data: any = [];
    if (p === "/setup") data = { required: false, development: true };
    else if (p === "/public/clinic")
      data = { clinic: { nameEn: "Synthetic clinic" }, policies: [] };
    else if (p.endsWith("/auth/me"))
      data = {
        actor: {
          id: "staff",
          portal: "staff",
          workspaceRole: "assistant",
          name: "Reception",
          permissions: registry
            ? ["chat.use", "patients.read", "settings.manage"]
            : ["chat.use"],
        },
        csrf: "csrf",
        policiesAcknowledged: true,
      };
    else if (p === "/staff/patients")
      data = patients.filter((v) =>
        (v.name + v.phone)
          .toLowerCase()
          .includes((u.searchParams.get("search") || "").toLowerCase()),
      );
    else if (p === "/staff/chat/recipients")
      data =
        u.searchParams.get("patientId") === "child-a"
          ? [
              {
                id: "parent-a",
                name: "Mother Maya",
                relationship: "mother",
                patientId: "child-a",
              },
            ]
          : [
              {
                id: "parent-b",
                name: "Father Omar",
                relationship: "father",
                patientId: "child-b",
              },
            ];
    else if (p === "/staff/chat" && req.method() === "GET")
      data = threads.filter(
        (t) =>
          !u.searchParams.get("patientId") ||
          t.patientId === u.searchParams.get("patientId"),
      );
    else if (p === "/staff/chat" && req.method() === "POST") {
      created.push({
        body: req.postDataJSON(),
        key: req.headers()["idempotency-key"],
      });
      data = { id: "created", patientId: req.postDataJSON().patientId };
      threads.push({
        id: "created",
        patientId: req.postDataJSON().patientId,
        guardianId: req.postDataJSON().guardianId,
        title: req.postDataJSON().title,
        members: [
          { id: "staff", name: "Reception", portal: "staff" },
          {
            id: req.postDataJSON().guardianId,
            name:
              req.postDataJSON().guardianId === "parent-a"
                ? "Mother Maya"
                : "Father Omar",
            portal: "guardian",
          },
        ],
      });
    } else if (/^\/staff\/chat\/[^/]+$/.test(p))
      data = threads.find((t) => t.id === p.split("/")[3]);
    else if (/\/chat\/[^/]+\/messages$/.test(p)) {
      const id = p.split("/")[3];
      if (req.method() === "POST") {
        const message = {
          id: "message-" + (sends.length + 1),
          body: req.postDataJSON().body,
          actorId: "staff",
          createdAt: "2030-01-14T08:00:00Z",
        };
        sends.push({
          path: p,
          body: req.postDataJSON(),
          key: req.headers()["idempotency-key"],
        });
        messages[id] = [message, ...(messages[id] || [])];
        data = {
          id: message.id,
          patientId: threads.find((t) => t.id === id)?.patientId,
          guardianId: threads.find((t) => t.id === id)?.guardianId,
        };
      } else
        data = (messages[id] || []).filter(
          (m) =>
            !u.searchParams.get("messageId") ||
            m.id === u.searchParams.get("messageId"),
        );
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
  await page.goto("/staff/family-messages");
  return { reads, sends, created };
}
test("messages only account opens own conversations without registry or user lists", async ({
  page,
}) => {
  const f = await fixture(page);
  await expect(
    page.getByText("New child selection requires patient registry access", {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Maya discussion/ }).click();
  await expect(
    page.getByText("Mother Maya", { exact: true }).last(),
  ).toBeVisible();
  await expect(
    page.getByLabel("Message to Mother Maya", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Save as clinical source", { exact: true }),
  ).toHaveCount(0);
  expect(
    f.reads.some((x) =>
      /^\/staff\/(patients|users|guardians|bindings)/.test(x),
    ),
  ).toBe(false);
  expect(f.sends).toHaveLength(0);
});
test("thread-bound drafts never send the previous child message to another family", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: /Maya discussion/ }).click();
  await page
    .getByLabel("Message to Mother Maya", { exact: true })
    .fill("Reminder for Maya only");
  await page.getByRole("button", { name: /Omar discussion/ }).click();
  await expect(
    page.getByLabel("Message to Father Omar", { exact: true }),
  ).toHaveValue("");
  await page
    .getByLabel("Message to Father Omar", { exact: true })
    .fill("Reminder for Omar only");
  expect(f.sends).toHaveLength(0);
  await page.getByRole("button", { name: /Maya discussion/ }).click();
  await expect(
    page.getByLabel("Message to Mother Maya", { exact: true }),
  ).toHaveValue("Reminder for Maya only");
  await page
    .getByRole("button", { name: "Send reviewed message", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Message delivery confirmed" }),
  ).toBeVisible();
  expect(f.sends).toHaveLength(1);
  expect(f.sends[0].path).toBe("/staff/chat/thread-a/messages");
  expect(f.sends[0].body).toEqual({ body: "Reminder for Maya only" });
});
test("new conversation uses the selected original child recipient without global guardians", async ({
  page,
}) => {
  const f = await fixture(page, true);
  await page
    .getByRole("combobox", { name: "Search child", exact: true })
    .fill("Maya");
  await page.getByRole("option").filter({ hasText: "Maya Hassan" }).click();
  await page
    .getByLabel("Verified family recipient", { exact: true })
    .selectOption("parent-a");
  await page
    .getByLabel("Conversation title", { exact: true })
    .fill("Appointment discussion");
  expect(f.created).toHaveLength(0);
  await page
    .getByRole("button", { name: "Create reviewed conversation", exact: true })
    .click();
  await expect(
    page.getByLabel("Message to Mother Maya", { exact: true }),
  ).toBeVisible();
  expect(f.created).toHaveLength(1);
  expect(f.created[0].body).toEqual({
    patientId: "child-a",
    guardianId: "parent-a",
    title: "Appointment discussion",
    memberIds: [],
  });
  expect(
    f.reads.some((x) => /^\/staff\/(users|guardians|bindings)/.test(x)),
  ).toBe(false);
});

test("message draft survives administration without being sent", async ({
  page,
}) => {
  const f = await fixture(page, true);
  await page.getByRole("button", { name: /Maya discussion/ }).click();
  await page
    .getByLabel("Message to Mother Maya", { exact: true })
    .fill("Reviewed reminder draft");
  await page
    .getByRole("button", { name: "Open administration workspace" })
    .click();
  await page.getByRole("button", { name: "Return to my workspace" }).click();
  await page
    .getByRole("button", { name: "Family messages", exact: true })
    .click();
  await expect(
    page.getByLabel("Message to Mother Maya", { exact: true }),
  ).toHaveValue("Reviewed reminder draft");
  expect(f.sends).toHaveLength(0);
});
