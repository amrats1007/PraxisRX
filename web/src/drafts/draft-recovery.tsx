import {
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { Clock3, Files, TriangleAlert } from "lucide-react";
import { ActionButton } from "../shared/action-button";
import Modal from "../shared/modal";
import { api, ApiError, type Actor, type Row } from "../shared/api";
import type { ClinicalDraft } from "../shared/ui";
import { hasOperation } from "../access/permissions";
import { markRecoveredCommandAttempt } from "../shared/command-attempt";
import {
  readPatientName,
  readReceipt,
  recoveredItems,
  unresolvedAttempts,
  withoutCommittedWork,
  type RecoveredItem,
} from "./draft-recovery-summary";
import { fileDateTime } from "../patients/patient-file-date";
import {
  hasClinicalDraftWork,
  hasReceptionDraftWork,
} from "./draft-recovery-content";
import {
  sanitizeReceptionDrafts,
  type ReceptionDraft,
} from "../reception/reception-state";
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
  /** Opens the first reachable page with the recovered patient selected. */
  onOpen?: (pages: string[], context?: Row) => void;
};
function RecoveryPrompt({
  ar,
  count = 1,
  open,
  setOpen,
  subtitle,
  children,
}: {
  ar: boolean;
  count?: number;
  open: boolean;
  setOpen: (open: boolean) => void;
  subtitle: string;
  children: ReactNode;
}) {
  const label = ar ? "عمل غير محفوظ" : "Unsaved Work";
  // Safari does not focus a clicked button, so the modal has no trigger to
  // restore focus to; return it here once the dialog has closed.
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open && trigger.current?.isConnected)
      trigger.current.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);
  return (
    <>
      <button
        ref={trigger}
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
          subtitle={subtitle}
          closeLabel={ar ? "إغلاق" : "Close"}
          className="draft-recovery-dialog"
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
  onOpen,
}: Props) {
  type Candidate = {
    envelope: DraftEnvelope;
    snapshot: Snapshot;
    copies: string[];
    /** A command whose save the server could not confirm either way. */
    uncertain?: boolean;
  };
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unavailableCopy, setUnavailableCopy] = useState(false);
  const latest = useRef({ actor, notify, onOpen });
  latest.current = { actor, notify, onOpen };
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
    setNames({});
    setOpen(false);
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
        // Ask the server, read-only, whether each unanswered command was
        // recorded. A copy whose only work was a recorded command is retired
        // without a prompt; anything else stays for the user.
        const settled: Candidate[] = [];
        for (const item of available.values()) {
          const keys = unresolvedAttempts(item.snapshot);
          const receipts = Object.fromEntries(
            await Promise.all(
              keys.map(async (key) => [key, await readReceipt(key)] as const),
            ),
          );
          if (!active()) return;
          const snapshot = withoutCommittedWork(item.snapshot, receipts);
          if (!nonempty(snapshot)) {
            await Promise.all(item.copies.map(removeDraft));
            if (!active()) return;
            continue;
          }
          settled.push({
            ...item,
            snapshot,
            uncertain: unresolvedAttempts(snapshot).some(
              (key) => receipts[key] !== "committed",
            ),
          });
        }
        setCandidates(settled);
        const reader = latest.current.actor!;
        if (hasOperation(reader, "patients.read")) {
          const unnamed = new Set(
            settled.flatMap((item) =>
              recoveredItems(item.snapshot, false)
                .filter((row) => row.patientId && !row.patientName)
                .map((row) => row.patientId!),
            ),
          );
          void Promise.all(
            [...unnamed].map(
              async (patientId) =>
                [patientId, await readPatientName(patientId)] as const,
            ),
          ).then((rows) => {
            if (!active()) return;
            const found = rows.filter(
              (row): row is [string, string] => !!row[1],
            );
            if (found.length) setNames(Object.fromEntries(found));
          });
        }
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
  const owned = candidates.filter(
    (candidate) => candidate.envelope.ownerId === actor.id,
  );
  const known: Record<string, string> = {};
  for (const candidate of owned)
    for (const item of recoveredItems(candidate.snapshot, ar))
      if (item.patientId && item.patientName)
        known[item.patientId] ??= item.patientName;
  const patientName = (item: RecoveredItem) =>
    item.patientId
      ? names[item.patientId] ||
        known[item.patientId] ||
        (item.patientNumber
          ? `${ar ? "مريض رقم" : "Patient no."} ${item.patientNumber}`
          : ar
            ? "مريض"
            : "Patient")
      : undefined;
  const rows = (candidate: Candidate) => {
    const seen = new Set<string>();
    return recoveredItems(candidate.snapshot, ar).filter((item) => {
      const id = `${item.patientId || ""}|${item.screen}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  };
  const destination = (candidate: Candidate) => {
    const items = recoveredItems(candidate.snapshot, ar);
    const item =
      items.find((row) => row.clinical && row.patientId) ||
      items.find((row) => row.patientId) ||
      items.find((row) => !row.clinical);
    if (!item) return null;
    const pages = item.clinical
      ? ["clinical", "patient-file"]
      : item.patientId
        ? ["patient-file", "reception"]
        : ["reception"];
    const context = item.patientId
      ? {
          patientId: item.patientId,
          patientName: patientName(item),
          ...(item.patientNumber ? { patientNumber: item.patientNumber } : {}),
          visitId: item.visitId || "",
          appointmentId: item.appointmentId || "",
        }
      : undefined;
    return { pages, context };
  };
  const owns = (owner: string, access: string) =>
    latest.current.actor?.id === owner &&
    authorityFingerprint(latest.current.actor) === access;
  const restore = async (candidate: Candidate) => {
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
    const target = destination(candidate);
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
      if (!owns(owner, access)) return;
      setCandidates((previous) =>
        previous.filter((item) => item !== candidate),
      );
    } catch {
      if (owns(owner, access)) setError("draft_storage_unavailable");
      return;
    } finally {
      if (owns(owner, access)) setBusy(false);
    }
    if (!owns(owner, access)) return;
    setOpen(false);
    if (target) latest.current.onOpen?.(target.pages, target.context);
    latest.current.notify(
      ar
        ? "فُتح العمل غير المحفوظ. راجعه ثم احفظ."
        : "Unsaved work reopened. Review it, then save.",
    );
  };
  const discard = async (candidate: Candidate) => {
    setBusy(true);
    const owner = actor.id,
      access = authorityFingerprint(actor);
    try {
      await Promise.all(candidate.copies.map(removeDraft));
      if (owns(owner, access)) {
        setCandidates((previous) =>
          previous.filter((item) => item !== candidate),
        );
        setError("");
      }
    } catch {
      if (owns(owner, access)) setError("draft_storage_unavailable");
    } finally {
      if (owns(owner, access)) setBusy(false);
    }
  };
  if (owned.length)
    return (
      <RecoveryPrompt
        ar={ar}
        count={owned.length}
        open={open}
        setOpen={setOpen}
        subtitle={
          ar
            ? "مسودات متاحة للاستئناف بعد إغلاق الصفحة أو انقطاع الاتصال."
            : "Drafts available to resume after the page closed or the connection dropped."
        }
      >
        <div className="draft-recovery-notice">
          <ul className="draft-recovery-list" aria-busy={busy}>
            {owned.map((candidate) => {
              const summary = `draft-recovery-${candidate.envelope.id}`;
              const updatedAt = new Date(
                candidate.envelope.updatedAt,
              ).toISOString();
              return (
                <li key={candidate.envelope.id} className="draft-recovery-item">
                  <div id={summary} className="draft-recovery-summary">
                    <ul className="draft-recovery-rows">
                      {rows(candidate).map((item) => {
                        const name = patientName(item);
                        return (
                          <li key={item.key}>
                            <strong dir="auto">{name || item.screen}</strong>
                            {name && <span>{item.screen}</span>}
                          </li>
                        );
                      })}
                    </ul>
                    <time dateTime={updatedAt}>
                      <Clock3 size={15} aria-hidden="true" />
                      <span>{fileDateTime(updatedAt, lang)}</span>
                    </time>
                    {candidate.uncertain && (
                      <div className="draft-recovery-warning">
                        <TriangleAlert size={18} aria-hidden="true" />
                        <div>
                          <strong>
                            {ar
                              ? "حالة الحفظ غير مؤكدة"
                              : "Save Status Unconfirmed"}
                          </strong>
                          <p>
                            {ar
                              ? "راجع سجل المريض قبل إعادة الإدخال لتجنّب التكرار."
                              : "Check the patient's record before entering it again to avoid duplicates."}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="draft-recovery-actions">
                    <ActionButton
                      action="continue"
                      primary
                      type="button"
                      disabled={busy}
                      aria-describedby={summary}
                      onClick={() => void restore(candidate)}
                    >
                      {ar ? "أكمل" : "Continue"}
                    </ActionButton>
                    <ActionButton
                      action="delete"
                      type="button"
                      disabled={busy}
                      aria-describedby={summary}
                      onClick={() => void discard(candidate)}
                    >
                      {ar ? "تجاهل" : "Discard"}
                    </ActionButton>
                  </div>
                </li>
              );
            })}
          </ul>
          {error && (
            <p className="draft-recovery-error" role="alert">
              {ar
                ? "تعذر إتمام العملية. ما زالت البيانات محفوظة هنا؛ حاول مجددًا."
                : "The action could not be completed. The information is still kept here; try again."}
            </p>
          )}
        </div>
      </RecoveryPrompt>
    );
  if (error) return null;
  if (unavailableCopy)
    return (
      <RecoveryPrompt
        ar={ar}
        open={open}
        setOpen={setOpen}
        subtitle={
          ar
            ? "حالة المسودات المحفوظة على هذا الجهاز"
            : "Status of drafts saved on this device"
        }
      >
        <div
          className="draft-recovery-notice draft-recovery-warning"
          role="status"
        >
          <TriangleAlert size={18} aria-hidden="true" />
          <p>
            {ar
              ? "تعذر فتح نسخة سابقة بصلاحياتك الحالية، فلم تُستعد. عملك الحالي غير متأثر."
              : "An earlier copy could not be opened with your current access, so it was not restored. Your current work is not affected."}
          </p>
        </div>
      </RecoveryPrompt>
    );
  return null;
}
