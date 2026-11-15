import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { Files } from "lucide-react";
import Modal from "./modal";
import { api, ApiError, type Actor } from "./api";
import type { ClinicalDraft } from "./ui";
import { hasOperation } from "./permissions";
import { CommandReceiptReview } from "./command-receipt-review";
import { markRecoveredCommandAttempt } from "./command-attempt";
import { fileDateTime } from "./patient-file-date";
import {
  hasClinicalDraftWork,
  hasReceptionDraftWork,
} from "./draft-recovery-content";
import {
  sanitizeReceptionDrafts,
  type ReceptionDraft,
} from "./reception-state";
import {
  decryptDraft,
  encryptDraft,
  importDraftKey,
  removeDraft,
  storedDrafts,
  storeDraft,
  type DraftEnvelope,
  type DraftKeyResponse,
} from "./draft-recovery-store";

type Snapshot = {
  clinical: Record<string, ClinicalDraft>;
  reception: Record<string, ReceptionDraft>;
};
type Props = {
  actor: Actor | null;
  lang: string;
  clinical: MutableRefObject<Record<string, ClinicalDraft>>;
  reception: MutableRefObject<Record<string, ReceptionDraft>>;
  notify: (text: string, error?: boolean) => void;
};
function RecoveryPrompt({
  ar,
  count = 1,
  children,
}: {
  ar: boolean;
  count?: number;
  children: import("react").ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const label = ar ? "مراجعة المسودات المحلية" : "Review local drafts";
  return (
    <>
      <button
        type="button"
        className="draft-recovery-trigger"
        aria-label={label}
        data-tooltip={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Files size={18} aria-hidden="true" />
        <span className="draft-recovery-trigger-count" aria-hidden="true">
          {count}
        </span>
      </button>
      {open && (
        <Modal
          title={label}
          closeLabel={ar ? "إغلاق" : "Close"}
          titleIcon={<Files size={20} aria-hidden="true" />}
          onClose={() => setOpen(false)}
        >
          {children}
        </Modal>
      )}
    </>
  );
}
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const safeKey = (key: string) =>
  key !== "__proto__" && key !== "constructor" && key !== "prototype";
const stringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");
function clinicalDraft(value: unknown): value is ClinicalDraft {
  return (
    record(value) &&
    record(value.fields) &&
    Object.values(value.fields).every((field) => typeof field === "string") &&
    Array.isArray(value.medicines) &&
    value.medicines.every(record) &&
    (value.baseVersion === undefined ||
      (typeof value.baseVersion === "number" &&
        Number.isFinite(value.baseVersion))) &&
    (value.selectedTestOrderIds === undefined ||
      stringList(value.selectedTestOrderIds))
  );
}
function receptionDraft(value: unknown): value is ReceptionDraft {
  return (
    record(value) &&
    typeof value.key === "string" &&
    record(value.context) &&
    stringList(value.completedStages) &&
    record(value.versions) &&
    Object.values(value.versions).every(
      (version) => typeof version === "number" && Number.isFinite(version),
    ) &&
    record(value.sections) &&
    Object.values(value.sections).every(record) &&
    record(value.attempts) &&
    Object.values(value.attempts).every(
      (attempt) =>
        record(attempt) &&
        typeof attempt.idempotencyKey === "string" &&
        attempt.idempotencyKey.length > 0 &&
        typeof attempt.path === "string" &&
        typeof attempt.method === "string" &&
        record(attempt.body) &&
        ["pending", "uncertain", "confirmed"].includes(
          String(attempt.status),
        ) &&
        (attempt.headers === undefined ||
          (record(attempt.headers) &&
            Object.values(attempt.headers).every(
              (header) => typeof header === "string",
            ))),
    ) &&
    (value.legacyIntake === undefined || clinicalDraft(value.legacyIntake))
  );
}
function emptyStoredSnapshot(value: unknown): boolean {
  // Only retire proven empty copies. A real draft hidden by today's grants
  // must survive a later permission regrant, as must an unrecognized DTO.
  return (
    record(value) &&
    record(value.clinical) &&
    record(value.reception) &&
    Object.entries(value.clinical).every(
      ([key, draft]) =>
        safeKey(key) && clinicalDraft(draft) && !hasClinicalDraftWork(draft),
    ) &&
    Object.entries(value.reception).every(
      ([key, draft]) =>
        safeKey(key) &&
        receptionDraft(draft) &&
        draft.key === key &&
        !hasReceptionDraftWork(draft),
    )
  );
}
/** Decryption authenticates bytes, not their shape or today's permission grants. */
function reviewableSnapshot(value: unknown, actor: Actor): Snapshot {
  if (!record(value) || !record(value.clinical) || !record(value.reception))
    throw new Error("draft_invalid");
  const clinical = Object.fromEntries(
    Object.entries(value.clinical).filter(
      ([key, draft]) =>
        safeKey(key) &&
        clinicalDraft(draft) &&
        hasClinicalDraftWork(draft) &&
        (hasOperation(actor, "clinical.read") ||
          (key.startsWith("results:") && hasOperation(actor, "results.read"))),
    ),
  ) as Snapshot["clinical"];
  const reception = {
    current: structuredClone(
      Object.fromEntries(
        Object.entries(value.reception).filter(
          ([key, draft]) =>
            safeKey(key) && receptionDraft(draft) && draft.key === key,
        ),
      ),
    ) as Snapshot["reception"],
  };
  sanitizeReceptionDrafts(reception, actor);
  for (const [key, draft] of Object.entries(reception.current))
    if (!hasReceptionDraftWork(draft)) delete reception.current[key];
  return { clinical, reception: reception.current };
}
const nonempty = (snapshot: Snapshot) =>
  Object.keys(snapshot.clinical).length > 0 ||
  Object.keys(snapshot.reception).length > 0;
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (record(value))
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, entry]) => [key, canonical(entry)]),
    );
  return value;
}
function authorityFingerprint(actor: Actor | null) {
  return actor
    ? JSON.stringify(
        canonical({
          permissions: [...actor.permissions].sort(),
          applicationLevels: actor.applicationLevels ?? {},
          applicationScopes: actor.applicationScopes ?? {},
          applicationScopesConfigured:
            actor.applicationScopesConfigured ?? false,
          applicationBaseLevels: actor.applicationBaseLevels ?? {},
        }),
      )
    : "";
}

export function DraftRecovery({
  actor,
  lang,
  clinical,
  reception,
  notify,
}: Props) {
  type Candidate = {
    envelope: DraftEnvelope;
    snapshot: Snapshot;
    copies: string[];
  };
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const candidate = candidates[0];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unavailableCopy, setUnavailableCopy] = useState(false);
  const latest = useRef({ actor, notify });
  latest.current = { actor, notify };
  const flush = useRef<(() => Promise<boolean>) | null>(null);
  const ar = lang === "ar";
  const authority = authorityFingerprint(actor);
  useEffect(() => {
    if (!error || !actor) return;
    let warned = false;
    const warn = () => {
      const dirty =
        Object.values(clinical.current).some(hasClinicalDraftWork) ||
        Object.values(reception.current).some(hasReceptionDraftWork);
      if (!dirty || warned) return;
      warned = true;
      notify(
        ar
          ? "تعذر إنشاء نسخة لاستعادة التعديلات بعد التعطل. احفظ عملك قبل إغلاق النافذة."
          : "Crash recovery could not save a copy of your changes. Save your work before closing the window.",
        true,
      );
    };
    warn();
    const timer = window.setInterval(warn, 1000);
    return () => clearInterval(timer);
  }, [error, actor?.id, ar]);
  useEffect(() => {
    setCandidates([]);
    setBusy(false);
    setError("");
    setUnavailableCopy(false);
    if (!actor || actor.portal !== "staff" || actor.mustChangePassword) return;
    if (!crypto.subtle) {
      setError("draft_crypto_unavailable");
      return;
    }
    const ownerId = actor.id,
      id = crypto.randomUUID();
    let stopped = false,
      initialized = false,
      last = "",
      key: CryptoKey | null = null,
      keyId = "",
      timer = 0,
      preparing = false,
      prepareAttempts = 0;
    let saving: Promise<boolean> | null = null;
    const active = () =>
      !stopped &&
      latest.current.actor?.id === ownerId &&
      latest.current.actor.portal === "staff" &&
      !latest.current.actor.mustChangePassword &&
      authorityFingerprint(latest.current.actor) === authority;
    const save = async (): Promise<boolean> => {
      if (!active() || !initialized || !key) return false;
      if (saving) {
        await saving;
        return save();
      }
      const work = (async () => {
        try {
          const snapshot = reviewableSnapshot(
            { clinical: clinical.current, reception: reception.current },
            latest.current.actor!,
          );
          const text = JSON.stringify(snapshot);
          if (text === last) return true;
          const updatedAt = Date.now();
          if (!nonempty(snapshot)) await removeDraft(id);
          else {
            const envelope = await encryptDraft(
              key!,
              { id, ownerId, keyId, updatedAt },
              snapshot,
            );
            if (!active()) return false;
            await storeDraft(envelope);
          }
          if (!active()) return false;
          last = text;
          setError("");
          return true;
        } catch (failure) {
          if (active())
            setError(
              failure instanceof Error
                ? failure.message
                : "draft_storage_unavailable",
            );
          return false;
        }
      })();
      saving = work;
      try {
        return await work;
      } finally {
        if (saving === work) saving = null;
      }
    };
    flush.current = save;
    const prepare = async () => {
      if (!active() || initialized || preparing) return;
      preparing = true;
      prepareAttempts++;
      try {
        const response = await api<DraftKeyResponse>("/staff/drafts/key");
        const imported = await importDraftKey(response, ownerId);
        if (!active()) return;
        key = imported;
        keyId = response.keyId;
        const snapshots = await storedDrafts(ownerId);
        if (!active()) return;
        const available = new Map<string, Candidate>();
        for (const envelope of snapshots) {
          try {
            const decoded = await decryptDraft<unknown>(
              imported,
              envelope,
              ownerId,
              keyId,
            );
            const snapshot = reviewableSnapshot(decoded, latest.current.actor!);
            if (!active()) return;
            if (nonempty(snapshot)) {
              const content = JSON.stringify(canonical(snapshot));
              const existing = available.get(content);
              if (existing) existing.copies.push(envelope.id);
              else
                available.set(content, {
                  envelope,
                  snapshot,
                  copies: [envelope.id],
                });
            } else if (emptyStoredSnapshot(decoded))
              await removeDraft(envelope.id);
            else setUnavailableCopy(true);
          } catch {
            /* Tampered/expired/obsolete records and invalid DTOs never enter editors. */
            if (active()) setUnavailableCopy(true);
          }
        }
        if (!active()) return;
        setCandidates([...available.values()]);
        initialized = true;
        await save();
        if (active()) timer = window.setInterval(() => void save(), 1000);
      } catch (failure) {
        if (active()) {
          setError(
            failure instanceof Error
              ? failure.message
              : "draft_storage_unavailable",
          );
          if (
            prepareAttempts < 3 &&
            !(
              failure instanceof ApiError &&
              [401, 403].includes(failure.httpStatus || 0)
            )
          )
            timer = window.setTimeout(
              () => void prepare(),
              1000 * prepareAttempts,
            );
        }
      } finally {
        preparing = false;
      }
    };
    const retryPreparation = () => {
      if (!active() || initialized || preparing) return;
      clearTimeout(timer);
      prepareAttempts = 0;
      void prepare();
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") void save();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("praxisrx-live-connected", retryPreparation);
    void prepare();
    return () => {
      stopped = true;
      key = null;
      clearInterval(timer);
      if (flush.current === save) flush.current = null;
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("praxisrx-live-connected", retryPreparation);
      // Finish a started IDB write before logout deletion, preventing resurrection.
      if (
        !latest.current.actor ||
        latest.current.actor.id !== ownerId ||
        latest.current.actor.portal !== "staff" ||
        latest.current.actor.mustChangePassword ||
        authorityFingerprint(latest.current.actor) !== authority
      )
        void Promise.resolve(saving)
          .then(() => removeDraft(id))
          .catch(() => {});
    };
  }, [actor?.id, actor?.portal, actor?.mustChangePassword, authority]);

  if (!actor || actor.portal !== "staff" || actor.mustChangePassword)
    return null;
  if (candidate && candidate.envelope.ownerId === actor.id)
    return (
      <RecoveryPrompt ar={ar} count={candidates.length}>
        <aside
          className="draft-recovery-notice"
          role="status"
          aria-live="polite"
        >
          <p>
            {ar
              ? "توجد مسودة مشفرة من جلسة سابقة. استعدها ثم راجع المريض والنسخة الحالية قبل الحفظ؛ الاستعادة لا ترسل أي أمر. الطلبات السابقة غير المحسومة تحتاج مراجعة نتيجتها قبل إجراء جديد."
              : "An encrypted draft is available from an earlier session. Review the patient and current version before saving. Restoring sends no command; previous unresolved commands require outcome review before a new action."}
          </p>
          <CommandReceiptReview
            key={candidate.envelope.id}
            ar={ar}
            attempts={Object.values(candidate.snapshot.reception).flatMap(
              (draft) => Object.values(draft.attempts),
            )}
          />
          <time dateTime={new Date(candidate.envelope.updatedAt).toISOString()}>
            {fileDateTime(
              new Date(candidate.envelope.updatedAt).toISOString(),
              lang,
            )}
          </time>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              const current = latest.current.actor;
              if (
                !current ||
                current.id !== candidate.envelope.ownerId ||
                current.portal !== "staff" ||
                current.mustChangePassword
              ) {
                setCandidates([]);
                return;
              }
              setBusy(true);
              const owner = current.id,
                access = authorityFingerprint(current);
              const owns = () =>
                latest.current.actor?.id === owner &&
                authorityFingerprint(latest.current.actor) === access;
              const reviewed = reviewableSnapshot(candidate.snapshot, current);
              for (const draft of Object.values(reviewed.reception))
                for (const attempt of Object.values(draft.attempts))
                  markRecoveredCommandAttempt(attempt);
              const currentWork = reviewableSnapshot(
                { clinical: clinical.current, reception: reception.current },
                current,
              );
              clinical.current = {
                ...clinical.current,
                ...reviewed.clinical,
                ...currentWork.clinical,
              };
              reception.current = {
                ...reception.current,
                ...reviewed.reception,
                ...Object.fromEntries(
                  Object.keys(currentWork.reception).map((key) => [
                    key,
                    reception.current[key],
                  ]),
                ),
              };
              // Keep the previous encrypted copy if replacement persistence fails.
              try {
                if (!(await flush.current?.())) return;
                await Promise.all(candidate.copies.map(removeDraft));
                if (!owns()) return;
                setCandidates((previous) =>
                  previous.filter((item) => item !== candidate),
                );
              } catch {
                if (owns()) setError("draft_storage_unavailable");
                return;
              } finally {
                if (owns()) setBusy(false);
              }
              if (!owns()) return;
              latest.current.notify(
                ar
                  ? "تمت استعادة المسودة للمراجعة. افتح المريض وراجع البيانات قبل الحفظ."
                  : "Draft restored for review. Open the patient and review before saving.",
              );
            }}
          >
            {ar ? "استعادة للمراجعة" : "Restore for review"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const owner = actor.id,
                access = authorityFingerprint(actor);
              const owns = () =>
                latest.current.actor?.id === owner &&
                authorityFingerprint(latest.current.actor) === access;
              try {
                await Promise.all(candidate.copies.map(removeDraft));
                if (owns()) {
                  setCandidates((previous) =>
                    previous.filter((item) => item !== candidate),
                  );
                  setError("");
                }
              } catch {
                if (owns()) setError("draft_storage_unavailable");
              } finally {
                if (owns()) setBusy(false);
              }
            }}
          >
            {ar ? "حذف المسودة السابقة" : "Delete earlier draft"}
          </button>
          {error && (
            <p role="alert">
              {ar
                ? "تعذر إتمام العملية. ما زالت المسودة متاحة؛ حاول مجددًا."
                : "The action could not be completed. The draft is still available; try again."}
            </p>
          )}
        </aside>
      </RecoveryPrompt>
    );
  if (error) return null;
  if (unavailableCopy)
    return (
      <RecoveryPrompt ar={ar}>
        <aside className="draft-recovery-notice" role="status">
          {ar
            ? "تعذر فتح مسودة مشفرة سابقة بالصلاحيات الحالية، ولم تُستعد. راجع السجل المحفوظ على الخادم؛ تعديلاتك الحالية مستقلة."
            : "An earlier encrypted draft could not be opened with current access. It was not restored. Review the server's saved record; current edits are separate."}
        </aside>
      </RecoveryPrompt>
    );
  return null;
}
