import { useEffect, useRef, useState, type ReactNode } from "react";
import { type Row } from "./api";
import { useApp } from "./ui";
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
  children,
  label,
  adopt,
}: {
  draftKey: string;
  stage: ReceptionCommandStage;
  section: string;
  initial?: Row;
  version?: number;
  path: string;
  method?: string;
  body: (values: Row) => Row;
  onSaved?: (result: Row) => void;
  children: ReactNode;
  label: string;
  adopt?: { id: string; version: number; onAdopt: () => void };
}) {
  const app = useApp(),
    { actor, receptionDrafts, receptionAccessPending, online, lang, changed } =
      app,
    ar = lang === "ar";
  const draft = usePreparationDraft(draftKey),
    [revision, render] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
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
    !draft.attempts[stage]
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
      !!draft.versions["dirty:" + section] &&
      version !== undefined &&
      draft.versions[section] !== version;
  const form = useRef<HTMLFormElement>(null);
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
  }, [allowed, revision, version, JSON.stringify(initial)]);
  if (!allowed) return null;
  const submit = async () => {
    if (!owns() || busy || recovery) return;
    setBusy(true);
    setError("");
    try {
      const pending = unresolved
        ? attempt
        : commandAttempt(
            attempt,
            path,
            method,
            body({
              ...draft.sections[section],
              __version: draft.versions[section],
            }),
          );
      draft.attempts[stage] = pending;
      render((x) => x + 1);
      const result = await runReceptionAttempt<Row>(pending);
      if (!owns() || draft.attempts[stage] !== pending) return;
      if (!draft.completedStages.includes(stage))
        draft.completedStages.push(stage);
      delete draft.sections[section];
      delete draft.versions[section];
      delete draft.versions["dirty:" + section];
      onSaved?.(result);
      changed();
      render((x) => x + 1);
    } catch (e) {
      if (owns()) setError((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return (
    <div>
      {recovery ? (
        <div role="alert">
          <p>
            {ar
              ? "يلزم تبني سجل موجود بعد مراجعة النتيجة السابقة؛ غياب السجل من الصفحة لا يثبت عدم التنفيذ."
              : "Review and adopt an existing record to resolve the previous command. Absence from this page does not prove it failed."}
          </p>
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
              {ar ? "اعتماد السجل الحالي" : "Adopt current record"} · {adopt.id}
            </button>
          )}
        </div>
      ) : (
        <>
          <form
            ref={form}
            className="form-grid"
            onChange={(e) => {
              if (!owns() || unresolved) return;
              draft.sections[section] = {
                ...draft.sections[section],
                ...Object.fromEntries(new FormData(e.currentTarget).entries()),
              };
              draft.versions["dirty:" + section] = 1;
            }}
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <fieldset disabled={busy || !online || !!unresolved}>
              {children}
              <button type="submit">{label}</button>
            </fieldset>
          </form>
          {unresolved && (
            <button disabled={busy || !online} onClick={() => void submit()}>
              {ar ? "إعادة المحاولة بنفس الطلب" : "Retry same request"}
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
                    : "Current values for review"}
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
                  : "Use reviewed current version"}
              </button>
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
