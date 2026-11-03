import { expect, test } from "@playwright/test";
import type { Actor } from "../src/api";
import {
  sanitizeReceptionDrafts,
  type ReceptionDraft,
} from "../src/reception-state";

function actor(portal: "staff" | "guardian", restricted = false): Actor {
  return {
    id: "owner",
    portal,
    name: "Owner",
    permissions: [],
    applicationLevels: {},
    mustChangePassword: restricted,
  };
}

function pending(
  key: string,
  path: string,
  body: Record<string, unknown>,
  stage = "chat.create",
): ReceptionDraft {
  return {
    key,
    context: {
      patientId: body.patientId || "",
      guardianId: body.guardianId || "",
      threadId: "thread",
      visitId: "discard-clinical",
    },
    completedStages: [],
    versions: {},
    sections: {
      familyThread: { title: "Pending chat" },
      messageDraft: { text: "Pending message" },
      intake: { observations: "Discard clinical data" },
    },
    attempts: {
      [stage]: {
        idempotencyKey: "original-key",
        path,
        method: "POST",
        body,
        status: "uncertain",
      },
    },
  };
}

test("guardian auth refresh retains the uncertain message identity and removes unrelated clinical data", () => {
  const draft = pending(
    "family-message:thread",
    "/guardian/chat/thread/messages",
    { body: "Pending message" },
    "chat.message",
  );
  const ref = { current: { [draft.key]: draft } };
  sanitizeReceptionDrafts(ref, actor("guardian"));
  expect(ref.current[draft.key]?.attempts["chat.message"]?.idempotencyKey).toBe(
    "original-key",
  );
  expect(ref.current[draft.key]?.sections.messageDraft.text).toBe(
    "Pending message",
  );
  expect(ref.current[draft.key]?.sections.intake).toBeUndefined();
  expect(ref.current[draft.key]?.context.visitId).toBeUndefined();
});

for (const portal of ["staff", "guardian"] as const)
  test(`${portal} retains its scoped unified creation attempt across same-account refresh`, () => {
    const key = `unified-chat:create:${portal}:owner`;
    const body =
      portal === "guardian"
        ? {
            title: "Question",
            patientId: "child",
            destinationKind: "clinic",
            memberIds: [],
          }
        : { title: "Internal", memberIds: ["colleague"] };
    const draft = pending(key, `/${portal}/chat`, body);
    const ref = { current: { [key]: draft } };
    sanitizeReceptionDrafts(ref, actor(portal));
    expect(ref.current[key]?.attempts["chat.create"]?.idempotencyKey).toBe(
      "original-key",
    );
    expect(ref.current[key]?.attempts["chat.create"]?.body).toEqual(body);
    expect(ref.current[key]?.sections.intake).toBeUndefined();
  });

test("unified internal draft retention does not restore a patient-scoped staff creation after registry access is revoked", () => {
  const key = "unified-chat:create:staff:owner";
  const draft = pending(key, "/staff/chat", {
    title: "Family",
    patientId: "child",
    guardianId: "guardian",
  });
  const ref = { current: { [key]: draft } };
  sanitizeReceptionDrafts(ref, actor("staff"));
  expect(ref.current[key]?.attempts["chat.create"]).toBeUndefined();
});

for (const permissions of [[], ["chat.create"], ["*"]])
  test(`restricted accounts lose pending chat payloads with ${permissions.join() || "no grants"}`, () => {
    const key = "unified-chat:create:guardian:owner";
    const ref = {
      current: {
        [key]: pending(key, "/guardian/chat", {
          title: "Family",
          patientId: "child",
        }),
      },
    };
    sanitizeReceptionDrafts(ref, { ...actor("guardian", true), permissions });
    expect(ref.current[key]).toBeUndefined();
  });
