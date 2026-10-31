import { useOperationFeedback, useOperationNotice } from "./operation-feedback";
import { RequiredMark } from "./required-mark";
import { useEffect, useRef, useState } from "react";
import { useApplicationGate } from "./application-access";
import { api, ApiError, type Row } from "./api";
import { useApp } from "./ui";
import { receptionCapabilities } from "./reception-model";
import { hasOperation } from "./permissions";
import { commandAttempt, type ReceptionDraft } from "./reception-state";
import {
  runReceptionAttempt,
  isReceptionAttemptRunning,
} from "./reception-command";
export function FamilyMessageComposer({ thread }: { thread: Row }) {
  const applicationWritable = useApplicationGate();
  const {
      actor,
      lang,
      receptionDrafts,
      receptionAccessPending,
      online,
      changed,
    } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor),
    owner = useRef(actor?.id).current,
    key = `family-message:${thread.id}`;
  const [draft] = useState<ReceptionDraft>(
    () =>
      receptionDrafts.current[key] ||
      (receptionDrafts.current[key] = {
        key,
        context: {
          patientId: thread.patientId,
          threadId: thread.id,
          guardianId: thread.guardianId,
        },
        completedStages: [],
        versions: {},
        sections: { messageDraft: { text: "" } },
        attempts: {},
      }),
  );
  const [busy, setBusy] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback(),
    setNotice = useOperationNotice(),
    [, render] = useState(0),
    mounted = useRef(true),
    live = useRef({ actor, c, receptionAccessPending });
  live.current = { actor, c, receptionAccessPending };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const contact =
      (thread.members || [])
        .filter((m: Row) => m.portal === "guardian")
        .map((m: Row) => m.name)
        .join(", ") || thread.title,
    fields = draft.sections.messageDraft || {},
    attempt = draft.attempts["chat.message"],
    unresolved =
      !!attempt &&
      (attempt.status === "uncertain" ||
        isReceptionAttemptRunning(attempt) ||
        (attempt.status === "confirmed" &&
          !draft.completedStages.includes(attempt.idempotencyKey))),
    sameSource =
      draft.context.patientId === thread.patientId &&
      draft.context.guardianId === thread.guardianId;
  const owns = () =>
    mounted.current &&
    live.current.actor?.id === owner &&
    hasOperation(live.current.actor, "chat.create") &&
    !live.current.receptionAccessPending &&
    !live.current.actor?.mustChangePassword &&
    receptionDrafts.current[key] === draft;
  const submit = async () => {
    if (
      !owns() ||
      !applicationWritable("chat") ||
      busy ||
      !online ||
      !sameSource ||
      (!unresolved && !fields.text?.trim())
    )
      return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const fresh = await api<Row>(
        `/staff/chat/${encodeURIComponent(thread.id)}`,
      );
      if (!owns()) return;
      if (
        fresh.patientId !== thread.patientId ||
        fresh.guardianId !== thread.guardianId
      )
        throw new Error(
          ar
            ? "تغيّر سياق المحادثة؛ افتحها وراجع المتلقي مرة أخرى"
            : "Conversation context changed; reopen and review the recipient",
        );
      const next = unresolved
        ? attempt!
        : commandAttempt(
            attempt,
            `/staff/chat/${encodeURIComponent(thread.id)}/messages`,
            "POST",
            { body: fields.text.trim() },
          );
      draft.attempts["chat.message"] = next;
      const result = await runReceptionAttempt<Row>(next);
      if (!owns()) return;
      const actual = await api<Row[]>(
        `/staff/chat/${encodeURIComponent(thread.id)}/messages?messageId=${encodeURIComponent(result.id)}&limit=1`,
      );
      if (!owns()) return;
      if (
        result.patientId !== thread.patientId ||
        result.guardianId !== (thread.guardianId || "") ||
        !actual.some((m) => m.id === result.id && m.body === next.body.body)
      )
        throw new Error(
          ar
            ? "راجع الرسالة الحالية قبل تأكيد وصولها"
            : "Review current message before confirming delivery",
        );
      draft.completedStages.push(next.idempotencyKey);
      draft.sections.messageDraft = { text: "" };
      delete draft.attempts["chat.message"];
      setNotice(
        ar
          ? "تم تأكيد وصول الرسالة إلى المحادثة"
          : "Message delivery confirmed",
      );
      changed();
    } catch (e) {
      if (owns()) {
        if (
          e instanceof ApiError &&
          (e.httpStatus === 403 || e.httpStatus === 404)
        ) {
          delete draft.sections.messageDraft;
          delete draft.attempts["chat.message"];
          draft.versions["reviewRequired:chat.message"] = 1;
        }
        reportError(e);
      }
    } finally {
      if (mounted.current) {
        setBusy(false);
        render((n) => n + 1);
      }
    }
  };
  const update = (text: string) => {
    draft.sections.messageDraft = { text };
    setNotice("");
    render((n) => n + 1);
  };
  if (!c.messaging) return null;
  return (
    <form
      className="family-message-composer"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <p className="callout">
        {ar ? "المتلقي:" : "Recipient:"} <strong>{contact}</strong>
      </p>
      {!sameSource && (
        <p role="alert">
          {ar
            ? "المسودة تخص سياقًا سابقًا؛ راجع المحادثة قبل الإرسال"
            : "This draft belongs to an earlier context; review the conversation before sending"}
        </p>
      )}
      <fieldset
        disabled={
          busy ||
          unresolved ||
          receptionAccessPending ||
          !sameSource ||
          !applicationWritable("chat")
        }
      >
        <label>
          {ar ? "قالب تنظيمي اختياري" : "Optional operational template"}
          <select
            value=""
            onChange={(e) => {
              const templates: Record<string, string> = {
                appointment: ar
                  ? "يرجى التواصل مع الاستقبال لمراجعة الموعد وتجهيز الأوراق المطلوبة."
                  : "Please contact reception to review your appointment and prepare the requested documents.",
                followup: ar
                  ? "يرجى التواصل مع الاستقبال لتنسيق موعد الإعادة وفق توصية الطبيب."
                  : "Please contact reception to arrange the follow-up appointment recommended by the doctor.",
                documents: ar
                  ? "يرجى إحضار المستندات ونتائج الفحوصات المطلوبة إلى الاستقبال قبل الزيارة."
                  : "Please bring the requested documents and test results to reception before the visit.",
              };
              if (templates[e.target.value]) update(templates[e.target.value]);
            }}
          >
            <option value="">{ar ? "رسالة حرة" : "Free message"}</option>
            <option value="appointment">
              {ar ? "مراجعة الموعد" : "Review appointment"}
            </option>
            <option value="followup">
              {ar ? "تنسيق موعد الإعادة" : "Arrange follow-up"}
            </option>
            <option value="documents">
              {ar
                ? "تجهيز المستندات والنتائج"
                : "Prepare documents and results"}
            </option>
          </select>
        </label>
        <label>
          <span>
            {ar ? `رسالة إلى ${contact}` : `Message to ${contact}`}
            <RequiredMark />
          </span>
          <textarea
            aria-label={ar ? `رسالة إلى ${contact}` : `Message to ${contact}`}
            maxLength={20000}
            required
            placeholder={
              ar
                ? "اكتب رسالة تنظيمية لولي الأمر…"
                : "Write an operational message to the guardian…"
            }
            value={fields.text || ""}
            onChange={(e) => update(e.target.value)}
          />
        </label>
      </fieldset>
      <button
        type="submit"
        disabled={
          busy ||
          !online ||
          !applicationWritable("chat") ||
          receptionAccessPending ||
          !sameSource ||
          (!unresolved && !fields.text?.trim())
        }
      >
        {unresolved && !busy
          ? ar
            ? "إعادة نفس محاولة الإرسال ومراجعة النتيجة"
            : "Retry same send and review outcome"
          : ar
            ? "إرسال الرسالة بعد المراجعة"
            : "Send reviewed message"}
      </button>
      {inlineError && <p role="alert">{inlineError}</p>}
    </form>
  );
}
