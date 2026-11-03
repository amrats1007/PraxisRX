import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

async function chatFixture(
  page: Page,
  lang: "en" | "ar" = "en",
  portal: "staff" | "guardian" = "staff",
) {
  await serveRegistrationBuild(page);
  await page.addInitScript((language) => {
    localStorage.setItem("praxisrx-language", language);
    localStorage.setItem("praxisrx-theme", "light");
  }, lang);
  await page.routeWebSocket("**/api/v1/*/events", () => {});
  const writes: { path: string; body: any; key: string }[] = [];
  const reads: string[] = [];
  let failSend = false;
  let threadCount = 0;
  const threads = [
    {
      id: "private",
      title: "Saved private conversation",
      destinationKind: "private",
      createdAt: "2026-10-01T08:00:00Z",
      lastActivityAt: "2026-11-02T09:00:00Z",
      unreadCount: 2,
      members: [{ id: "colleague", name: "Colleague", portal: "staff" }],
      lastMessage: {
        id: "latest",
        body: "Latest response",
        actorName: "Colleague",
        createdAt: "2026-11-02T09:00:00Z",
        sequence: 30,
      },
    },
    {
      id: "role",
      title: "Nursing question",
      destinationKind: "role",
      destinationRoleId: "custom-nurse",
      destinationNameEn: "Nursing",
      destinationNameAr: "التمريض",
      unreadCount: 0,
      createdAt: "2026-11-01T08:00:00Z",
      lastActivityAt: "2026-11-01T08:00:00Z",
      members: [],
      lastMessage: null,
    },
  ];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      originalPath = url.pathname.replace("/api/v1", ""),
      path = originalPath.replace(/^\/guardian/, "/staff");
    let data: any = [];
    if (request.method() !== "GET") {
      writes.push({
        path: originalPath,
        body: request.postDataJSON(),
        key: request.headers()["idempotency-key"] || "",
      });
      if (failSend && path.endsWith("/messages")) {
        failSend = false;
        return route.fulfill({
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Synthetic send outcome unavailable",
            },
          },
        });
      }
      if (path === "/staff/chat")
        data = { ...request.postDataJSON(), id: `created-${++threadCount}` };
      else if (path.endsWith("/read")) data = { lastReadSequence: 30 };
      else data = { id: "confirmed-message", sequence: 31 };
    } else {
      reads.push(request.url());
      if (path === "/setup") data = { required: false, development: true };
      else if (path.endsWith("/auth/me"))
        data = {
          actor: {
            id: "member",
            name: "Current Member",
            portal,
            workspaceRole: "assistant",
            permissions: ["patients.read"],
            mustChangePassword: false,
          },
          csrf: "fixture",
          policiesAcknowledged: true,
        };
      else if (path === "/public/clinic")
        data = {
          guardianPortalEnabled: true,
          clinic: { nameEn: "Synthetic clinic", nameAr: "عيادة اصطناعية" },
          policies: [],
        };
      else if (path.endsWith("/application-access"))
        data = openApplicationStates(["*"]);
      else if (path.endsWith("/data-access"))
        data = { closed: false, version: 0, canClose: false, canOpen: false };
      else if (path === "/staff/chat/summary")
        data = { unreadCount: 2, unreadThreads: 1 };
      else if (path === "/staff/chat") data = threads;
      else if (path === "/staff/chat/staff")
        return route.fulfill({
          json: {
            data: url.searchParams.has("offset")
              ? [{ id: "third", name: "Third Member" }]
              : [{ id: "colleague", name: "Colleague" }],
          },
          headers: {
            "X-Has-More": String(!url.searchParams.has("offset")),
            "X-Page-Limit": "1",
          },
        });
      else if (path === "/staff/patients")
        data = [
          { id: "first", name: "First Patient" },
          { id: "second", name: "Second Patient" },
        ];
      else if (originalPath === "/guardian/children")
        data = {
          patients: [
            { id: "first", name: "First Patient" },
            { id: "second", name: "Second Patient" },
          ],
          requests: [],
        };
      else if (originalPath === "/guardian/chat/recipients")
        data = [{ id: "colleague", name: "Colleague" }];
      else if (path === "/staff/chat/recipients")
        data = [
          {
            id:
              url.searchParams.get("patientId") === "second"
                ? "guardian-b"
                : "guardian-a",
            name:
              url.searchParams.get("patientId") === "second"
                ? "Guardian B"
                : "Guardian A",
          },
        ];
      else if (path === "/staff/chat/destinations")
        data = [
          {
            id: "clinic",
            kind: "clinic",
            nameEn: "Clinic team",
            nameAr: "فريق العيادة",
            memberCount: 3,
          },
          {
            id: "custom-nurse",
            kind: "role",
            roleId: "custom-nurse",
            nameEn: "Nursing",
            nameAr: "التمريض",
            memberCount: 1,
          },
        ];
      else if (path === "/staff/chat/private/messages")
        return route.fulfill({
          json: {
            data: url.searchParams.has("offset")
              ? [
                  {
                    id: "oldest",
                    actorId: "colleague",
                    actorName: "Colleague",
                    body: "Oldest response",
                    sequence: 10,
                    createdAt: "2026-10-01T08:00:00Z",
                  },
                ]
              : [
                  {
                    id: "latest",
                    actorId: "colleague",
                    actorName: "Colleague",
                    body: "Latest response",
                    sequence: 30,
                    createdAt: "2026-11-02T09:00:00Z",
                  },
                  {
                    id: "middle",
                    actorId: "member",
                    actorName: "Current Member",
                    body: "Earlier question",
                    sequence: 20,
                    createdAt: "2026-11-02T08:00:00Z",
                  },
                ],
          },
          headers: {
            "X-Has-More": String(!url.searchParams.has("offset")),
            "X-Page-Limit": "2",
          },
        });
      else if (/\/staff\/chat\/[^/]+$/.test(path))
        data = threads.find((thread) => path.endsWith("/" + thread.id)) || {};
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto(
    portal === "guardian" ? "/guardian/chat" : "/staff/patient-file",
  );
  await page.locator("header .system-chat").click();
  const dialog = page.locator("#system-chat-dialog");
  await expect(dialog).toBeVisible();
  return {
    dialog,
    writes,
    reads,
    failNextSend: () => {
      failSend = true;
    },
  };
}

test("an unavailable saved role inbox retains its history and blocks new sends", async ({
  page,
}) => {
  const { dialog, writes } = await chatFixture(page);
  await page.route("**/api/v1/staff/chat", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "empty-role",
            title: "Saved nursing inbox",
            destinationKind: "role",
            destinationRoleId: "custom-nurse",
            destinationNameEn: "Nursing",
            destinationAvailable: false,
            unreadCount: 0,
            members: [],
            lastMessage: null,
          },
        ],
      },
    }),
  );
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.locator("header .system-chat").click();
  await dialog.getByRole("button", { name: /Saved nursing inbox/ }).click();
  await expect(
    dialog.getByText(
      "This inbox currently has no eligible recipient. Its history is retained.",
    ),
  ).toBeVisible();
  const composer = dialog
    .locator("form")
    .filter({ has: page.locator('[name="body"]') });
  await expect(composer.locator('[type="submit"]')).toBeDisabled();
  expect(
    writes.filter((write) => write.path.endsWith("/messages")),
  ).toHaveLength(0);
});

test("uncertain family creation retains the patient guardian and idempotency key", async ({
  page,
}) => {
  const { dialog } = await chatFixture(page);
  const creations: { key: string; payload: any }[] = [];
  await page.route("**/api/v1/staff/chat", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    creations.push({
      key: route.request().headers()["idempotency-key"],
      payload: route.request().postDataJSON(),
    });
    if (creations.length === 1)
      return route.fulfill({
        status: 503,
        json: {
          error: { code: "unavailable", message: "Creation not confirmed" },
        },
      });
    return route.fulfill({
      json: { data: { ...creations[0].payload, id: "family-created" } },
    });
  });
  await dialog.getByRole("button", { name: "Add thread", exact: true }).click();
  const form = dialog
    .locator("form")
    .filter({ has: page.locator('[name="title"]') });
  await form
    .getByRole("combobox", { name: "Conversation type", exact: true })
    .selectOption("family");
  await form.locator('[name="title"]').fill("Family retry");
  await form.locator('[name="patientId"]').selectOption("first");
  await form
    .getByRole("combobox", { name: "Guardian", exact: true })
    .selectOption("guardian-a");
  await form.locator('[type="submit"]').click();
  await expect(page.getByRole("alert")).toContainText("Creation not confirmed");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.locator("header .system-chat").click();
  await expect(form.locator('[name="title"]')).toHaveValue("Family retry");
  await expect(form.locator('[name="patientId"]')).toBeDisabled();
  await expect(
    form.getByRole("combobox", { name: "Guardian", exact: true }),
  ).toHaveValue("guardian-a");
  await form.locator('[type="submit"]').click();
  await expect(dialog.locator(".conversation-card")).toContainText(
    "Family retry",
  );
  expect(creations).toHaveLength(2);
  expect(creations[0].key).toBeTruthy();
  expect(creations[1]).toEqual(creations[0]);
  expect(creations[1].payload).toMatchObject({
    patientId: "first",
    guardianId: "guardian-a",
  });
});

test("internal thread attachments upload without a patient and preserve the thread association", async ({
  page,
}) => {
  const { dialog, reads } = await chatFixture(page);
  const uploads: string[] = [];
  await page.route("**/api/v1/staff/attachments", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    uploads.push(route.request().postData() || "");
    return route.fulfill({
      json: {
        data: {
          id: "internal-file",
          threadId: "private",
          name: "synthetic.txt",
        },
      },
    });
  });
  await dialog
    .getByRole("button", { name: /Saved private conversation/ })
    .click();
  const files = dialog.locator(".conversation-card > details");
  await files.locator("summary").click();
  await files.locator('input[type="file"]').setInputFiles({
    name: "synthetic.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Synthetic internal attachment"),
  });
  await files.locator('[type="submit"]').click();
  await expect.poll(() => uploads.length).toBe(1);
  expect(uploads[0]).toContain('name="threadId"\r\n\r\nprivate');
  expect(uploads[0]).not.toContain('name="patientId"');
  expect(
    reads.some(
      (url) =>
        new URL(url).pathname.endsWith("/attachments") &&
        new URL(url).searchParams.get("threadId") === "private",
    ),
  ).toBe(true);
});

test("staff create a named group using paginated recipients without administrative grants", async ({
  page,
}) => {
  const { dialog, writes } = await chatFixture(page);
  await dialog.getByRole("button", { name: "Add thread", exact: true }).click();
  const form = dialog
    .locator("form")
    .filter({ has: page.locator('[name="title"]') });
  await form.locator('[name="title"]').fill("Synthetic group");
  await form.getByLabel("Colleague", { exact: true }).check();
  await form
    .getByRole("button", { name: "Load more recipients", exact: true })
    .click();
  await form.getByLabel("Third Member", { exact: true }).check();
  await page.screenshot({
    path: test.info().outputPath("chat-create-en-desktop.png"),
    fullPage: true,
  });
  await form.locator('[type="submit"]').click();
  await expect
    .poll(() => writes.filter((write) => write.path === "/staff/chat").length)
    .toBe(1);
  expect(
    writes.find((write) => write.path === "/staff/chat")?.body,
  ).toMatchObject({
    destinationKind: "private",
    memberIds: ["colleague", "third"],
  });
});

test("search and unread filters reach the server before conversation pagination", async ({
  page,
}) => {
  const { dialog } = await chatFixture(page);
  await page.route("**/api/v1/staff/chat?*", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({
      json: {
        data:
          query.get("search") === "Later page target" &&
          query.get("filter") === "unread"
            ? [
                {
                  id: "later-page",
                  title: "Later page target",
                  unreadCount: 1,
                  destinationKind: "private",
                  members: [],
                  lastMessage: null,
                },
              ]
            : [],
      },
    });
  });
  await dialog.getByLabel("Search conversations").fill("Later page target");
  await dialog.getByRole("button", { name: "Unread", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: /Later page target/ }),
  ).toBeVisible();
});

for (const kind of ["clinic", "role"])
  test(`staff can create a ${kind} destination using the saved custom role identity`, async ({
    page,
  }) => {
    const { dialog, writes } = await chatFixture(page);
    await dialog
      .getByRole("button", { name: "Add thread", exact: true })
      .click();
    const form = dialog
      .locator("form")
      .filter({ has: page.locator('[name="title"]') });
    await form.locator('[name="title"]').fill("Synthetic destination");
    await form
      .getByRole("combobox", { name: "Send to", exact: true })
      .selectOption(kind);
    if (kind === "role")
      await form
        .getByRole("combobox", { name: "Role inbox", exact: true })
        .selectOption("custom-nurse");
    await form.locator('[type="submit"]').click();
    await expect
      .poll(() => writes.filter((write) => write.path === "/staff/chat").length)
      .toBe(1);
    expect(
      writes.find((write) => write.path === "/staff/chat")?.body,
    ).toMatchObject({
      destinationKind: kind,
      memberIds: [],
      ...(kind === "role" ? { destinationRoleId: "custom-nurse" } : {}),
    });
  });

test("staff choose a verified guardian for a patient and patient switches clear that recipient", async ({
  page,
}) => {
  const { dialog, writes, reads } = await chatFixture(page);
  await dialog.getByRole("button", { name: "Add thread", exact: true }).click();
  const form = dialog
    .locator("form")
    .filter({ has: page.locator('[name="title"]') });
  await form
    .getByRole("combobox", { name: "Conversation type", exact: true })
    .selectOption("family");
  await form.locator('[name="title"]').fill("Synthetic family question");
  await form.locator('[name="patientId"]').selectOption("first");
  await form
    .getByRole("combobox", { name: "Guardian", exact: true })
    .selectOption("guardian-a");
  await form.locator('[name="patientId"]').selectOption("second");
  await expect(
    form.getByRole("combobox", { name: "Guardian", exact: true }),
  ).toHaveValue("");
  await expect(
    form
      .getByRole("combobox", { name: "Guardian", exact: true })
      .locator('option[value="guardian-b"]'),
  ).toHaveCount(1);
  await form
    .getByRole("combobox", { name: "Guardian", exact: true })
    .selectOption("guardian-b");
  await form.locator('[type="submit"]').click();
  await expect
    .poll(() => writes.filter((write) => write.path === "/staff/chat").length)
    .toBe(1);
  expect(
    writes.find((write) => write.path === "/staff/chat")?.body,
  ).toMatchObject({
    patientId: "second",
    guardianId: "guardian-b",
    memberIds: [],
  });
  expect(
    reads.some((url) => new URL(url).pathname.endsWith("/guardians")),
  ).toBe(false);
  await page.screenshot({
    path: test.info().outputPath("staff-family-context.png"),
    fullPage: true,
  });
});

for (const kind of ["clinic", "role"])
  test(`guardian starts a patient-specific ${kind} inbox conversation`, async ({
    page,
  }) => {
    const { dialog, writes } = await chatFixture(page, "en", "guardian");
    await dialog
      .getByRole("button", { name: "Add thread", exact: true })
      .click();
    const form = dialog
      .locator("form")
      .filter({ has: page.locator('[name="title"]') });
    await form.locator('[name="title"]').fill("Guardian shared inbox");
    await form.locator('[name="patientId"]').selectOption("first");
    await form
      .getByRole("combobox", { name: "Send to", exact: true })
      .selectOption(kind);
    if (kind === "role")
      await form
        .getByRole("combobox", { name: "Role inbox", exact: true })
        .selectOption("custom-nurse");
    await form.locator('[type="submit"]').click();
    await expect
      .poll(
        () => writes.filter((write) => write.path === "/guardian/chat").length,
      )
      .toBe(1);
    expect(
      writes.find((write) => write.path === "/guardian/chat")?.body,
    ).toMatchObject({
      patientId: "first",
      destinationKind: kind,
      memberIds: [],
      ...(kind === "role" ? { destinationRoleId: "custom-nurse" } : {}),
    });
  });

test("Arabic mobile family creation keeps the selected patient and verified guardian within the dialog", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { dialog, writes } = await chatFixture(page, "ar");
  await dialog
    .getByRole("button", { name: "إضافة محادثة", exact: true })
    .click();
  const form = dialog
    .locator("form")
    .filter({ has: page.locator('[name="title"]') });
  await form
    .getByRole("combobox", { name: "نوع المحادثة", exact: true })
    .selectOption("family");
  await form.locator('[name="title"]').fill("استفسار بشأن المريض");
  await form.locator('[name="patientId"]').selectOption("first");
  await form
    .getByRole("combobox", { name: "ولي الأمر", exact: true })
    .selectOption("guardian-a");
  await expect(
    form.getByRole("combobox", { name: "ولي الأمر", exact: true }),
  ).toHaveValue("guardian-a");
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  ).toBeLessThan(2);
  await form.locator('[name="title"]').scrollIntoViewIfNeeded();
  await page.screenshot({
    path: test.info().outputPath("chat-create-ar-mobile.png"),
    fullPage: true,
  });
  expect(writes.filter((write) => write.path === "/staff/chat")).toHaveLength(
    0,
  );
});

test("loading older messages preserves the reader's visible message position", async ({
  page,
}) => {
  const { dialog } = await chatFixture(page);
  await page.route("**/api/v1/staff/chat/private/messages**", async (route) => {
    const older = new URL(route.request().url()).searchParams.has("offset");
    return route.fulfill({
      json: {
        data: Array.from({ length: 6 }, (_, index) => ({
          id: `message-${(older ? 1 : 7) + index}`,
          actorId: "colleague",
          actorName: "Colleague",
          body: `Message ${(older ? 1 : 7) + index}\n${"Synthetic context line\n".repeat(8)}`,
          sequence: (older ? 1 : 7) + index,
        })),
      },
      headers: { "X-Has-More": String(!older), "X-Page-Limit": "6" },
    });
  });
  await dialog
    .getByRole("button", { name: /Saved private conversation/ })
    .click();
  const panel = dialog.getByRole("region", {
    name: "Message history",
    exact: true,
  });
  await expect(panel.locator(".message")).toHaveCount(6);
  await panel.evaluate((element) => {
    element.scrollTop = 140;
    element.dispatchEvent(new Event("scroll"));
  });
  const before = await panel
    .locator('[data-message-id="message-7"]')
    .evaluate((element) => element.getBoundingClientRect().top);
  await dialog
    .getByRole("button", { name: "Load older messages", exact: true })
    .click();
  await expect(panel.locator(".message")).toHaveCount(12);
  const after = await panel
    .locator('[data-message-id="message-7"]')
    .evaluate((element) => element.getBoundingClientRect().top);
  expect(Math.abs(after - before)).toBeLessThan(3);
});

test("all staff search previews, filter personal unread and read only visible loaded chronological messages", async ({
  page,
}) => {
  const { dialog, writes } = await chatFixture(page);
  await dialog.getByLabel("Search conversations").fill("Latest response");
  await expect(dialog.locator(".thread")).toHaveCount(1);
  await expect(dialog.locator(".thread")).toContainText("Colleague");
  await expect
    .poll(() => writes.filter((write) => write.path.endsWith("/read")).length)
    .toBe(0);
  await dialog.getByLabel("Search conversations").fill("");
  await dialog.getByRole("button", { name: "Unread", exact: true }).click();
  await expect(dialog.locator(".thread")).toHaveCount(1);
  await dialog.locator(".thread").click();
  await expect(dialog.locator(".message p")).toHaveText([
    "Earlier question",
    "Latest response",
  ]);
  await expect(dialog.locator(".message").last()).toContainText("Colleague");
  await expect
    .poll(() => writes.filter((write) => write.path.endsWith("/read")).length)
    .toBe(1);
  expect(writes.find((write) => write.path.endsWith("/read"))?.body).toEqual({
    messageId: "latest",
  });
  await dialog
    .getByRole("button", { name: "Load older messages", exact: true })
    .click();
  await expect(dialog.locator(".message p")).toHaveText([
    "Oldest response",
    "Earlier question",
    "Latest response",
  ]);
  await expect(
    dialog.locator(".conversation-card details").last(),
  ).toBeVisible();
  await expect
    .poll(() => writes.filter((write) => write.path.endsWith("/read")).length)
    .toBe(1);
});

test("a newer visible message is acknowledged after an older delayed read finishes", async ({
  page,
}) => {
  const { dialog } = await chatFixture(page);
  let releaseFirst!: () => void;
  const firstRead = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const readIds: string[] = [];
  let laterMessage = false;
  await page.route("**/api/v1/staff/chat/private/read", async (route) => {
    const id = route.request().postDataJSON().messageId;
    readIds.push(id);
    if (readIds.length === 1) await firstRead;
    await route.fulfill({
      json: { data: { lastReadSequence: id === "later" ? 40 : 30 } },
    });
  });
  await page.route("**/api/v1/staff/chat/private/messages**", async (route) => {
    if (route.request().method() === "POST") {
      laterMessage = true;
      return route.fulfill({
        json: { data: { id: "own-send", sequence: 35 } },
      });
    }
    return route.fulfill({
      json: {
        data: [
          {
            id: "latest",
            actorId: "colleague",
            actorName: "Colleague",
            body: "Latest response",
            sequence: 30,
          },
          ...(laterMessage
            ? [
                {
                  id: "later",
                  actorId: "colleague",
                  actorName: "Colleague",
                  body: "New visible reply",
                  sequence: 40,
                },
              ]
            : []),
        ],
      },
    });
  });
  await dialog
    .getByRole("button", { name: /Saved private conversation/ })
    .click();
  await expect.poll(() => readIds).toEqual(["latest"]);
  const composer = dialog
    .locator("form")
    .filter({ has: page.locator('[name="body"]') });
  await composer.locator('[name="body"]').fill("Trigger synthetic new reply");
  await composer.locator('[type="submit"]').click();
  await expect(dialog.locator(".message").last()).toContainText(
    "New visible reply",
  );
  // The new head's visibility observer settles while the previous ack is held.
  await page.waitForTimeout(350);
  releaseFirst();
  await expect.poll(() => readIds).toEqual(["latest", "later"]);
});

for (const operation of ["creation", "message"] as const)
  for (const edited of operation === "creation" ? [false, true] : [false])
    test(`guardian page and header share the same uncertain ${operation} attempt${edited ? " while retaining a changed patient draft" : ""}`, async ({
      page,
    }) => {
      const { dialog } = await chatFixture(page, "en", "guardian");
      const sends: { body: any; key: string }[] = [];
      await page.route(
        operation === "creation"
          ? "**/api/v1/guardian/chat"
          : "**/api/v1/guardian/chat/private/messages",
        async (route) => {
          if (route.request().method() !== "POST") return route.fallback();
          sends.push({
            body: route.request().postDataJSON(),
            key: route.request().headers()["idempotency-key"],
          });
          if (sends.length === 1)
            return route.fulfill({
              status: 503,
              json: {
                error: {
                  code: "unavailable",
                  message: "Synthetic shared attempt uncertain",
                },
              },
            });
          return route.fulfill({
            json: { data: { id: "shared-confirmed", sequence: 35 } },
          });
        },
      );
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      const main = page.locator("main");
      async function prepare(surface: typeof main) {
        if (operation === "creation") {
          await surface
            .getByRole("button", { name: "Add thread", exact: true })
            .click();
          const form = surface
            .locator("form")
            .filter({ has: page.locator('[name="title"]') });
          await form.locator('[name="title"]').fill("Shared pending family");
          await form.locator('[name="patientId"]').selectOption("first");
          await form.getByLabel("Colleague", { exact: true }).check();
          return form;
        }
        await surface
          .getByRole("button", { name: /Saved private conversation/ })
          .click();
        const form = surface
          .locator("form")
          .filter({ has: page.locator('[name="body"]') });
        await form.locator('[name="body"]').fill("Shared pending message");
        return form;
      }
      const pageForm = await prepare(main);
      await page.locator("header .system-chat").click();
      const headerForm = await prepare(dialog);
      await headerForm.locator('[type="submit"]').click();
      await expect(page.getByRole("alert")).toContainText(
        "Synthetic shared attempt uncertain",
      );
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      if (edited) {
        await pageForm
          .locator('[name="title"]')
          .fill("Different edited family draft");
        await pageForm.locator('[name="patientId"]').selectOption("second");
        await pageForm.getByLabel("Colleague", { exact: true }).check();
        await pageForm.locator('[type="submit"]').click();
        await expect(page.getByRole("alert")).toContainText(
          "previous conversation creation",
        );
        expect(sends).toHaveLength(1);
        await page.locator("header .system-chat").click();
      }
      const recovered = edited
        ? dialog.locator("form").filter({ has: page.locator('[name="title"]') })
        : pageForm;
      await recovered.locator('[type="submit"]').click();
      await expect.poll(() => sends.length).toBe(2);
      expect(sends[1]).toEqual(sends[0]);
      if (edited) {
        await expect(recovered.locator('[name="title"]')).toHaveValue(
          "Different edited family draft",
        );
        await expect(recovered.locator('[name="patientId"]')).toHaveValue(
          "second",
        );
      }
    });

test("a shared pending message is revealed without replacing a different edited page draft", async ({
  page,
}) => {
  const { dialog } = await chatFixture(page, "en", "guardian");
  const sends: { body: any; key: string }[] = [];
  await page.route(
    "**/api/v1/guardian/chat/private/messages",
    async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      sends.push({
        body: route.request().postDataJSON(),
        key: route.request().headers()["idempotency-key"],
      });
      return route.fulfill(
        sends.length === 1
          ? {
              status: 503,
              json: {
                error: {
                  code: "unavailable",
                  message: "Header attempt uncertain",
                },
              },
            }
          : { json: { data: { id: "confirmed", sequence: 35 } } },
      );
    },
  );
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const main = page.locator("main");
  await main
    .getByRole("button", { name: /Saved private conversation/ })
    .click();
  const pageForm = main
    .locator("form")
    .filter({ has: page.locator('[name="body"]') });
  await pageForm.locator('[name="body"]').fill("Original shared message");
  await page.locator("header .system-chat").click();
  await dialog
    .getByRole("button", { name: /Saved private conversation/ })
    .click();
  await dialog
    .locator("form")
    .filter({ has: page.locator('[name="body"]') })
    .locator('[type="submit"]')
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Header attempt uncertain",
  );
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await pageForm.locator('[name="body"]').fill("Different edited page draft");
  await pageForm.locator('[type="submit"]').click();
  await expect(page.getByRole("alert")).toContainText("previous message");
  expect(sends).toHaveLength(1);
  await expect(pageForm.locator('[name="body"]')).toHaveValue(
    "Different edited page draft",
  );
  await page.locator("header .system-chat").click();
  await dialog
    .getByRole("button", { name: /Saved private conversation/ })
    .click();
  const recovered = dialog
    .locator("form")
    .filter({ has: page.locator('[name="body"]') });
  await recovered.locator('[type="submit"]').click();
  await expect.poll(() => sends.length).toBe(2);
  expect(sends[1]).toEqual(sends[0]);
  await expect(recovered.locator('[name="body"]')).toHaveValue(
    "Different edited page draft",
  );
});

for (const operation of ["creation", "message"] as const)
  for (const outcome of ["confirmed", "rejected"] as const)
    test(`a ${operation} attempt ${outcome} in the header cannot be replayed from a stale page`, async ({
      page,
    }) => {
      const { dialog } = await chatFixture(page, "en", "guardian");
      const sends: string[] = [];
      await page.route(
        operation === "creation"
          ? "**/api/v1/guardian/chat"
          : "**/api/v1/guardian/chat/private/messages",
        async (route) => {
          if (route.request().method() !== "POST") return route.fallback();
          sends.push(route.request().headers()["idempotency-key"]);
          if (sends.length <= 2)
            return route.fulfill({
              status: 503,
              json: {
                error: {
                  code: "unavailable",
                  message: "Shared attempt uncertain",
                },
              },
            });
          if (outcome === "rejected")
            return route.fulfill({
              status: 400,
              json: {
                error: {
                  code: "invalid_input",
                  message: "Definite sibling rejection",
                },
              },
            });
          return route.fulfill({
            json: { data: { id: "shared-confirmed", sequence: 35 } },
          });
        },
      );
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      const main = page.locator("main");
      const name = operation === "creation" ? "title" : "body";
      const pageForm = main
        .locator("form")
        .filter({ has: page.locator(`[name="${name}"]`) });
      if (operation === "creation") {
        await main
          .getByRole("button", { name: "Add thread", exact: true })
          .click();
        await pageForm.locator('[name="title"]').fill("Shared settled family");
        await pageForm.locator('[name="patientId"]').selectOption("first");
        await pageForm.getByLabel("Colleague", { exact: true }).check();
      } else {
        await main
          .getByRole("button", { name: /Saved private conversation/ })
          .click();
        await pageForm.locator('[name="body"]').fill("Shared settled message");
      }
      await page.locator("header .system-chat").click();
      const headerForm = dialog
        .locator("form")
        .filter({ has: page.locator(`[name="${name}"]`) });
      if (operation === "creation") {
        await dialog
          .getByRole("button", { name: "Add thread", exact: true })
          .click();
        await headerForm
          .locator('[name="title"]')
          .fill("Shared settled family");
        await headerForm.locator('[name="patientId"]').selectOption("first");
        await headerForm.getByLabel("Colleague", { exact: true }).check();
      } else
        await dialog
          .getByRole("button", { name: /Saved private conversation/ })
          .click();
      await headerForm.locator('[type="submit"]').click();
      await expect.poll(() => sends.length).toBe(1);
      await expect(page.getByRole("alert")).toContainText(
        "Shared attempt uncertain",
      );
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await pageForm.locator('[type="submit"]').click();
      await expect.poll(() => sends.length).toBe(2);
      await expect(pageForm.locator(`[name="${name}"]`)).toBeDisabled();
      await page.locator("header .system-chat").click();
      if (operation === "message")
        await dialog
          .getByRole("button", { name: /Saved private conversation/ })
          .click();
      await headerForm.locator('[type="submit"]').click();
      if (outcome === "rejected")
        await expect(page.getByRole("alert")).toContainText(
          "Definite sibling rejection",
        );
      else if (operation === "message")
        await expect(headerForm.locator('[name="body"]')).toHaveValue("");
      else
        await expect(dialog.locator(".conversation-card")).toContainText(
          "Shared settled family",
        );
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await pageForm.locator('[type="submit"]').click();
      await expect(page.getByRole("alert")).toContainText(
        "settled in another view",
      );
      expect(sends).toHaveLength(3);
    });

test("a delayed old message completion cannot clear a newer shared attempt", async ({
  page,
}) => {
  const { dialog } = await chatFixture(page, "en", "guardian");
  let releaseOld!: () => void, releaseNew!: () => void;
  const oldGate = new Promise<void>((resolve) => {
    releaseOld = resolve;
  });
  const newGate = new Promise<void>((resolve) => {
    releaseNew = resolve;
  });
  const sends: { key: string; body: any }[] = [];
  await page.route(
    "**/api/v1/guardian/chat/private/messages",
    async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      sends.push({
        key: route.request().headers()["idempotency-key"],
        body: route.request().postDataJSON(),
      });
      const ordinal = sends.length;
      if (ordinal === 1) await oldGate;
      if (ordinal === 3) await newGate;
      await route.fulfill({
        json: { data: { id: "confirmed", sequence: 35 } },
      });
    },
  );
  try {
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    const main = page.locator("main");
    await main
      .getByRole("button", { name: /Saved private conversation/ })
      .click();
    const pageForm = main
      .locator("form")
      .filter({ has: page.locator('[name="body"]') });
    await pageForm.locator('[name="body"]').fill("Older pending K");
    await page.locator("header .system-chat").click();
    await dialog
      .getByRole("button", { name: /Saved private conversation/ })
      .click();
    const headerForm = dialog
      .locator("form")
      .filter({ has: page.locator('[name="body"]') });
    await headerForm.locator('[type="submit"]').click();
    await expect.poll(() => sends.length).toBe(1);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await pageForm.locator('[type="submit"]').click();
    await expect(pageForm.locator('[name="body"]')).toHaveValue("");
    expect(sends[1].key).toBe(sends[0].key);
    await pageForm.locator('[name="body"]').fill("Newer pending L");
    await pageForm.locator('[type="submit"]').click();
    await expect.poll(() => sends.length).toBe(3);
    releaseOld();
    await page.waitForTimeout(350);
    await page.locator("header .system-chat").click();
    await dialog
      .getByRole("button", { name: /Saved private conversation/ })
      .click();
    await expect(headerForm.locator('[name="body"]')).toHaveValue(
      "Newer pending L",
    );
    await headerForm.locator('[type="submit"]').click();
    await expect.poll(() => sends.length).toBe(4);
    expect(sends[3]).toEqual(sends[2]);
    await expect(headerForm.locator('[name="body"]')).toHaveValue("");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    releaseNew();
    await expect(pageForm.locator('[name="body"]')).toHaveValue("");
  } finally {
    releaseOld();
    releaseNew();
  }
});

for (const target of ["creation", "message"] as const)
  test(`a definite 400 ${target} rejection retains an editable draft and correction uses a new key`, async ({
    page,
  }) => {
    const { dialog } = await chatFixture(page);
    const submissions: { body: any; key: string }[] = [];
    await page.route(
      target === "creation"
        ? "**/api/v1/staff/chat"
        : "**/api/v1/staff/chat/private/messages",
      async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        submissions.push({
          body: route.request().postDataJSON(),
          key: route.request().headers()["idempotency-key"],
        });
        if (submissions.length === 1)
          return route.fulfill({
            status: 400,
            json: {
              error: {
                code: "invalid_input",
                message: "Please correct the synthetic draft",
              },
            },
          });
        return route.fulfill({
          json: { data: { id: "corrected", sequence: 31 } },
        });
      },
    );
    if (target === "creation") {
      await dialog
        .getByRole("button", { name: "Add thread", exact: true })
        .click();
      await dialog.getByLabel("Colleague", { exact: true }).check();
    } else
      await dialog
        .getByRole("button", { name: /Saved private conversation/ })
        .click();
    const name = target === "creation" ? "title" : "body";
    const form = dialog
      .locator("form")
      .filter({ has: page.locator(`[name="${name}"]`) });
    await form.locator(`[name="${name}"]`).fill("Original synthetic draft");
    await form.locator('[type="submit"]').click();
    await expect(page.getByRole("alert")).toContainText(
      "Please correct the synthetic draft",
    );
    await expect(form.locator(`[name="${name}"]`)).toBeEnabled();
    await expect(form.locator(`[name="${name}"]`)).toHaveValue(
      "Original synthetic draft",
    );
    await form.locator(`[name="${name}"]`).fill("Corrected synthetic draft");
    await form.locator('[type="submit"]').click();
    await expect.poll(() => submissions.length).toBe(2);
    expect(submissions[1].key).not.toBe(submissions[0].key);
    expect(submissions[1].body[name]).toBe("Corrected synthetic draft");
  });

for (const target of ["title", "body"] as const)
  test(`Arabic ${target} byte limits are checked before storing or sending an attempt`, async ({
    page,
  }) => {
    const { dialog, writes } = await chatFixture(page);
    if (target === "title") {
      await dialog
        .getByRole("button", { name: "Add thread", exact: true })
        .click();
      await dialog.getByLabel("Colleague", { exact: true }).check();
    } else
      await dialog
        .getByRole("button", { name: /Saved private conversation/ })
        .click();
    const form = dialog
      .locator("form")
      .filter({ has: page.locator(`[name="${target}"]`) });
    await form
      .locator(`[name="${target}"]`)
      .fill("س".repeat(target === "title" ? 101 : 10001));
    await form.locator('[type="submit"]').click();
    await expect(page.getByRole("alert")).toContainText("too long");
    await expect(form.locator(`[name="${target}"]`)).toBeEnabled();
    expect(
      writes.filter((write) =>
        target === "title"
          ? write.path === "/staff/chat"
          : write.path.endsWith("/messages"),
      ),
    ).toHaveLength(0);
  });

for (const lang of ["en", "ar"] as const)
  test(`${lang} uncertain message send keeps its draft and key until a confirmed retry`, async ({
    page,
  }) => {
    if (lang === "ar") await page.setViewportSize({ width: 390, height: 844 });
    const fixture = await chatFixture(page, lang),
      { dialog, writes } = fixture;
    await dialog
      .getByRole("button", { name: /Saved private conversation/ })
      .click();
    const composer = dialog
      .locator(".conversation-card form")
      .filter({ has: page.locator('[name="body"]') });
    fixture.failNextSend();
    await composer
      .locator('[name="body"]')
      .fill("Uncertain synthetic draft\nsecond line");
    await composer.locator('[type="submit"]').click();
    await expect(page.getByRole("alert")).toContainText(
      "Synthetic send outcome unavailable",
    );
    if (lang === "en") {
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await page.locator("header .system-chat").click();
      await dialog
        .getByRole("button", { name: /Saved private conversation/ })
        .click();
    }
    await expect(composer.locator('[name="body"]')).toHaveValue(
      "Uncertain synthetic draft\nsecond line",
    );
    await composer.locator('[type="submit"]').click();
    await expect(composer.locator('[name="body"]')).toHaveValue("");
    const sends = writes.filter((write) => write.path.endsWith("/messages"));
    expect(sends).toHaveLength(2);
    expect(sends[0].key).toBeTruthy();
    expect(sends[1]).toEqual(sends[0]);
    await page.screenshot({
      path: test.info().outputPath(`unified-chat-${lang}.png`),
      fullPage: true,
    });
  });
