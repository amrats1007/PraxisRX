import { useOperationFeedback, useOperationNotice } from "../shared/operation-feedback";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { emptyDataText } from "../shared/i18n";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApplicationGate } from "../access/application-access";
import { api, ApiError, type Row } from "../shared/api";
import { State, useApp, useResource } from "../shared/ui";
import { Info, UsersRound, UserRound, X } from "lucide-react";
import { PatientSearch, PatientSearchResult } from "./patient-search";
import {
  receptionCapabilities,
  receptionPatientReference,
} from "../reception/reception-model";
import { MergeComparison } from "./patient-merge-comparison";
import { MergeLinkedVisits } from "./patient-merge-visits";
import { commandAttempt, type ReceptionDraft } from "../reception/reception-state";
import {
  runReceptionAttempt,
  isReceptionAttemptRunning,
} from "../reception/reception-command";
import Modal from "../shared/modal";
import "../reception/reception-apps.css";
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
    [error, setError, reportError, inlineError] = useOperationFeedback(),
    setNotice = useOperationNotice(),
    [merged, setMerged] = useState<{ source: string; target: string } | null>(
      null,
    ),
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
    sameFile = !!source && !!target && source.id === target.id,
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
  /*
   * The comparison is only ever visible through the explicit "Review selected
   * files" action. Whenever the selected pair changes — clearing a field or
   * re-picking a patient reviewed earlier in this session — drop the saved
   * review so it never auto-appears. An unresolved command retains its original
   * review so the same attempt can be recovered without issuing a new merge.
   * Runs in a layout effect so the stale
   * review is dropped before the browser paints the new pair, and re-renders
   * only when a saved review was actually dropped.
   */
  useLayoutEffect(() => {
    if (unresolved) return;
    if (
      draft.sections.mergeReview ||
      draft.versions["reviewRequired:patient.merge"]
    ) {
      delete draft.sections.mergeReview;
      delete draft.versions["reviewRequired:patient.merge"];
      render((n) => n + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pair]);
  const preview = useResource<Row>(
    allowed && pair && !sameFile && !unresolved && !completed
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
  const duplicateListRef = useRef<HTMLDivElement>(null);
  const [duplicateOrder, setDuplicateOrder] = useState<Map<string, number>>(
    () => new Map(),
  );
  /*
   * Rank the duplicate cards by their rendered height, tallest first, so the
   * grid pairs similar-size cards together: cards are placed in descending
   * height order via the CSS `order` property.
   */
  const sizeDuplicateOrder = () => {
    const list = duplicateListRef.current;
    if (!list) return;
    const cards = Array.from(
      list.querySelectorAll<HTMLElement>(".merge-duplicate-card"),
    );
    if (!cards.length) return;
    const ranked: Array<[string, number]> = cards
      .map((card): [string, number] => [
        card.dataset.mergeDuplicateId || "",
        Math.round(card.getBoundingClientRect().height),
      ])
      .sort((a, b) => b[1] - a[1])
      .map(([id], index) => [id, index]);
    setDuplicateOrder((previous) => {
      let same = previous.size === ranked.length;
      if (same)
        for (const [id, order] of ranked)
          if (previous.get(id) !== order) {
            same = false;
            break;
          }
      return same ? previous : new Map(ranked);
    });
  };
  useLayoutEffect(sizeDuplicateOrder, [duplicates.data]);
  useEffect(() => {
    const resize = () => sizeDuplicateOrder();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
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
    if (!owns() || busy || unresolved || completed || !pair || sameFile) return;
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
      sameFile ||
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
      /* Confirm the outcome in a popup and return the screen to its initial
         empty state: drop the completed draft and clear both selected files. */
      setMerged({
        source: receptionPatientReference({ ...source, ...reviewed.source }),
        target: receptionPatientReference({ ...target, ...reviewed.target }),
      });
      delete receptionDrafts.current[key];
      setNotice("");
      setError("");
      setSource(null);
      setTarget(null);
      changed();
    } catch (e) {
      if (owns()) {
        if (e instanceof ApiError && e.httpStatus === 409)
          draft.versions["reviewRequired:patient.merge"] = 1;
        reportError(e);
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
                  : "Source File"
                : ar
                  ? "الملف المرجعي"
                  : "Reference File";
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
                        : "Patient name, file number, phone or address"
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
                            : "Clear Source File"
                          : ar
                            ? "مسح الملف المرجعي"
                            : "Clear Reference File"
                      }
                      onClick={
                        which === "source"
                          ? () => {
                              /* Clearing the source also clears the
                                 reference file so the merge pair restarts. */
                              pick("source", null);
                              pick("target", null);
                            }
                          : () => pick(which, null)
                      }
                    >
                      <X size={17} aria-hidden="true" />
                    </button>
                  )}
                </div>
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
                  {ar ? "ملفات محتمل تكرارها" : "Possible Duplicates"}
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
            <div className="merge-duplicate-list" ref={duplicateListRef}>
              {duplicates.data.map((p) => (
                <button
                  type="button"
                  className="merge-duplicate-card"
                  key={p.id}
                  data-merge-duplicate-id={String(p.id)}
                  style={{ order: duplicateOrder.get(String(p.id)) ?? 0 }}
                  disabled={busy || unresolved}
                  onClick={() => pick("target", p)}
                >
                  <PatientSearchResult patient={p} />
                </button>
              ))}
            </div>
          </section>
        )}
        {pair &&
          !unresolved &&
          !completed &&
          (sameFile ? (
            <p className="merge-alert" role="alert">
              {ar
                ? "تم اختيار المريض نفسه في الملف المصدر والملف المرجعي. اختر ملفين مختلفين للمتابعة."
                : "The same patient is selected as both the source and reference file. Choose two different files to continue."}
            </p>
          ) : (
            <State resource={preview}>{null}</State>
          ))}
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
          {reviewed && (
            <div className="merge-decisions-layout">
              <section className="merge-family-card merge-card">
                <header className="merge-section-heading merge-family-heading">
                  <span className="merge-family-icon">
                    <UsersRound size={21} aria-hidden="true" />
                  </span>
                  <div>
                    <h2 id="merge-family-title">
                      {ar
                        ? "مراجعة علاقة ولي الأمر في الملف المصدر"
                        : "Review Family Links in the Source File"}
                    </h2>
                    <p>
                      {ar
                        ? "راجع كل علاقة وحدد القرار وسببه قبل تأكيد الدمج."
                        : "Review each family link and record your decision and reason before confirming the merge."}
                    </p>
                  </div>
                  {bindings.length > 0 && (
                    <span className="merge-family-progress">
                      <bdi dir="ltr">
                        {
                          bindings.filter(
                            (b) =>
                              ["retain-source", "revoke"].includes(
                                resolutions[b.bindingId]?.action,
                              ) && resolutions[b.bindingId]?.reason?.trim(),
                          ).length
                        }{" "}
                        / {bindings.length}
                      </bdi>{" "}
                      {ar ? "تمت مراجعتها" : "reviewed"}
                    </span>
                  )}
                </header>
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
                  {!bindings.length && (
                    <div className="merge-family-empty" data-empty-state="true">
                      <p data-empty-state="true">
                        {emptyDataText(ar, "patientMergeFamilyLinks")}
                      </p>
                    </div>
                  )}
                  {bindings.map((b) => (
                    <div className="merge-binding" key={b.bindingId}>
                      <div className="merge-binding-contact">
                        <span className="merge-binding-icon">
                          <UserRound size={17} aria-hidden="true" />
                        </span>
                        <strong className="merge-binding-name">
                          {b.contactName}
                        </strong>
                        {b.relationship && (
                          <span className="merge-binding-relationship">
                            {b.relationship}
                          </span>
                        )}
                      </div>
                      <label>
                        <span className="merge-binding-field-title">
                          {ar ? "القرار" : "Decision"}
                          <span className="required" aria-hidden="true">
                            {" "}
                            *
                          </span>
                        </span>
                        <select
                          required
                          aria-label={
                            ar
                              ? `القرار لجهة الاتصال ${b.contactName}`
                              : `Decision for ${b.contactName}`
                          }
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
                          <option value="" data-field-placeholder="true">
                            {ar ? "اختر القرار" : "Choose Decision"}
                          </option>
                          <option value="retain-source">
                            {ar ? "احتفاظ بالمصدر فقط" : "Retain Source Only"}
                          </option>
                          <option value="revoke">
                            {ar ? "إلغاء الرابط" : "Revoke Link"}
                          </option>
                        </select>
                      </label>
                      <label>
                        <span className="merge-binding-field-title">
                          {ar ? "سبب القرار" : "Decision Reason"}
                          <span className="required" aria-hidden="true">
                            {" "}
                            *
                          </span>
                        </span>
                        <input
                          type="text"
                          placeholder={fieldPlaceholder(
                            ar ? "سبب القرار" : "Decision reason",
                            "text",
                            lang,
                          )}
                          aria-label={
                            ar
                              ? `سبب القرار لجهة الاتصال ${b.contactName}`
                              : `Decision Reason for ${b.contactName}`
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
                    </div>
                  ))}
                </fieldset>
                {bindings.length > 0 && (
                  <p className="merge-family-help">
                    {ar
                      ? "الاحتفاظ بالرابط يتيح بيانات الملف المصدر فقط، ولا يمنح بيانات الملف المرجعي."
                      : "Retaining a link keeps source-file access only; it does not grant reference-file access."}
                  </p>
                )}
              </section>
            </div>
          )}
          {/* Conflict alerts sit right above the merge reason so the reviewer
              sees the block reason with the confirmation inputs. */}
          {reviewed && !!reviewed.conflicts?.length && (
            <p className="merge-alert" role="alert">
              {reviewed.conflicts.includes("two_open_visits")
                ? ar
                  ? "لا يمكن الدمج لوجود أكثر من زيارة مفتوحة بين الملفين؛ يُسمح بزيارة مفتوحة واحدة فقط لدى أحدهما."
                  : "Merge is blocked because the files have more than one open visit. Only one open visit on either file is allowed."
                : ar
                  ? "يوجد تعارض يمنع الدمج؛ راجع الملفات أولًا"
                  : "A conflict prevents merge; review the files first"}
            </p>
          )}
          <div
            className="merge-footer"
            data-reviewed={reviewed ? "true" : "false"}
          >
            {reviewed && (
              <label className="merge-reason-card reception-merge-reason">
                <span>
                  {ar ? "سبب الدمج" : "Merge Reason"}
                  <span className="required" aria-hidden="true">
                    {" "}
                    *
                  </span>
                </span>
                <input
                  type="text"
                  aria-label={ar ? "سبب الدمج" : "Merge Reason"}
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
                      ? "اكتب سبب الدمج باختصار"
                      : "Briefly state the reason for merging"
                  }
                  onChange={(e) => update("reason", e.target.value)}
                />
              </label>
            )}
            <div className="merge-actions">
              <button
                type="button"
                disabled={
                  !pair ||
                  !allowed ||
                  busy ||
                  unresolved ||
                  completed ||
                  sameFile
                }
                onClick={review}
              >
                {ar ? "مراجعة الملفين المختارين" : "Review Selected Files"}
              </button>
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
                      : "Retry Same Attempt and Review Outcome"
                    : ar
                      ? "تأكيد الدمج بعد المراجعة"
                      : "Confirm Reviewed Merge"}
                </button>
              )}
            </div>
            <p>
              <Info size={17} aria-hidden="true" />
              {ar
                ? "السجلات الأصلية محفوظة، وصلاحيات الأسرة حسب القرار المختار."
                : "Original records remain preserved; family access follows the chosen decision."}
            </p>
          </div>
        </form>
        {inlineError && (
          <p className="merge-alert" role="alert">
            {inlineError}
          </p>
        )}
      </section>
      {merged && (
        <Modal
          className="merge-success-dialog"
          title={ar ? "تم تأكيد الدمج" : "Merge Confirmed"}
          subtitle={
            ar ? "نتيجة دمج ملفي المريض" : "Result of merging the patient files"
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setMerged(null)}
          footer={
            <div className="form-actions">
              <button
                type="button"
                className="primary"
                onClick={() => setMerged(null)}
              >
                {ar ? "حسنًا" : "OK"}
              </button>
            </div>
          }
        >
          <p className="merge-notice" role="status">
            {ar
              ? "تم تأكيد الدمج مع الاحتفاظ بأصل السجلات وروابط الأسرة."
              : "Merge confirmed; original records and family links retained."}{" "}
            <span className="merge-result-reference">
              {ar ? "الملف" : "File"} <bdi dir="ltr">{merged.source}</bdi>{" "}
              {ar
                ? "مرتبط الآن بالملف المرجعي"
                : "is now linked to reference file"}{" "}
              <bdi dir="ltr">{merged.target}</bdi>
            </span>
          </p>
        </Modal>
      )}
    </>
  );
}
