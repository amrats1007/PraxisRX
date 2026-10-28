import { fieldPlaceholder } from "./field-placeholder";
import { emptyDataText } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { useApplicationGate } from "./application-access";
import { api, ApiError, type Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { Folder, Info, X } from "lucide-react";
import { PatientSearch, PatientSearchResult } from "./patient-search";
import {
  receptionCapabilities,
  receptionPatientReference,
} from "./reception-model";
import { MergeComparison } from "./patient-merge-comparison";
import { MergeLinkedVisits } from "./patient-merge-visits";
import { commandAttempt, type ReceptionDraft } from "./reception-state";
import {
  runReceptionAttempt,
  isReceptionAttemptRunning,
} from "./reception-command";
import "./reception-apps.css";
import "./patient-merge.css";
export function PatientMerge() {
  const applicationWritable = useApplicationGate();
  const {
      actor,
      lang,
      workflowContext,
      receptionDrafts,
      receptionAccessPending,
      changed,
      online,
    } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor),
    authorized = c.registryRead && c.merge,
    allowed = authorized && !receptionAccessPending;
  const [source, setSource] = useState<Row | null>(
      workflowContext?.patientId
        ? {
            id: workflowContext.patientId,
            name: workflowContext.patientName,
            patientNumber: workflowContext.patientNumber,
          }
        : null,
    ),
    [target, setTarget] = useState<Row | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [, render] = useState(0);
  const owner = useRef(actor?.id).current,
    mounted = useRef(true),
    live = useRef({ actor, allowed, source, target });
  live.current = { actor, allowed, source, target };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const pair = source && target ? `${source.id}|${target.id}` : "",
    key = `patient-merge:${pair}`;
  const draft: ReceptionDraft =
    receptionDrafts.current[key] ||
    (receptionDrafts.current[key] = {
      key,
      context: { patientId: source?.id },
      completedStages: [],
      versions: {},
      sections: { mergeFields: {} },
      attempts: {},
    });
  const fields = draft.sections.mergeFields || {},
    completed = draft.completedStages.includes("patient.merge"),
    reviewed = draft.sections.mergeReview?.preview as Row | undefined,
    attempt = draft.attempts["patient.merge"],
    unresolved =
      !!attempt &&
      (attempt.status === "uncertain" ||
        isReceptionAttemptRunning(attempt) ||
        (attempt.status === "confirmed" &&
          !draft.completedStages.includes("patient.merge")));
  const preview = useResource<Row>(
    allowed && pair && !unresolved && !completed
      ? `/staff/patients/${encodeURIComponent(source!.id)}/merge-preview?targetId=${encodeURIComponent(target!.id)}`
      : null,
  );
  const duplicates = useResource<Row[]>(
    allowed && source && !unresolved && !completed
      ? `/staff/patients/${encodeURIComponent(source.id)}/duplicates`
      : null,
  );
  const stale =
    !!reviewed &&
    !!preview.data &&
    preview.data !== draft.sections.mergeReview?.previewAtReviewStart &&
    reviewed.reviewToken !== preview.data.reviewToken;
  const update = (name: string, value: any) => {
    draft.sections.mergeFields = { ...fields, [name]: value };
    setNotice("");
    render((n) => n + 1);
  };
  const resolutions = fields.resolutions || {};
  const bindings = (reviewed?.bindingDecisions || []) as Row[];
  const complete =
    !!fields.reason?.trim() &&
    bindings.every(
      (b) =>
        ["retain-source", "revoke"].includes(
          resolutions[b.bindingId]?.action,
        ) && resolutions[b.bindingId]?.reason?.trim(),
    );
  const owns = () =>
    mounted.current &&
    live.current.actor?.id === owner &&
    live.current.allowed &&
    !live.current.actor?.mustChangePassword &&
    `${live.current.source?.id}|${live.current.target?.id}` === pair &&
    receptionDrafts.current[key] === draft;
  const review = async () => {
    if (!owns() || busy || unresolved || completed || !pair) return;
    const previewAtReviewStart = preview.data;
    setBusy(true);
    setError("");
    try {
      const fresh = await api<Row>(
        `/staff/patients/${encodeURIComponent(source!.id)}/merge-preview?targetId=${encodeURIComponent(target!.id)}`,
      );
      if (!owns()) return;
      // The manual response supersedes this cached snapshot, not later updates.
      draft.sections.mergeReview = { preview: fresh, previewAtReviewStart };
      draft.sections.mergeFields = {
        ...fields,
        resolutions: Object.fromEntries(
          (fresh.bindingDecisions || []).map((b: Row) => [
            b.bindingId,
            resolutions[b.bindingId] || { action: "", reason: "" },
          ]),
        ),
      };
      delete draft.attempts["patient.merge"];
      delete draft.versions["reviewRequired:patient.merge"];
      setNotice("");
      preview.reload();
      render((n) => n + 1);
    } catch (e) {
      if (owns()) setError((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  const submit = async () => {
    if (
      !owns() ||
      !applicationWritable("patients") ||
      busy ||
      !online ||
      completed ||
      !reviewed ||
      (!unresolved && (!complete || stale || reviewed.conflicts?.length))
    )
      return;
    setBusy(true);
    setError("");
    try {
      let current = attempt;
      if (!unresolved) {
        const fresh = await api<Row>(
          `/staff/patients/${encodeURIComponent(source!.id)}/merge-preview?targetId=${encodeURIComponent(target!.id)}`,
        );
        if (!owns()) return;
        if (fresh.reviewToken !== reviewed.reviewToken) {
          preview.reload();
          draft.versions["reviewRequired:patient.merge"] = 1;
          throw new Error(
            ar
              ? "تغيّرت الملفات أو الالتزامات؛ راجع المقارنة مرة أخرى"
              : "Files or obligations changed; review again",
          );
        }
        const body = {
          targetId: target!.id,
          version: reviewed.source.version,
          reason: fields.reason.trim(),
          bindingResolutions: bindings.map((b) => ({
            bindingId: b.bindingId,
            action: resolutions[b.bindingId].action,
            reason: resolutions[b.bindingId].reason.trim(),
          })),
        };
        current = commandAttempt(
          attempt,
          `/staff/patients/${encodeURIComponent(source!.id)}/merge`,
          "POST",
          body,
          { "X-Merge-Review": reviewed.reviewToken },
        );
        draft.attempts["patient.merge"] = current;
      }
      await runReceptionAttempt<Row>(current!);
      if (!owns()) return;
      const actual = await api<Row>(
        `/staff/patients/${encodeURIComponent(source!.id)}`,
      );
      if (!owns()) return;
      if (actual.canonicalId !== target!.id)
        throw new Error(
          ar
            ? "راجع الربط الحالي للملف قبل تأكيد النتيجة"
            : "Review current file reference before confirming the outcome",
        );
      draft.completedStages = ["patient.merge"];
      setNotice(
        ar
          ? "تم تأكيد الدمج مع الاحتفاظ بأصل السجلات وروابط الأسرة"
          : "Merge confirmed; original records and family links retained",
      );
      changed();
    } catch (e) {
      if (owns()) {
        if (e instanceof ApiError && e.httpStatus === 409)
          draft.versions["reviewRequired:patient.merge"] = 1;
        setError((e as Error).message);
      }
    } finally {
      if (mounted.current) {
        setBusy(false);
        render((n) => n + 1);
      }
    }
  };
  if (!authorized) return null;
  const pick = (which: "source" | "target", p: Row | null) => {
    if (unresolved || busy) return;
    if (which === "source") setSource(p);
    else setTarget(p);
    setError("");
    setNotice("");
  };
  return (
    <>
      <section className="patient-file patient-merge reception-app-panel">
        <div className="reception-merge-files merge-file-selection">
          {(["source", "target"] as const).map((which) => {
            const patient = which === "source" ? source : target;
            const title =
              which === "source"
                ? ar
                  ? "الملف المصدر"
                  : "Source file"
                : ar
                  ? "الملف المرجعي"
                  : "Reference file";
            return (
              <fieldset
                key={which}
                disabled={busy || unresolved}
                aria-label={title}
              >
                <legend>{title}</legend>
                <div className="merge-file-search" data-selected={!!patient}>
                  <PatientSearch
                    value={patient?.name || ""}
                    onSelect={(p) => pick(which, p)}
                    onNew={() => {}}
                    showNew={false}
                    maxResults={10}
                    resultPresentation="reception"
                    fieldPresentation="reception"
                    label={
                      which === "source"
                        ? ar
                          ? "سيتم ربطه بالملف المرجعي."
                          : "Will be linked to the reference file."
                        : ar
                          ? "الملف الذي سيبقى مرجعيًا."
                          : "The file that will remain the reference."
                    }
                    placeholder={
                      ar
                        ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
                        : "Patient name, patient number, phone or address"
                    }
                  />
                  {patient && (
                    <button
                      type="button"
                      className="merge-clear-file"
                      aria-label={
                        which === "source"
                          ? ar
                            ? "مسح الملف المصدر"
                            : "Clear source file"
                          : ar
                            ? "مسح الملف المرجعي"
                            : "Clear reference file"
                      }
                      onClick={() => pick(which, null)}
                    >
                      <X size={17} aria-hidden="true" />
                    </button>
                  )}
                </div>
                {patient && (
                  <div className="merge-selected-file">
                    <Folder size={19} aria-hidden="true" />
                    <span>{ar ? "رقم الملف:" : "File number:"}</span>
                    <strong>
                      <bdi dir="ltr">
                        {receptionPatientReference(
                          reviewed && reviewed[which]?.id === patient.id
                            ? { ...patient, ...reviewed[which] }
                            : patient,
                        )}
                      </bdi>
                    </strong>
                  </div>
                )}
              </fieldset>
            );
          })}
        </div>
        {source && !target && !!duplicates.data?.length && (
          <section
            className="merge-duplicates merge-card"
            aria-labelledby="merge-duplicates-title"
          >
            <header className="merge-section-heading">
              <div>
                <h2 id="merge-duplicates-title">
                  {ar ? "ملفات محتمل تكرارها" : "Possible duplicates"}
                </h2>
                <p>
                  {ar
                    ? "راجع بيانات الملف قبل اختياره كمرجع للدمج"
                    : "Review the file details before selecting it as the merge reference"}
                </p>
              </div>
              <span className="merge-section-count">
                {duplicates.data.length}
              </span>
            </header>
            <div className="merge-duplicate-list">
              {duplicates.data.map((p) => (
                <button
                  type="button"
                  className="merge-duplicate-card"
                  key={p.id}
                  disabled={busy || unresolved}
                  onClick={() => pick("target", p)}
                >
                  <PatientSearchResult patient={p} />
                </button>
              ))}
            </div>
          </section>
        )}
        {pair && !unresolved && !completed && (
          <State resource={preview}>{null}</State>
        )}
        {!completed &&
          (stale || draft.versions["reviewRequired:patient.merge"]) && (
            <p className="merge-alert" role="alert">
              {ar
                ? "تغيّرت الملفات أو الالتزامات؛ راجع المقارنة مرة أخرى"
                : "Files or obligations changed; review again"}
            </p>
          )}
        {reviewed && <MergeComparison preview={reviewed} />}
        {reviewed && !completed && pair && (
          <MergeLinkedVisits
            key={pair}
            sourceId={source!.id}
            targetId={target!.id}
            active={allowed && !unresolved}
          />
        )}
        <form
          className="merge-confirmation-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="merge-decisions-layout">
            <section className="merge-family-card merge-card">
              <h2 id="merge-family-title">
                {ar
                  ? "مراجعة علاقة ولي الأمر في الملف المصدر"
                  : "Review family links in the source file"}
              </h2>
              <fieldset
                className="merge-family-decisions"
                aria-labelledby="merge-family-title"
                disabled={
                  busy ||
                  unresolved ||
                  !applicationWritable("patients") ||
                  draft.completedStages.includes("patient.merge")
                }
              >
                {!reviewed && (
                  <p className="merge-muted">
                    {ar
                      ? "اختر الملفين واضغط مراجعة لعرض روابط الأسرة المطلوب اتخاذ قرار بشأنها."
                      : "Select both files and review them to see family links requiring a decision."}
                  </p>
                )}
                {reviewed && !bindings.length && (
                  <div className="merge-family-empty" data-empty-state="true">
                    <p data-empty-state="true">
                      {emptyDataText(ar, "patientMergeFamilyLinks")}
                    </p>
                  </div>
                )}
                {bindings.map((b) => (
                  <div className="merge-binding" key={b.bindingId}>
                    <dl className="merge-binding-contact">
                      <div>
                        <dt>{ar ? "ولي الأمر" : "Guardian"}</dt>
                        <dd>
                          <span>{b.contactName}</span>
                          {b.relationship && (
                            <>
                              {" "}
                              / <span>{b.relationship}</span>
                            </>
                          )}
                        </dd>
                      </div>
                    </dl>
                    <label>
                      <span className="merge-binding-field-title">
                        {ar
                          ? `القرار لجهة الاتصال ${b.contactName}`
                          : `Decision for ${b.contactName}`}
                        <span className="required" aria-hidden="true">
                          {" "}
                          *
                        </span>
                      </span>
                      <select
                        required
                        value={resolutions[b.bindingId]?.action || ""}
                        onChange={(e) =>
                          update("resolutions", {
                            ...resolutions,
                            [b.bindingId]: {
                              ...resolutions[b.bindingId],
                              action: e.target.value,
                            },
                          })
                        }
                      >
                        <option value="">
                          {ar ? "اختر القرار" : "Choose decision"}
                        </option>
                        <option value="retain-source">
                          {ar ? "احتفاظ بالمصدر فقط" : "Retain source only"}
                        </option>
                        <option value="revoke">
                          {ar ? "إلغاء الرابط" : "Revoke link"}
                        </option>
                      </select>
                    </label>
                    <label>
                      <span className="merge-binding-field-title">
                        {ar
                          ? `سبب القرار لجهة الاتصال ${b.contactName}`
                          : `Decision reason for ${b.contactName}`}
                        <span className="required" aria-hidden="true">
                          {" "}
                          *
                        </span>
                      </span>
                      <textarea
                        placeholder={fieldPlaceholder(
                          ar
                            ? `سبب القرار لجهة الاتصال ${b.contactName}`
                            : `Decision reason for ${b.contactName}`,
                          "textarea",
                          lang,
                        )}
                        aria-label={
                          ar
                            ? `سبب القرار لجهة الاتصال ${b.contactName}`
                            : `Decision reason for ${b.contactName}`
                        }
                        required
                        value={resolutions[b.bindingId]?.reason || ""}
                        onChange={(e) =>
                          update("resolutions", {
                            ...resolutions,
                            [b.bindingId]: {
                              ...resolutions[b.bindingId],
                              reason: e.target.value,
                            },
                          })
                        }
                      />
                    </label>
                    <p className="merge-family-help">
                      {ar
                        ? "الاحتفاظ بالرابط يتيح بيانات الملف المصدر فقط، ولا يمنح بيانات الملف المرجعي."
                        : "Retaining this link keeps source-file access only; it does not grant reference-file access."}
                    </p>
                  </div>
                ))}
              </fieldset>
            </section>
            <section className="merge-reason-card merge-card">
              <h2 id="merge-reason-title">
                {ar ? "سبب الدمج" : "Merge reason"}
                <span className="required" aria-hidden="true">
                  {" "}
                  *
                </span>
              </h2>
              <label className="reception-merge-reason">
                <textarea
                  aria-label={ar ? "سبب الدمج" : "Merge reason"}
                  required
                  disabled={
                    !pair ||
                    busy ||
                    unresolved ||
                    draft.completedStages.includes("patient.merge")
                  }
                  value={fields.reason || ""}
                  placeholder={
                    ar
                      ? "سبب موثق بعد مراجعة هوية المريض وروابط أولياء الأمور"
                      : "Document the reason after reviewing patient identity and guardian links"
                  }
                  onChange={(e) => update("reason", e.target.value)}
                />
              </label>
            </section>
          </div>
          <div className="merge-footer">
            <div className="merge-actions">
              {reviewed && (
                <button
                  className="primary"
                  type="submit"
                  disabled={
                    busy ||
                    !online ||
                    !applicationWritable("patients") ||
                    (!unresolved &&
                      (!complete ||
                        stale ||
                        !!reviewed.conflicts?.length ||
                        !!draft.versions["reviewRequired:patient.merge"] ||
                        draft.completedStages.includes("patient.merge")))
                  }
                >
                  {unresolved && !busy
                    ? ar
                      ? "إعادة المحاولة نفسها ومراجعة النتيجة"
                      : "Retry same attempt and review outcome"
                    : ar
                      ? "تأكيد الدمج بعد المراجعة"
                      : "Confirm reviewed merge"}
                </button>
              )}
              <button
                type="button"
                disabled={
                  !pair ||
                  !allowed ||
                  busy ||
                  unresolved ||
                  completed ||
                  source?.id === target?.id
                }
                onClick={review}
              >
                {ar ? "مراجعة الملفين المختارين" : "Review selected files"}
              </button>
            </div>
            <p>
              <Info size={17} aria-hidden="true" />
              {ar
                ? "السجلات الأصلية محفوظة، وصلاحيات الأسرة حسب القرار المختار."
                : "Original records remain preserved; family access follows the chosen decision."}
            </p>
          </div>
        </form>
        {error && (
          <p className="merge-alert" role="alert">
            {error}
          </p>
        )}
        {(notice || completed) && (
          <p className="merge-notice" role="status">
            {notice ||
              (ar
                ? "تم تأكيد الدمج مع الاحتفاظ بأصل السجلات وروابط الأسرة"
                : "Merge confirmed; original records and family links retained")}
            {completed && (
              <span className="merge-result-reference">
                {ar ? "الملف" : "File"}{" "}
                <bdi dir="ltr">
                  {receptionPatientReference({
                    ...source,
                    ...reviewed?.source,
                  })}
                </bdi>{" "}
                {ar
                  ? "مرتبط الآن بالملف المرجعي"
                  : "is now linked to reference file"}{" "}
                <bdi dir="ltr">
                  {receptionPatientReference({
                    ...target,
                    ...reviewed?.target,
                  })}
                </bdi>
              </span>
            )}
          </p>
        )}
      </section>
    </>
  );
}
