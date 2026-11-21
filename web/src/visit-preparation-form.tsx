import { syncNumericDates } from "./numeric-date-input";
import { useOperationFeedback } from "./operation-feedback";
import { ActionButton, type SystemAction } from "./action-button";
import { fieldPlaceholder } from "./field-placeholder";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { api, type Row } from "./api";
import { useApp } from "./ui";
import { FormEditButton, useFormEditMode } from "./form-edit-mode";
import { FormEditingContext } from "./form-record-state";
import Modal from "./modal";
import {
  ApplicationScope,
  commandApplication,
  useApplicationMutation,
} from "./application-access";
import {
  commandAttempt,
  receptionCommandPermissions,
  type ReceptionDraft,
  type ReceptionCommandStage,
} from "./reception-state";
import {
  runReceptionAttempt,
  isReceptionAttemptRunning,
} from "./reception-command";

function PreparationSubmitButton({
  action,
  busy,
  ...props
}: ComponentProps<"button"> & { action?: SystemAction; busy: boolean }) {
  return action ? (
    <ActionButton action={action} busy={busy} {...props} />
  ) : (
    <button {...props} />
  );
}
export function usePreparationDraft(key: string, context: Row = {}) {
  const { receptionDrafts } = useApp();
  const draft = receptionDrafts.current[key] || {
    key,
    context,
    completedStages: [],
    versions: {},
    sections: {},
    attempts: {},
  };
  if (!receptionDrafts.current[key]) receptionDrafts.current[key] = draft;
  return draft as ReceptionDraft;
}
export function PreparationForm({
  draftKey,
  stage,
  section,
  initial = {},
  version,
  path,
  method = "POST",
  body,
  onSaved,
  onError,
  children,
  label,
  adopt,
  recoveryReview,
  formId,
  submitTarget,
  submitClassName,
  submitLabel,
  submitAction,
  confirmation,
  editFirst = false,
  disabled = false,
  newAttemptDisabled = false,
  newAttemptDisabledReason,
  retryAction,
  beforeSubmit,
  actionControls,
  recordClosed = false,
  onCancel,
  cancelCreate = false,
}: {
  draftKey: string;
  stage: ReceptionCommandStage;
  section: string;
  initial?: Row;
  version?: number;
  path: string;
  method?: string;
  body: (values: Row) => Row | Promise<Row>;
  onSaved?: (result: Row) => void;
  // Return true when the caller has presented the error instead of inline text.
  onError?: (error: unknown) => boolean;
  children: ReactNode;
  label: ReactNode;
  adopt?: { id: string; version: number; onAdopt: () => void };
  recoveryReview?: ExistingRecordReview;
  formId?: string;
  submitTarget?: HTMLElement | null;
  submitClassName?: string;
  submitLabel?: string;
  submitAction?: SystemAction;
  confirmation?: {
    title: string;
    message: string;
    confirmLabel: string;
    subject?: ReactNode;
    disabled?: boolean;
  };
  editFirst?: boolean;
  disabled?: boolean;
  // An unresolved command may still need its original receipt after a
  // workday boundary; this blocks only a fresh command intent.
  newAttemptDisabled?: boolean;
  newAttemptDisabledReason?: string;
  retryAction?: { label: ReactNode; className?: string };
  beforeSubmit?: () => Promise<unknown>;
  actionControls?: ReactNode;
  recordClosed?: boolean;
  onCancel?: () => void;
  cancelCreate?: boolean;
}) {
  const app = useApp(),
    { actor, receptionDrafts, receptionAccessPending, online, lang, changed } =
      app,
    ar = lang === "ar";
  const applicationId = commandApplication(stage);
  const edit = useFormEditMode(
    editFirst,
    JSON.stringify([
      actor?.id,
      app.accessRevision,
      draftKey,
      section,
      version,
      recordClosed,
    ]),
    applicationId,
  );
  const applicationAccess = useApplicationMutation(applicationId);
  const applicationWritable = applicationAccess && !disabled;
  const writable = useRef(applicationWritable);
  writable.current = applicationWritable;
  const draft = usePreparationDraft(draftKey),
    [revision, render] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback(),
    [confirming, setConfirming] = useState(false);
  const submitting = useRef(false);
  const owner = useRef(actor?.id).current,
    mounted = useRef(true),
    live = useRef(app);
  live.current = app;
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const owns = () =>
    mounted.current &&
    live.current.actor?.id === owner &&
    !live.current.receptionAccessPending &&
    receptionDrafts.current[draftKey] === draft &&
    !!live.current.actor &&
    receptionCommandPermissions(live.current.actor)[stage];
  const allowed =
    !!actor &&
    actor.id === owner &&
    !receptionAccessPending &&
    receptionCommandPermissions(actor)[stage];
  if (allowed && !draft.sections[section])
    draft.sections[section] = { ...initial };
  if (
    allowed &&
    version !== undefined &&
    !draft.versions["dirty:" + section] &&
    (!draft.attempts[stage] || draft.attempts[stage].status === "confirmed")
  ) {
    draft.versions[section] = version;
    draft.sections[section] = { ...initial };
  }
  if (allowed && version !== undefined && draft.versions[section] === undefined)
    draft.versions[section] = version;
  const fields = draft.sections[section] || {},
    attempt = draft.attempts[stage],
    unresolved =
      attempt &&
      (attempt.status === "uncertain" || isReceptionAttemptRunning(attempt));
  const recovery = !!draft.versions["reviewRequired:" + stage],
    stale =
      (!!draft.versions["dirty:" + section] ||
        (attempt?.status === "pending" &&
          !isReceptionAttemptRunning(attempt))) &&
      version !== undefined &&
      draft.versions[section] !== version;
  const form = useRef<HTMLFormElement>(null);
  const [cancelEpoch, setCancelEpoch] = useState(0);
  const cancelEdit = () => {
    if (busy || unresolved || recordClosed) return;
    draft.sections[section] = { ...initial };
    delete draft.versions["dirty:" + section];
    setError("");
    edit.end();
    render((value) => value + 1);
    setCancelEpoch((value) => value + 1);
    onCancel?.();
  };
  const cancelAction = (editFirst || cancelCreate) &&
    !edit.locked &&
    !unresolved &&
    !recordClosed && (
      <ActionButton
        action="cancel"
        type="button"
        disabled={busy || !online || !applicationWritable}
        onClick={cancelEdit}
      >
        {ar ? "إلغاء" : "Cancel"}
      </ActionButton>
    );
  useEffect(() => {
    if (!allowed || !form.current) return;
    for (const [name, value] of Object.entries(fields)) {
      const el = form.current.elements.namedItem(name);
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement
      ) {
        if (el instanceof HTMLInputElement && el.type === "file") continue;
        el.value = String(value ?? "");
      }
    }
    syncNumericDates(form.current);
  }, [allowed, revision, version, JSON.stringify(initial)]);
  if (!allowed) return null;
  const submit = async (confirmed = false) => {
    if (
      !owns() ||
      !writable.current ||
      busy ||
      submitting.current ||
      confirmation?.disabled ||
      (!unresolved && attempt?.status !== "confirmed" && newAttemptDisabled) ||
      recovery ||
      !online ||
      (edit.locked && !unresolved)
    )
      return;
    if (confirmation && !unresolved && !confirmed) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const pending = unresolved
        ? attempt
        : commandAttempt(
            attempt,
            path,
            method,
            await body({
              ...draft.sections[section],
              __version: draft.versions[section],
            }),
          );
      if (!unresolved && pending.status !== "confirmed") {
        await beforeSubmit?.();
        if (!owns() || !writable.current) return;
      }
      draft.attempts[stage] = pending;
      render((x) => x + 1);
      const result = await runReceptionAttempt<Row>(pending);
      if (!owns() || draft.attempts[stage] !== pending) return;
      if (!draft.completedStages.includes(stage))
        draft.completedStages.push(stage);
      delete draft.sections[section];
      delete draft.versions[section];
      delete draft.versions["dirty:" + section];
      edit.end();
      onSaved?.(result);
      changed();
      render((x) => x + 1);
    } catch (e) {
      if (owns() && !onError?.(e)) reportError(e);
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  return (
    <ApplicationScope id={applicationId || ""}>
      <div>
        {confirmation &&
          confirming &&
          createPortal(
            <Modal
              id="reception-restore-confirmation-dialog"
              title={confirmation.title}
              subtitle={confirmation.subject}
              className="reception-restore-confirmation"
              closeLabel={ar ? "إغلاق" : "Close"}
              onClose={() => setConfirming(false)}
              footer={
                <div className="reception-dialog-footer">
                  <ActionButton
                    action="cancel"
                    type="button"
                    onClick={() => setConfirming(false)}
                  >
                    {ar ? "إلغاء" : "Cancel"}
                  </ActionButton>
                  <button
                    type="button"
                    className="primary"
                    disabled={
                      busy ||
                      !online ||
                      !applicationWritable ||
                      newAttemptDisabled ||
                      confirmation.disabled
                    }
                    onClick={() => void submit(true)}
                  >
                    {confirmation.confirmLabel}
                  </button>
                </div>
              }
            >
              <p>{confirmation.message}</p>
            </Modal>,
            document.body,
          )}
        {recovery ? (
          <div role="alert">
            <p>
              {ar
                ? "يلزم تبني سجل موجود بعد مراجعة النتيجة السابقة؛ غياب السجل من الصفحة لا يثبت عدم التنفيذ."
                : "Review and adopt an existing record to resolve the previous command. Absence from this page does not prove it failed."}
            </p>
            {recoveryReview && (
              <ExistingRecordRecovery
                key={
                  draftKey + ":" + stage + ":" + (recoveryReview.scope || "")
                }
                draft={draft}
                stage={stage}
                section={section}
                owns={owns}
                review={recoveryReview}
                onResolved={() => render((x) => x + 1)}
              />
            )}
            {adopt && (
              <button
                onClick={() => {
                  if (!owns()) return;
                  delete draft.versions["reviewRequired:" + stage];
                  delete draft.sections[section];
                  delete draft.versions[section];
                  adopt.onAdopt();
                  render((x) => x + 1);
                }}
              >
                {ar ? "استخدام السجل الحالي" : "Use Current Record"} ·{" "}
                {adopt.id}
              </button>
            )}
            {actionControls && (
              <div className="form-actions">{actionControls}</div>
            )}
          </div>
        ) : (
          <>
            <form
              ref={form}
              id={formId}
              className="form-grid"
              onChange={(e) => {
                if (!owns() || !writable.current || unresolved || edit.locked)
                  return;
                draft.sections[section] = {
                  ...draft.sections[section],
                  ...Object.fromEntries(
                    new FormData(e.currentTarget).entries(),
                  ),
                };
                draft.versions["dirty:" + section] = 1;
              }}
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <fieldset
                disabled={
                  busy ||
                  !online ||
                  !applicationWritable ||
                  !!unresolved ||
                  edit.locked
                }
              >
                <Fragment key={cancelEpoch}>{children}</Fragment>
              </fieldset>
              {submitTarget && formId ? (
                createPortal(
                  <FormEditingContext.Provider
                    value={!editFirst || !edit.locked}
                  >
                    {actionControls}
                    {recordClosed ? null : edit.locked ? (
                      <FormEditButton
                        lang={lang}
                        className={submitClassName}
                        onClick={edit.begin}
                        disabled={
                          busy ||
                          !online ||
                          !applicationWritable ||
                          !!unresolved
                        }
                      />
                    ) : (
                      <PreparationSubmitButton
                        busy={busy}
                        action={submitAction}
                        type="submit"
                        form={formId}
                        className={submitClassName}
                        aria-label={submitLabel}
                        data-tooltip={
                          newAttemptDisabled
                            ? newAttemptDisabledReason
                            : submitLabel
                        }
                        aria-description={
                          newAttemptDisabled
                            ? newAttemptDisabledReason
                            : submitLabel
                        }
                        disabled={
                          busy ||
                          !online ||
                          !applicationWritable ||
                          !!unresolved ||
                          newAttemptDisabled
                        }
                      >
                        {label}
                      </PreparationSubmitButton>
                    )}
                    {cancelAction}
                  </FormEditingContext.Provider>,
                  submitTarget,
                )
              ) : (
                <div className="form-actions">
                  <FormEditingContext.Provider
                    value={!editFirst || !edit.locked}
                  >
                    {actionControls}
                    {recordClosed ? null : edit.locked ? (
                      <FormEditButton
                        lang={lang}
                        className={submitClassName}
                        onClick={edit.begin}
                        disabled={
                          busy ||
                          !online ||
                          !applicationWritable ||
                          !!unresolved
                        }
                      />
                    ) : (
                      <PreparationSubmitButton
                        busy={busy}
                        action={submitAction}
                        type="submit"
                        className={submitClassName}
                        aria-label={submitLabel}
                        data-tooltip={
                          newAttemptDisabled
                            ? newAttemptDisabledReason
                            : submitLabel
                        }
                        aria-description={
                          newAttemptDisabled
                            ? newAttemptDisabledReason
                            : submitLabel
                        }
                        disabled={
                          busy ||
                          !online ||
                          !applicationWritable ||
                          !!unresolved ||
                          newAttemptDisabled
                        }
                      >
                        {label}
                      </PreparationSubmitButton>
                    )}
                    {cancelAction}
                  </FormEditingContext.Provider>
                </div>
              )}
            </form>
            {unresolved && !busy && (
              <button
                className={retryAction?.className}
                aria-label={
                  ar ? "إعادة المحاولة بنفس الطلب" : "Retry Same Request"
                }
                data-tooltip={
                  ar ? "إعادة المحاولة بنفس الطلب" : "Retry Same Request"
                }
                aria-description={
                  ar ? "إعادة المحاولة بنفس الطلب" : "Retry Same Request"
                }
                disabled={busy || !online || !applicationWritable}
                onClick={() => void submit()}
              >
                {retryAction?.label ||
                  (ar ? "إعادة المحاولة بنفس الطلب" : "Retry Same Request")}
              </button>
            )}
            {stale && (
              <div role="alert">
                {ar
                  ? "تغير السجل. المسودة تحتفظ بنسختها الأصلية؛ راجع قبل الحفظ."
                  : "Record changed. This draft keeps its original version; review before saving."}
                <details>
                  <summary>
                    {ar
                      ? "البيانات الحالية للمراجعة"
                      : "Current Values for Review"}
                  </summary>
                  <pre>
                    {JSON.stringify(
                      Object.fromEntries(
                        Object.entries(initial).filter(
                          ([name]) => !name.startsWith("__"),
                        ),
                      ),
                      null,
                      2,
                    )}
                  </pre>
                </details>
                <button
                  disabled={!!unresolved || busy}
                  onClick={() => {
                    if (!owns()) return;
                    draft.versions[section] = version!;
                    if (section === "intake")
                      draft.sections[section].__observations =
                        initial.__observations;
                    delete draft.attempts[stage];
                    render((x) => x + 1);
                  }}
                >
                  {ar
                    ? "استخدام النسخة الحالية بعد المراجعة"
                    : "Use Reviewed Current Version"}
                </button>
              </div>
            )}
          </>
        )}
        {inlineError && <p role="alert">{inlineError}</p>}
      </div>
    </ApplicationScope>
  );
}

export type ExistingRecordReview = {
  scope?: string;
  read: (id: string) => Promise<Row>;
  onAdopt?: (record: Row) => void;
};
// Positive records only. This bounded page read never treats list absence as proof.
export async function existingScopedRecord(
  path: string,
  id: string,
  matches: (record: Row) => boolean,
): Promise<Row> {
  const rows = await api<Row[]>(
    path + (path.includes("?") ? "&" : "?") + "limit=500",
  );
  const record = rows.find((x) => x.id === id);
  if (!record || !matches(record))
    throw new Error(
      "Existing record does not match the original operation context. Continue operational review; absence does not prove failure.",
    );
  return record;
}
export function ExistingRecordRecovery({
  draft,
  stage,
  section,
  owns,
  review,
  onResolved,
}: {
  draft: ReceptionDraft;
  stage: ReceptionCommandStage;
  section: string;
  owns: () => boolean;
  review: ExistingRecordReview;
  onResolved: () => void;
}) {
  const app = useApp(),
    live = useRef(app),
    mounted = useRef(true);
  live.current = app;
  const [id, setId] = useState(""),
    [checked, setChecked] = useState<Row>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const ar = app.lang === "ar";
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const check = async (adopt = false) => {
    if (!owns() || busy || !draft.versions["reviewRequired:" + stage]) return;
    const authority = live.current.actor,
      access = live.current.accessRevision;
    setBusy(true);
    setError("");
    try {
      const current = await review.read(id.trim());
      if (
        !mounted.current ||
        !owns() ||
        live.current.actor !== authority ||
        live.current.accessRevision !== access ||
        !draft.versions["reviewRequired:" + stage]
      )
        return;
      if (
        !adopt ||
        !checked ||
        JSON.stringify(current) !== JSON.stringify(checked)
      ) {
        setChecked(current);
        if (adopt)
          setError(
            ar
              ? "تغير السجل؛ راجع النتيجة الحالية ثم اعتمدها."
              : "Record changed; review its current audited outcome before adopting.",
          );
        return;
      }
      delete draft.sections[section];
      delete draft.versions[section];
      delete draft.versions["dirty:" + section];
      delete draft.versions["reviewRequired:" + stage];
      if (!draft.completedStages.includes(stage))
        draft.completedStages.push(stage);
      setChecked(undefined);
      setId("");
      review.onAdopt?.(current);
      onResolved();
      live.current.changed();
    } catch (e) {
      if (mounted.current && owns() && live.current.actor === authority) {
        setChecked(undefined);
        setError((e as Error).message);
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return (
    <div>
      <p>
        {ar
          ? "اختر السجل الموجود الذي يخص العملية السابقة. راجع هويته وحالته الحالية؛ اختياره لا يعيد إرسال الطلب السابق."
          : "Identify the existing record for the previous operation. Check its exact identity and current outcome before using it; this does not resend the previous request."}
      </p>
      <label>
        {ar ? "معرف السجل الموجود" : "Existing Record ID"}
        <input
          placeholder={fieldPlaceholder(
            ar ? "معرف السجل الموجود" : "Existing record ID",
            "text",
          )}
          aria-label={ar ? "معرف السجل الموجود" : "Existing Record ID"}
          value={id}
          disabled={busy}
          onChange={(e) => {
            setId(e.target.value);
            setChecked(undefined);
          }}
        />
      </label>
      <button
        disabled={busy || !id.trim() || !app.online}
        onClick={() => void check()}
      >
        {ar ? "فحص السجل الموجود" : "Check Existing Record"}
      </button>
      {checked && (
        <>
          <pre>{JSON.stringify(checked, null, 2)}</pre>
          <button
            disabled={busy || !app.online}
            onClick={() => void check(true)}
          >
            {ar
              ? "استخدام السجل الموجود بعد الفحص"
              : "Use Checked Existing Record"}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
