import { test, expect, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFile } from "node:fs/promises";

const keyResponse = {
  version: 1,
  userId: "owner",
  keyId: "abcdefghijklmnop",
  key: Buffer.alloc(32, 7).toString("base64url"),
};
const bundle = buildSync({
  stdin: {
    contents: `
import React from "react"; import {createRoot} from "react-dom/client";
import {DraftRecovery} from "./src/drafts/draft-recovery";
import {AppContext} from "./src/shared/ui";
import * as store from "./src/drafts/draft-recovery-store";
import {runReceptionAttempt} from "./src/reception/reception-command";
import {setCSRF,setLanguage} from "./src/shared/api";
const clinical={current:{}},reception={current:{}};
const root=createRoot(document.getElementById("root"));
const actor={id:"owner",name:"Synthetic",portal:"staff",permissions:["*"],mustChangePassword:false};
setCSRF("synthetic-session");setLanguage("en");
Object.assign(window,{...store,clinical,reception,actor,runReceptionAttempt,
notices:[],renderRecovery:(value=actor,lang="en",onOpen)=>root.render(React.createElement(AppContext.Provider,{value:{lang,t:k=>k,actor:value,online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false,drafts:clinical,receptionDrafts:reception,changed:()=>{},notify:()=>{}}},React.createElement(DraftRecovery,{actor:value,lang,clinical,reception,onOpen,notify:(...args)=>window.notices.push(args)})))});
`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
});

async function start(page: Page) {
  await page.route("http://127.0.0.1:39872/", (r) =>
    r.fulfill({
      body: '<!doctype html><div id="root"></div>',
      contentType: "text/html",
    }),
  );
  await page.route("**/api/v1/staff/drafts/key", (r) =>
    r.fulfill({ json: { data: keyResponse } }),
  );
  await page.goto("http://127.0.0.1:39872/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
}
async function seed(page: Page, reception = false, id = "previous-window") {
  await page.evaluate(
    async ({ response, reception, id }) => {
      const w = window as any,
        key = await w.importDraftKey(response, "owner");
      const attempt = {
        path: "/staff/patients/source/merge",
        method: "POST",
        idempotencyKey: "original-attempt-key",
        body: { targetId: "target", version: 1, reason: "Original" },
        status: "pending",
      };
      const snapshot = {
        clinical: {
          "patient|visit|note|new": {
            fields: { history: "Synthetic private draft" },
            medicines: [],
          },
        },
        reception: reception
          ? {
              "patient|visit": {
                key: "patient|visit",
                context: { patientId: "patient", visitId: "visit" },
                completedStages: [],
                versions: {},
                sections: { mergeFields: { reason: "Original" } },
                attempts: { "patient.merge": attempt },
              },
            }
          : {},
      };
      await w.storeDraft(
        await w.encryptDraft(
          key,
          {
            id,
            ownerId: "owner",
            keyId: response.keyId,
            updatedAt: Date.now(),
          },
          snapshot,
        ),
      );
    },
    { response: keyResponse, reception, id },
  );
}

test("an earlier real draft stays behind a compact review control across reload", async ({
  page,
}) => {
  await start(page);
  await seed(page);
  await page.evaluate(() => (window as any).renderRecovery());
  const review = page.getByRole("button", {
    name: "Unsaved Work",
    exact: true,
  });
  await expect(review).toBeVisible();
  await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
  await review.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await reloadRecovery(page);
  await expect(review).toBeVisible();
  await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
  expect(
    await page.evaluate(
      async () => (await (window as any).storedDrafts("owner")).length,
    ),
  ).toBe(1);
});

test.describe("recovery date and time display", () => {
  test.use({ timezoneId: "America/Los_Angeles" });
  for (const lang of ["ar", "en"] as const) {
    test(`${lang} recovery uses Western digits and Cairo time and closes after restoration`, async ({
      page,
    }) => {
      await start(page);
      await page.clock.install({ time: new Date("2026-11-15T07:46:16Z") });
      await seed(page);
      await page.evaluate((lang) => {
        const w = window as any;
        w.renderRecovery(w.actor, lang);
      }, lang);
      await openRecovery(page, lang);
      const notice = page.locator(".draft-recovery-notice");
      const time = notice.locator("time");
      await expect(time).toContainText(
        lang === "ar" ? "2026/11/15" : "15/11/2026",
      );
      await expect(time).toContainText("09:46");
      await expect(notice).not.toContainText(/[٠-٩۰-۹]/);
      await page
        .getByRole("button", {
          name: lang === "ar" ? "أكمل" : "Continue",
          exact: true,
        })
        .click();
      await expect(notice).toHaveCount(0);
      await expect
        .poll(() =>
          page.evaluate(
            async () => (await (window as any).storedDrafts("owner")).length,
          ),
        )
        .toBe(1);
    });
  }
});

async function reloadRecovery(page: Page) {
  await page.reload();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const prepared = page.waitForResponse("**/api/v1/staff/drafts/key");
  await page.evaluate(() => (window as any).renderRecovery());
  await prepared;
}

async function openRecovery(page: Page, lang = "en") {
  await page
    .getByRole("button", {
      name: lang === "ar" ? "عمل غير محفوظ" : "Unsaved Work",
      exact: true,
    })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
}

test("recovery cards separate the uncertain save from the actions in both layouts", async ({
  page,
}, testInfo) => {
  await start(page);
  await seed(page);
  await seed(page, true, "unconfirmed-window");
  await page.route("**/api/v1/staff/command-receipts/*", (route) =>
    route.fulfill({ json: { data: { status: "unresolved" } } }),
  );
  await page.route("**/api/v1/staff/patients/patient", (route) =>
    route.fulfill({
      json: { data: { name: "ليلى أحمد محمد عبد الرحمن · Layla Ahmed" } },
    }),
  );
  const css = await Promise.all(
    [
      "shared/design-system.css",
      "style.css",
      "shared/modal.css",
      "shared/action-button.css",
      "drafts/draft-recovery.css",
    ].map((file) =>
      readFile(new URL(`../src/${file}`, import.meta.url), "utf8"),
    ),
  );
  await page.addStyleTag({ content: css.join("\n") });
  const dialog = page.getByRole("dialog");
  const cards = dialog.locator(".draft-recovery-item");

  for (const { lang, width, height, theme } of [
    { lang: "ar", width: 1200, height: 850, theme: "light" },
    { lang: "ar", width: 360, height: 480, theme: "dark" },
    { lang: "en", width: 390, height: 600, theme: "light" },
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(
      ({ lang, theme }) => {
        document.documentElement.lang = lang;
        document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
        document.documentElement.dataset.theme = theme;
        const w = window as any;
        w.renderRecovery(w.actor, lang);
      },
      { lang, theme },
    );
    await openRecovery(page, lang);
    await expect(dialog.locator(".modal-subtitle")).toBeVisible();
    await expect(cards).toHaveCount(2);
    await expect(dialog.locator(".draft-recovery-warning")).toHaveCount(1);

    const uncertain = cards.filter({
      has: page.locator(".draft-recovery-warning"),
    });
    await expect(uncertain).toContainText("Layla Ahmed");
    const continueButton = uncertain.getByRole("button", {
      name: lang === "ar" ? "أكمل" : "Continue",
      exact: true,
    });
    await expect(continueButton).toHaveAccessibleDescription(
      lang === "ar" ? /راجع سجل المريض/ : /Check the patient's record/,
    );
    const warning = (await uncertain
      .locator(".draft-recovery-warning")
      .boundingBox())!;
    const actions = (await uncertain
      .locator(".draft-recovery-actions")
      .boundingBox())!;
    expect(actions.y).toBeGreaterThanOrEqual(warning.y + warning.height);
    expect(
      await dialog
        .locator(".modal-content")
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    ).toBe(true);
    await dialog.screenshot({
      path: testInfo.outputPath(`draft-recovery-${lang}-${width}-${theme}.png`),
    });
    await continueButton.scrollIntoViewIfNeeded();
    await expect(continueButton).toBeInViewport();
    await expect(
      dialog.getByRole("button", { name: lang === "ar" ? "إغلاق" : "Close" }),
    ).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: lang === "ar" ? "عمل غير محفوظ" : "Unsaved Work",
        exact: true,
      }),
    ).toBeFocused();
  }
});

async function idleWorkspace(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    w.clinical.current = {
      "patient|profile": {
        fields: {},
        medicines: [],
        extra: {
          allergy: "recorded",
          allergies: [{ name: "Saved allergy" }],
          historyAnswers: { history: "Already saved on the server" },
          dirtySections: {},
        },
      },
      "patient|visit|note|new": {
        fields: {},
        medicines: [
          { name: "", amount: "", unit: "", schedule: "", duration: "" },
        ],
      },
    };
    const draft = (
      key: string,
      sections: any,
      versions = {},
      attempts = {},
      completedStages: string[] = [],
    ) => ({
      key,
      context: { patientId: "patient" },
      sections,
      versions,
      attempts,
      completedStages,
    });
    w.reception.current = {
      "patient-file": draft("patient-file", {
        fileContext: { tab: "history" },
      }),
      "patient-merge:": draft("patient-merge:", { mergeFields: {} }),
      "registration:new": draft("registration:new", {
        arrival: { paymentMode: "later" },
        booking: { paymentMode: "later" },
      }),
      "preparation:patient": draft(
        "preparation:patient",
        { registration: { doctorNote: "Already saved" } },
        { registration: 3 },
      ),
      "finished-merge": draft(
        "finished-merge",
        { mergeFields: { reason: "Saved merge" } },
        {},
        {
          "patient.merge": {
            path: "/staff/patients/source/merge",
            method: "POST",
            body: {},
            idempotencyKey: "finished",
            status: "confirmed",
          },
        },
        ["patient.merge"],
      ),
    };
  });
}

test("untouched forms and completed commands never become recovery drafts after reload", async ({
  page,
}) => {
  await start(page);
  await idleWorkspace(page);
  await page.evaluate(() => (window as any).renderRecovery());
  // Wait for the first save and a later autosave, so an empty initial render cannot pass.
  await page.waitForTimeout(1300);
  expect(
    await page.evaluate(
      async () => (await (window as any).storedDrafts("owner")).length,
    ),
  ).toBe(0);
  await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
  await reloadRecovery(page);
  await page.waitForTimeout(1100);
  await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
});

test("legacy empty copies are removed without an unavailable-draft warning", async ({
  page,
}) => {
  await start(page);
  await idleWorkspace(page);
  await page.evaluate(async (response) => {
    const w = window as any,
      key = await w.importDraftKey(response, "owner");
    await w.storeDraft(
      await w.encryptDraft(
        key,
        {
          id: "old-idle-window",
          ownerId: "owner",
          keyId: response.keyId,
          updatedAt: Date.now(),
        },
        { clinical: w.clinical.current, reception: w.reception.current },
      ),
    );
    w.clinical.current = {};
    w.reception.current = {};
    w.renderRecovery();
  }, keyResponse);
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await (window as any).storedDrafts("owner")).length,
      ),
    )
    .toBe(0);
  await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
});

test("real edits are encrypted quietly and remain available after reload", async ({
  page,
}) => {
  await start(page);
  await page.evaluate(() => {
    const w = window as any;
    w.clinical.current = {
      note: { fields: { history: "Unsaved deliberate input" }, medicines: [] },
    };
    w.renderRecovery();
  });
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await (window as any).storedDrafts("owner")).length,
      ),
    )
    .toBe(1);
  await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
  await reloadRecovery(page);
  await openRecovery(page);
  await expect(
    page.getByRole("button", { name: "Continue", exact: true }),
  ).toBeVisible();
});

test("deleting an earlier draft also removes duplicate copies and stays deleted after reload", async ({
  page,
}) => {
  await start(page);
  await seed(page);
  await page.evaluate(async (response) => {
    const w = window as any,
      key = await w.importDraftKey(response, "owner");
    const [envelope] = await w.storedDrafts("owner");
    const snapshot = await w.decryptDraft(
      key,
      envelope,
      "owner",
      response.keyId,
    );
    await w.storeDraft(
      await w.encryptDraft(
        key,
        {
          id: "duplicate-window",
          ownerId: "owner",
          keyId: response.keyId,
          updatedAt: Date.now(),
        },
        snapshot,
      ),
    );
    w.renderRecovery();
  }, keyResponse);
  await openRecovery(page);
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await (window as any).storedDrafts("owner")).length,
      ),
    )
    .toBe(0);
  await reloadRecovery(page);
  await page.waitForTimeout(1100);
  await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
});

test("restoring real input replaces an untouched form cache for the same patient", async ({
  page,
}) => {
  await start(page);
  await seed(page);
  await idleWorkspace(page);
  await page.evaluate(() => (window as any).renderRecovery());
  await openRecovery(page);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  expect(
    await page.evaluate(
      () =>
        (window as any).clinical.current["patient|visit|note|new"].fields
          .history,
    ),
  ).toBe("Synthetic private draft");
  await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
});

for (const kind of [
  "cleared clinical field",
  "cleared booking field",
  "unresolved command",
  "outcome review marker",
]) {
  test(`${kind} remains recoverable even without nonblank inputs`, async ({
    page,
  }) => {
    await start(page);
    await page.evaluate((kind) => {
      const w = window as any;
      if (kind === "cleared clinical field") {
        w.clinical.current = {
          note: { fields: { history: "" }, medicines: [] },
        };
      } else {
        const draft: any = {
          key: "work",
          context: { patientId: "patient" },
          completedStages: [],
          sections: {},
          versions: {},
          attempts: {},
        };
        if (kind === "cleared booking field") {
          draft.sections.booking = { doctorNote: "" };
          draft.versions["dirty:booking"] = 1;
        } else if (kind === "outcome review marker") {
          draft.versions["reviewRequired:patient.merge"] = 1;
        } else {
          draft.attempts["patient.merge"] = {
            path: "/staff/patients/source/merge",
            method: "POST",
            body: {},
            idempotencyKey: "unresolved-only",
            status: "uncertain",
          };
        }
        w.reception.current = { work: draft };
      }
      w.renderRecovery();
    }, kind);
    await expect
      .poll(() =>
        page.evaluate(
          async () => (await (window as any).storedDrafts("owner")).length,
        ),
      )
      .toBe(1);
    await reloadRecovery(page);
    await openRecovery(page);
    await expect(
      page.getByRole("button", { name: "Continue", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
    const work = await page.evaluate(() => ({
      clinical: (window as any).clinical.current,
      reception: (window as any).reception.current,
    }));
    if (kind === "cleared clinical field")
      expect(work.clinical.note.fields.history).toBe("");
    else expect(Object.keys(work.reception)).toEqual(["work"]);
  });
}

test("a failed deletion keeps the recovery action available until storage succeeds", async ({
  page,
}) => {
  await start(page);
  await seed(page);
  await page.evaluate(() => (window as any).renderRecovery());
  await openRecovery(page);
  const remove = page.getByRole("button", {
    name: "Discard",
    exact: true,
  });
  await expect(remove).toBeVisible();
  await page.evaluate(() => {
    const w = window as any;
    w.originalDelete = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = () => {
      throw new Error("Storage unavailable");
    };
  });
  await remove.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(remove).toBeEnabled();
  expect(
    await page.evaluate(
      async () => (await (window as any).storedDrafts("owner")).length,
    ),
  ).toBe(1);
  await page.evaluate(() => {
    IDBObjectStore.prototype.delete = (window as any).originalDelete;
  });
  await remove.click();
  await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
  expect(
    await page.evaluate(
      async () => (await (window as any).storedDrafts("owner")).length,
    ),
  ).toBe(0);
});

test("unavailable recovery does not put a warning above an untouched workspace", async ({
  page,
}) => {
  await start(page);
  await page.route("**/api/v1/staff/drafts/key", (route) =>
    route.fulfill({
      status: 503,
      json: { error: { code: "unavailable", message: "Unavailable" } },
    }),
  );
  await page.evaluate(() => (window as any).renderRecovery());
  await page.waitForResponse("**/api/v1/staff/drafts/key");
  await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
});

test("recovery failure warns once for entered work and ignores a blank medicine row", async ({
  page,
}) => {
  await start(page);
  await page.route("**/api/v1/staff/drafts/key", (route) =>
    route.fulfill({
      status: 503,
      json: { error: { code: "unavailable", message: "Unavailable" } },
    }),
  );
  const failed = page.waitForResponse("**/api/v1/staff/drafts/key");
  await page.evaluate(() => {
    const w = window as any;
    w.clinical.current = {
      draft: {
        fields: {},
        medicines: [
          { name: "", amount: "", unit: "", schedule: "", duration: "" },
        ],
      },
    };
    w.renderRecovery();
  });
  await failed;
  await page.waitForTimeout(1100);
  expect(await page.evaluate(() => (window as any).notices.length)).toBe(0);
  await page.evaluate(
    () =>
      ((window as any).clinical.current.draft.medicines[0].name =
        "Entered medicine"),
  );
  await expect
    .poll(() => page.evaluate(() => (window as any).notices.length))
    .toBe(1);
  await page.waitForTimeout(1100);
  expect(await page.evaluate(() => (window as any).notices.length)).toBe(1);
  await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
});

test("temporary key failure recovers without reloading or losing the open draft", async ({
  page,
}) => {
  await start(page);
  let reads = 0;
  await page.route("**/api/v1/staff/drafts/key", (route) =>
    ++reads === 1
      ? route.fulfill({
          status: 503,
          json: { error: { code: "unavailable", message: "Unavailable" } },
        })
      : route.fulfill({ json: { data: keyResponse } }),
  );
  await page.evaluate(() => {
    const w = window as any;
    w.clinical.current = {
      draft: { fields: { history: "Keep the entered work" }, medicines: [] },
    };
    w.renderRecovery();
  });
  await expect
    .poll(
      () =>
        page.evaluate(
          async () => (await (window as any).storedDrafts("owner")).length,
        ),
      { timeout: 6500 },
    )
    .toBe(1);
  expect(reads).toBe(2);
  expect(
    await page.evaluate(
      () => (window as any).clinical.current.draft.fields.history,
    ),
  ).toBe("Keep the entered work");
});

test("reconnecting the backend resumes recovery after exhausted initial attempts", async ({
  page,
}) => {
  await start(page);
  let reads = 0,
    available = false;
  await page.route("**/api/v1/staff/drafts/key", (route) => {
    reads++;
    return available
      ? route.fulfill({ json: { data: keyResponse } })
      : route.fulfill({
          status: 404,
          json: { error: { code: "not_found", message: "Unavailable" } },
        });
  });
  await page.evaluate(() => {
    const w = window as any;
    w.clinical.current = {
      draft: {
        fields: { history: "Keep draft across server restart" },
        medicines: [],
      },
    };
    w.renderRecovery();
  });
  await expect.poll(() => reads, { timeout: 6500 }).toBe(3);
  available = true;
  await page.evaluate(() =>
    window.dispatchEvent(new Event("praxisrx-live-connected")),
  );
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await (window as any).storedDrafts("owner")).length,
      ),
    )
    .toBe(1);
  expect(reads).toBe(4);
});

for (const outcome of ["committed", "unresolved", "unavailable"] as const) {
  test(`recovered request receipt review is read-only and reports ${outcome} honestly`, async ({
    page,
  }) => {
    await start(page);
    await seed(page, true);
    let checks = 0;
    await page.route("**/api/v1/staff/command-receipts/*", (route) => {
      expect(route.request().method()).toBe("GET");
      checks++;
      return outcome === "unavailable"
        ? route.fulfill({
            status: 403,
            json: {
              error: { code: "forbidden", message: "Access unavailable" },
            },
          })
        : route.fulfill({ json: { data: { status: outcome } } });
    });
    await page.evaluate(() => (window as any).renderRecovery());
    await openRecovery(page);
    // The check runs by itself, once, before the prompt is offered.
    expect(checks).toBe(1);
    const warning = page.locator(".draft-recovery-warning");
    if (outcome === "committed") await expect(warning).toHaveCount(0);
    else await expect(warning).toBeVisible();
    // The receipt check alone restores nothing and replays nothing.
    expect(
      await page.evaluate(() => Object.keys((window as any).reception.current)),
    ).toEqual([]);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
    const restored = await page.evaluate(
      () => (window as any).reception.current,
    );
    if (outcome === "committed")
      // The merge was recorded; only the clinical note still needs the user.
      expect(Object.keys(restored)).toEqual([]);
    else
      expect(restored["patient|visit"].attempts["patient.merge"].status).toBe(
        "uncertain",
      );
    expect(checks).toBe(1);
  });
}

test("a copy whose only work was a recorded command is retired without a prompt", async ({
  page,
}) => {
  await start(page);
  await page.route("**/api/v1/staff/command-receipts/*", (route) =>
    route.fulfill({ json: { data: { status: "committed" } } }),
  );
  await page.evaluate(async (response) => {
    const w = window as any,
      key = await w.importDraftKey(response, "owner");
    await w.storeDraft(
      await w.encryptDraft(
        key,
        {
          id: "committed-only",
          ownerId: "owner",
          keyId: response.keyId,
          updatedAt: Date.now(),
        },
        {
          clinical: {},
          reception: {
            "patient|visit": {
              key: "patient|visit",
              context: { patientId: "patient", visitId: "visit" },
              completedStages: [],
              versions: {},
              sections: { mergeFields: { reason: "Original" } },
              attempts: {
                "patient.merge": {
                  path: "/staff/patients/source/merge",
                  method: "POST",
                  idempotencyKey: "recorded-attempt",
                  body: {},
                  status: "pending",
                },
              },
            },
          },
        },
      ),
    );
    w.renderRecovery();
  }, keyResponse);
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await (window as any).storedDrafts("owner")).length,
      ),
    )
    .toBe(0);
  await expect(
    page.getByRole("button", { name: "Unsaved Work", exact: true }),
  ).toHaveCount(0);
});

test("the prompt names the patient and screen and opens the patient on continue", async ({
  page,
}) => {
  await start(page);
  await seed(page);
  await page.route("**/api/v1/staff/patients/patient", (route) =>
    route.fulfill({
      json: { data: { id: "patient", name: "Synthetic Child" } },
    }),
  );
  await page.evaluate(() => {
    const w = window as any;
    w.opened = [];
    w.renderRecovery(w.actor, "en", (...args: unknown[]) =>
      w.opened.push(args),
    );
  });
  await openRecovery(page);
  const notice = page.locator(".draft-recovery-notice");
  await expect(notice).toContainText("Synthetic Child");
  await expect(notice).toContainText("Visit Notes");
  await expect(notice).not.toContainText("Synthetic private draft");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).opened)).toEqual([
    [
      ["clinical", "patient-file"],
      {
        patientId: "patient",
        patientName: "Synthetic Child",
        visitId: "visit",
        appointmentId: "",
      },
    ],
  ]);
});

test("an earlier copy with an obsolete key is visibly unavailable and never treated as an empty successful recovery", async ({
  page,
}) => {
  await start(page);
  await seed(page);
  await page.route("**/api/v1/staff/drafts/key", (route) =>
    route.fulfill({
      json: { data: { ...keyResponse, keyId: "qrstuvwxyzABCDEF" } },
    }),
  );
  await page.evaluate(() => (window as any).renderRecovery());
  await openRecovery(page);
  await expect(
    page.getByText(
      "An earlier copy could not be opened with your current access, so it was not restored. Your current work is not affected.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Synthetic private draft", { exact: true }),
  ).toHaveCount(0);
});

test("encrypted draft reload offers explicit recovery and never sends a clinical command", async ({
  page,
}) => {
  await start(page);
  await page.evaluate(() => {
    const w = window as any;
    w.clinical.current = {
      "patient|visit|note|new": {
        fields: { history: "Synthetic private draft" },
        medicines: [],
      },
    };
    w.renderRecovery();
  });
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await (window as any).storedDrafts("owner")).length,
      ),
    )
    .toBe(1);
  const stored = await page.evaluate(async () => {
    const w = window as any,
      rows = await w.storedDrafts("owner");
    return {
      metadata: JSON.stringify(rows),
      storage: JSON.stringify(localStorage),
      exportable: (
        await w.importDraftKey(
          {
            version: 1,
            userId: "owner",
            keyId: "abcdefghijklmnop",
            key: "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc",
          },
          "owner",
        )
      ).extractable,
    };
  });
  expect(stored.metadata).not.toContain("Synthetic private draft");
  expect(stored.storage).not.toContain("Synthetic private draft");
  expect(stored.exportable).toBe(false);
  await page.reload();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  let commands = 0;
  await page.route("**/api/v1/**", (r) => {
    if (r.request().method() !== "GET") commands++;
    return r.fallback();
  });
  await page.evaluate(() => (window as any).renderRecovery());
  await openRecovery(page);
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
  expect(
    await page.evaluate(() => Object.keys((window as any).clinical.current)),
  ).toEqual([]);
  await page.getByRole("button", { name: "Continue" }).click();
  expect(
    await page.evaluate(
      () =>
        (window as any).clinical.current["patient|visit|note|new"].fields
          .history,
    ),
  ).toBe("Synthetic private draft");
  expect(commands).toBe(0);
});

test("restored unresolved commands cannot acquire a new session and silently replay", async ({
  page,
}) => {
  await start(page);
  await seed(page, true);
  let commands = 0;
  await page.route("**/api/v1/staff/patients/source/merge", (r) => {
    commands++;
    return r.fulfill({ json: { data: { canonicalId: "target" } } });
  });
  await page.evaluate(() => (window as any).renderRecovery());
  await openRecovery(page);
  await page.getByRole("button", { name: "Continue" }).click();
  const result = await page.evaluate(async () => {
    const w = window as any,
      attempt = w.reception.current["patient|visit"].attempts["patient.merge"];
    try {
      await w.runReceptionAttempt(attempt);
      return "replayed";
    } catch (e) {
      return (e as any).code;
    }
  });
  expect(result).toBe("command_recovered_review_required");
  expect(commands).toBe(0);
});

test("revoked permissions remove the recovery prompt and prevent restoring clinical content", async ({
  page,
}) => {
  await start(page);
  await seed(page);
  await page.evaluate(() => (window as any).renderRecovery());
  await openRecovery(page);
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
  await page.evaluate(() => {
    const w = window as any;
    w.renderRecovery({ ...w.actor, permissions: [] });
  });
  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).clinical.current)).toEqual(
    {},
  );
  expect(
    await page.evaluate(async () =>
      (await (window as any).storedDrafts("owner")).some(
        (row: any) => row.id === "previous-window",
      ),
    ),
  ).toBe(true);
  await page.evaluate(() => (window as any).renderRecovery());
  await openRecovery(page);
  await expect(
    page.getByRole("button", { name: "Continue", exact: true }),
  ).toBeVisible();
});

test("logout during encryption cannot recreate a deleted window snapshot", async ({
  page,
}) => {
  await start(page);
  await page.evaluate(() => {
    const w = window as any,
      encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    crypto.subtle.encrypt = async (
      ...args: Parameters<SubtleCrypto["encrypt"]>
    ) => {
      const encrypted = await encrypt(...args);
      w.encryptionHeld = true;
      await new Promise<void>((resolve) => {
        w.releaseEncryption = resolve;
      });
      return encrypted;
    };
    w.clinical.current = {
      "patient|visit|note|new": {
        fields: { history: "Synthetic private draft" },
        medicines: [],
      },
    };
    w.renderRecovery();
  });
  await page.waitForFunction(() => (window as any).encryptionHeld);
  await page.evaluate(() => (window as any).renderRecovery(null));
  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);
  await page.evaluate(() => (window as any).releaseEncryption());
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await (window as any).storedDrafts("owner")).length,
      ),
    )
    .toBe(0);
  await page.waitForTimeout(250);
  expect(
    await page.evaluate(
      async () => (await (window as any).storedDrafts("owner")).length,
    ),
  ).toBe(0);
});

test("encrypted storage rejects growth beyond the aggregate byte limit", async ({
  page,
}) => {
  await start(page);
  const result = await page.evaluate(async (response) => {
    const w = window as any,
      key = await w.importDraftKey(response, "owner");
    const make = (id: string) =>
      w.encryptDraft(
        key,
        { id, ownerId: "owner", keyId: response.keyId, updatedAt: Date.now() },
        { clinical: { text: "x".repeat(1100 * 1024) } },
      );
    await w.storeDraft(await make("one"));
    try {
      await w.storeDraft(await make("two"));
      return "unbounded";
    } catch (e) {
      return (e as Error).message;
    }
  }, keyResponse);
  expect(result).toBe("draft_limit");
});

test("account ownership, authenticated metadata, expired records and ciphertext tampering fail closed", async ({
  page,
}) => {
  await start(page);
  const result = await page.evaluate(async (response) => {
    const w = window as any,
      key = await w.importDraftKey(response, "owner"),
      now = Date.now();
    const envelope = await w.encryptDraft(
      key,
      {
        id: "synthetic",
        ownerId: "owner",
        keyId: response.keyId,
        updatedAt: now,
      },
      { clinical: {}, reception: {} },
    );
    const cases = [
      () => w.decryptDraft(key, envelope, "another", response.keyId),
      () => w.decryptDraft(key, envelope, "owner", "ponmlkjihgfedcba"),
      () =>
        w.decryptDraft(
          key,
          { ...envelope, updatedAt: now - 1 },
          "owner",
          response.keyId,
        ),
      () =>
        w.decryptDraft(
          key,
          envelope,
          "owner",
          response.keyId,
          now + 24 * 60 * 60 * 1000 + 1,
        ),
      () =>
        w.decryptDraft(
          key,
          { ...envelope, ciphertext: new ArrayBuffer(32) },
          "owner",
          response.keyId,
        ),
    ];
    return Promise.all(
      cases.map(async (run) => {
        try {
          await run();
          return false;
        } catch {
          return true;
        }
      }),
    );
  }, keyResponse);
  expect(result).toEqual([true, true, true, true, true]);
});

test("restoring an earlier snapshot preserves a newer draft already open for the same patient", async ({
  page,
}) => {
  await start(page);
  await seed(page);
  await page.evaluate(() => {
    const w = window as any;
    w.clinical.current = {
      "patient|visit|note|new": {
        fields: { history: "Newer deliberate input" },
        medicines: [],
      },
    };
    w.renderRecovery();
  });
  await openRecovery(page);
  await page.getByRole("button", { name: "Continue" }).click();
  expect(
    await page.evaluate(
      () =>
        (window as any).clinical.current["patient|visit|note|new"].fields
          .history,
    ),
  ).toBe("Newer deliberate input");
});

test("concurrent window snapshots cannot bypass the 32-record storage bound", async ({
  page,
}) => {
  await start(page);
  const result = await page.evaluate(async (response) => {
    const w = window as any,
      key = await w.importDraftKey(response, "owner");
    const writes = await Promise.allSettled(
      Array.from({ length: 33 }, async (_, i) =>
        w.storeDraft(
          await w.encryptDraft(
            key,
            {
              id: "window-" + i,
              ownerId: "owner",
              keyId: response.keyId,
              updatedAt: Date.now(),
            },
            { clinical: {}, reception: {} },
          ),
        ),
      ),
    );
    return {
      accepted: writes.filter((result) => result.status === "fulfilled").length,
      rejected: writes
        .filter((result) => result.status === "rejected")
        .map((result) => (result as PromiseRejectedResult).reason.message),
      count: (await w.storedDrafts("owner")).length,
    };
  }, keyResponse);
  expect(result).toEqual({
    accepted: 32,
    rejected: ["draft_limit"],
    count: 32,
  });
});

test("unsaved file contents are rejected explicitly instead of being silently recovered as an empty object", async ({
  page,
}) => {
  await start(page);
  const result = await page.evaluate(async (response) => {
    const w = window as any,
      key = await w.importDraftKey(response, "owner");
    try {
      await w.encryptDraft(
        key,
        {
          id: "file-draft",
          ownerId: "owner",
          keyId: response.keyId,
          updatedAt: Date.now(),
        },
        { file: new File(["Synthetic unsaved attachment"], "synthetic.txt") },
      );
      return "silently-dropped";
    } catch (e) {
      return (e as Error).message;
    }
  }, keyResponse);
  expect(result).toBe("draft_file_not_restorable");
});
