import { useOperationFeedback } from "./operation-feedback";
import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { useEffect, useRef, useState } from "react";
import { useApplicationGate } from "./application-access";
import { api, type Row } from "./api";
import { Card, Empty, State, useApp, useResource } from "./ui";
import { PatientSearch, PatientIdentity } from "./patient-search";
import { Conversation } from "./communication";
import { receptionCapabilities } from "./reception-model";
import { hasOperation } from "./permissions";
import { commandAttempt, type ReceptionDraft } from "./reception-state";
import {
  runReceptionAttempt,
  isReceptionAttemptRunning,
} from "./reception-command";
import "./reception-apps.css";
export function FamilyMessages({ clinic }: { clinic: Row }) {
  const applicationWritable = useApplicationGate();
  const {
      actor,
      lang,
      workflowContext,
      receptionDrafts,
      receptionAccessPending,
      online,
      changed,
    } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor),
    owner = useRef(actor?.id).current;
  const selectionKey = "family-messages:selection",
    saved =
      receptionDrafts.current[selectionKey] ||
      (receptionDrafts.current[selectionKey] = {
        key: selectionKey,
        context: {},
        completedStages: [],
        versions: {},
        sections: { familySelection: {} },
        attempts: {},
      });
  const [patient, setPatient] = useState<Row | null>(
      c.registryRead
        ? saved.sections.familySelection?.patient ||
            (workflowContext?.patientId
              ? {
                  id: workflowContext.patientId,
                  name: workflowContext.patientName,
                }
              : null)
        : null,
    ),
    [selected, setSelected] = useState<Row | null>(
      saved.sections.familyThread?.thread || null,
    ),
    [busy, setBusy] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback(),
    [, render] = useState(0),
    mounted = useRef(true),
    live = useRef({ actor, c, patient, receptionAccessPending });
  live.current = { actor, c, patient, receptionAccessPending };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (receptionDrafts.current[selectionKey] === saved) {
      if (c.registryRead) saved.sections.familySelection = { patient };
      saved.sections.familyThread = { thread: selected };
    }
  }, [patient, selected, c.registryRead]);
  const key = `family-create:${patient?.id || ""}`,
    draft: ReceptionDraft =
      receptionDrafts.current[key] ||
      (receptionDrafts.current[key] = {
        key,
        context: { patientId: patient?.id },
        completedStages: [],
        versions: {},
        sections: { messageCreate: {} },
        attempts: {},
      }),
    fields = draft.sections.messageCreate || {},
    attempt = draft.attempts["chat.create"],
    unresolved =
      !!attempt &&
      (attempt.status === "uncertain" ||
        isReceptionAttemptRunning(attempt) ||
        (attempt.status === "confirmed" &&
          !draft.completedStages.includes(attempt.idempotencyKey)));
  const threads = useResource<Row[]>(
      c.messaging && !receptionAccessPending
        ? "/staff/chat" +
            (c.registryRead && patient
              ? "?patientId=" + encodeURIComponent(patient.id)
              : "")
        : null,
    ),
    recipients = useResource<Row[]>(
      c.messaging && c.registryRead && patient && !receptionAccessPending
        ? "/staff/chat/recipients?patientId=" + encodeURIComponent(patient.id)
        : null,
    );
  const owns = () =>
    mounted.current &&
    live.current.actor?.id === owner &&
    hasOperation(live.current.actor, "chat.create") &&
    live.current.c.registryRead &&
    !live.current.receptionAccessPending &&
    live.current.patient?.id === patient?.id &&
    receptionDrafts.current[key] === draft;
  const update = (name: string, value: string) => {
    draft.sections.messageCreate = { ...fields, [name]: value };
    render((n) => n + 1);
  };
  const create = async () => {
    if (
      !owns() ||
      !applicationWritable("chat") ||
      busy ||
      !online ||
      !patient ||
      (!unresolved && (!fields.title?.trim() || !fields.guardianId))
    )
      return;
    setBusy(true);
    setError("");
    try {
      if (!unresolved) {
        const current = await api<Row[]>(
          "/staff/chat/recipients?patientId=" + encodeURIComponent(patient.id),
        );
        if (!owns()) return;
        if (
          !current.some(
            (g) => g.id === fields.guardianId && g.patientId === patient.id,
          )
        )
          throw new Error(
            ar
              ? "راجع رابط المتلقي الحالي"
              : "Review the current recipient binding",
          );
      }
      const next = unresolved
        ? attempt!
        : commandAttempt(attempt, "/staff/chat", "POST", {
            patientId: patient.id,
            guardianId: fields.guardianId,
            title: fields.title.trim(),
            memberIds: [],
          });
      draft.attempts["chat.create"] = next;
      const result = await runReceptionAttempt<Row>(next);
      if (!owns()) return;
      const current = await api<Row>(
        "/staff/chat/" + encodeURIComponent(result.id),
      );
      if (!owns()) return;
      if (
        current.patientId !== next.body.patientId ||
        current.guardianId !== next.body.guardianId
      )
        throw new Error(
          ar
            ? "راجع المحادثة الحالية قبل المتابعة"
            : "Review the current conversation before continuing",
        );
      draft.completedStages.push(next.idempotencyKey);
      delete draft.attempts["chat.create"];
      draft.sections.messageCreate = {};
      setSelected(current);
      threads.reload();
      changed();
    } catch (e) {
      if (owns()) reportError(e);
    } finally {
      if (mounted.current) {
        setBusy(false);
        render((n) => n + 1);
      }
    }
  };
  if (!c.messaging) return null;
  return (
    <section className="family-messages reception-app-panel">
      <p>
        {ar
          ? "رسائل داخل بوابة ولي الأمر؛ راجع المريض والمتلقي قبل الإرسال."
          : "Messages inside the guardian portal; review the patient and recipient before sending."}
      </p>
      {c.registryRead ? (
        <fieldset
          className="reception-family-selection"
          disabled={busy || unresolved || receptionAccessPending}
        >
          <legend>{ar ? "المريض" : "Patient"}</legend>
          <PatientSearch
            value={patient?.name || ""}
            onSelect={(p) => {
              setPatient(p);
              setSelected(null);
              setError("");
            }}
            onNew={() => {}}
            showNew={false}
          />
          {patient && <PatientIdentity patient={patient} />}
          <button
            type="button"
            onClick={() => {
              setPatient(null);
              setSelected(null);
            }}
          >
            {ar ? "كل محادثاتي" : "All my conversations"}
          </button>
        </fieldset>
      ) : (
        <p className="callout">
          {ar
            ? "اختيار مريض جديد يحتاج صلاحية قراءة سجل المرضى"
            : "New patient selection requires patient registry access"}
        </p>
      )}
      {patient && c.registryRead && (
        <Card
          className="reception-family-create"
          title={ar ? "محادثة جديدة مع الأسرة" : "New family conversation"}
        >
          <State resource={recipients}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <fieldset
                disabled={
                  busy ||
                  unresolved ||
                  receptionAccessPending ||
                  !applicationWritable("chat")
                }
              >
                <label>
                  <span>
                    {ar ? "جهة اتصال أسرة متحققة" : "Verified family recipient"}
                    <RequiredMark />
                  </span>
                  <select
                    aria-label={
                      ar ? "جهة اتصال أسرة متحققة" : "Verified family recipient"
                    }
                    required
                    value={fields.guardianId || ""}
                    onChange={(e) => update("guardianId", e.target.value)}
                  >
                    <option value="" data-field-placeholder="true">
                      {ar ? "اختر المتلقي" : "Choose recipient"}
                    </option>
                    {recipients.data?.map((g) => (
                      <option key={g.id + g.relationship} value={g.id}>
                        {g.name} · {g.relationship}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>
                    {ar ? "عنوان المحادثة" : "Conversation title"}
                    <RequiredMark />
                  </span>
                  <input
                    aria-label={ar ? "عنوان المحادثة" : "Conversation title"}
                    placeholder={fieldPlaceholder(
                      ar ? "عنوان المحادثة" : "Conversation title",
                      "text",
                    )}
                    required
                    maxLength={200}
                    value={fields.title || ""}
                    onChange={(e) => update("title", e.target.value)}
                  />
                </label>
              </fieldset>
              <button
                disabled={
                  busy ||
                  !online ||
                  !applicationWritable("chat") ||
                  receptionAccessPending ||
                  (!unresolved && (!fields.guardianId || !fields.title?.trim()))
                }
              >
                {unresolved && !busy
                  ? ar
                    ? "إعادة نفس محاولة إنشاء المحادثة"
                    : "Retry same conversation creation"
                  : ar
                    ? "إنشاء المحادثة بعد المراجعة"
                    : "Create reviewed conversation"}
              </button>
            </form>
          </State>
        </Card>
      )}
      <div className="chat-layout">
        <Card title={ar ? "محادثاتي" : "My conversations"}>
          <State resource={threads}>
            {threads.data?.map((thread) => (
              <button
                type="button"
                className={
                  "thread " + (selected?.id === thread.id ? "active" : "")
                }
                aria-pressed={selected?.id === thread.id}
                key={thread.id}
                onClick={() => {
                  setSelected(thread);
                  setError("");
                }}
              >
                <strong>{thread.title}</strong>
                <small>
                  {thread.members
                    ?.filter((m: Row) => m.portal === "guardian")
                    .map((m: Row) => m.name)
                    .join(", ")}
                </small>
                {thread.guardianId && (
                  <span className="badge">
                    {ar ? "حساب ولي أمر مرتبط" : "Linked guardian account"}
                  </span>
                )}
              </button>
            ))}
            {!threads.data?.length && (
              <Empty
                context={
                  c.registryRead && patient
                    ? "patientFamilyConversations"
                    : "familyConversations"
                }
              />
            )}
          </State>
        </Card>
        {selected ? (
          <Conversation
            key={
              selected.id + "|" + selected.patientId + "|" + selected.guardianId
            }
            thread={selected}
            patientId={selected.patientId}
            reception
          />
        ) : (
          <Card title={ar ? "اختر المحادثة" : "Choose a conversation"}>
            <Empty context="familyConversationSelection" />
          </Card>
        )}
      </div>
      {inlineError && <p role="alert">{inlineError}</p>}
    </section>
  );
}
