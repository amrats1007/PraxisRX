import { useEffect, useRef, useState } from "react";
import { useApplicationGate } from "./application-access";
import { api, ApiError, type Row } from "./api";
import { Card, State, useApp, useResource } from "./ui";
import { PatientSearch, PatientIdentity } from "./patient-search";
import { patientBirthDate } from "./patient-birth";
import { AppointmentSchedule } from "./appointment-schedule";
import { receptionCapabilities, receptionLabel } from "./reception-model";
import { commandAttempt, type ReceptionDraft } from "./reception-state";
import {
  runReceptionAttempt,
  isReceptionAttemptRunning,
} from "./reception-command";
import "./reception-apps.css";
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
  const selectionKey = "patient-merge:selection";
  const selection =
    receptionDrafts.current[selectionKey] ||
    (receptionDrafts.current[selectionKey] = {
      key: selectionKey,
      context: {},
      completedStages: [],
      versions: {},
      sections: { mergeSelection: {} },
      attempts: {},
    });
  const [source, setSource] = useState<Row | null>(
      selection.sections.mergeSelection?.source ||
        (workflowContext?.patientId
          ? { id: workflowContext.patientId, name: workflowContext.patientName }
          : null),
    ),
    [target, setTarget] = useState<Row | null>(
      selection.sections.mergeSelection?.target || null,
    ),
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
  useEffect(() => {
    if (receptionDrafts.current[selectionKey] === selection && allowed)
      selection.sections.mergeSelection = { source, target };
  }, [source, target, allowed]);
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
    reviewed = draft.sections.mergeReview?.preview as Row | undefined,
    attempt = draft.attempts["patient.merge"],
    unresolved =
      !!attempt &&
      (attempt.status === "uncertain" ||
        isReceptionAttemptRunning(attempt) ||
        (attempt.status === "confirmed" &&
          !draft.completedStages.includes("patient.merge")));
  const preview = useResource<Row>(
    allowed && pair
      ? `/staff/patients/${encodeURIComponent(source!.id)}/merge-preview?targetId=${encodeURIComponent(target!.id)}`
      : null,
  );
  const duplicates = useResource<Row[]>(
    allowed && source
      ? `/staff/patients/${encodeURIComponent(source.id)}/duplicates`
      : null,
  );
  const stale =
    !!reviewed &&
    !!preview.data &&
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
    if (!owns() || busy || unresolved || !pair) return;
    setBusy(true);
    setError("");
    try {
      const fresh = await api<Row>(
        `/staff/patients/${encodeURIComponent(source!.id)}/merge-preview?targetId=${encodeURIComponent(target!.id)}`,
      );
      if (!owns()) return;
      draft.sections.mergeReview = { preview: fresh };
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
  const pick = (which: "source" | "target", p: Row) => {
    if (unresolved || busy) return;
    if (which === "source") setSource(p);
    else setTarget(p);
    setError("");
    setNotice("");
  };
  return (
    <section className="patient-file patient-merge reception-app-panel">
      <p>
        {ar
          ? "اختر الملف المكرر والملف المرجعي بعد التحقق من أنهما لنفس الطفل. يحتفظ الدمج بأصل الزيارات والمدفوعات وروابط الأسرة."
          : "Choose the duplicate and reference file after verifying the same child. Merge preserves original visits, payments and family links."}
      </p>
      <div className="form-grid reception-merge-files">
        <fieldset
          disabled={busy || unresolved}
          aria-label={ar ? "الملف المصدر" : "Source file"}
        >
          <legend>{ar ? "الملف المصدر" : "Source file"}</legend>
          <PatientSearch
            value={source?.name || ""}
            onSelect={(p) => pick("source", p)}
            onNew={() => {}}
            showNew={false}
            label={ar ? "ابحث عن الملف المصدر" : "Find source file"}
          />
          {source && <PatientIdentity patient={source} />}
        </fieldset>
        <fieldset
          disabled={busy || unresolved}
          aria-label={ar ? "الملف المرجعي" : "Reference file"}
        >
          <legend>{ar ? "الملف المرجعي" : "Reference file"}</legend>
          <PatientSearch
            value={target?.name || ""}
            onSelect={(p) => pick("target", p)}
            onNew={() => {}}
            showNew={false}
            label={ar ? "ابحث عن الملف المرجعي" : "Find reference file"}
            placeholder={
              ar
                ? "ابحث واختر الملف الذي سيبقى مرجعيًا"
                : "Find the file that will remain the reference"
            }
          />
          {target && <PatientIdentity patient={target} />}
        </fieldset>
      </div>
      <label className="reception-merge-reason">
        {ar ? "سبب الدمج" : "Merge reason"}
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
              ? "سبب موثق بعد مراجعة بيانات الطفل وروابط أولياء الأمور"
              : "Document the reason after reviewing the child's identity and guardian links"
          }
          onChange={(e) => update("reason", e.target.value)}
        />
      </label>
      <div className="reception-app-row reception-merge-note">
        <strong>
          {ar
            ? "مراجعة الهوية وروابط أولياء الأمور قبل الدمج"
            : "Review identity and guardian links before merging"}
        </strong>
        <small>
          {ar
            ? "أرقام الملفات القديمة والتاريخ تظل محفوظة"
            : "Previous file numbers and history remain preserved"}
        </small>
      </div>
      {source && !target && !!duplicates.data?.length && (
        <Card title={ar ? "ملفات محتمل تكرارها" : "Possible duplicates"}>
          {duplicates.data.map((p) => (
            <button
              type="button"
              key={p.id}
              disabled={busy || unresolved}
              onClick={() => pick("target", p)}
            >
              <PatientIdentity patient={p} />
            </button>
          ))}
        </Card>
      )}
      {pair && (
        <>
          <State resource={preview}>{null}</State>
          <button
            type="button"
            disabled={
              !allowed || busy || unresolved || source?.id === target?.id
            }
            onClick={review}
          >
            {ar ? "مراجعة الملفين المختارين" : "Review selected files"}
          </button>
        </>
      )}
      {(stale || draft.versions["reviewRequired:patient.merge"]) && (
        <p role="alert">
          {ar
            ? "تغيّرت الملفات أو الالتزامات؛ راجع المقارنة مرة أخرى"
            : "Files or obligations changed; review again"}
        </p>
      )}
      {reviewed && (
        <>
          <Card
            title={ar ? "المقارنة التي تمت مراجعتها" : "Reviewed comparison"}
            className="reception-merge-review"
          >
            <div className="form-grid">
              {[reviewed.source, reviewed.target].map((p: Row, i: number) => (
                <div key={p.id}>
                  <h3>
                    {i === 0
                      ? ar
                        ? "المصدر"
                        : "Source"
                      : ar
                        ? "المرجع"
                        : "Reference"}
                  </h3>
                  <PatientIdentity patient={p} />
                  <p>
                    {patientBirthDate(p, lang)} ·{" "}
                    {receptionLabel(p.gender, lang)}
                  </p>
                  {p.identityReason && <p>{p.identityReason}</p>}
                </div>
              ))}
            </div>
            <h3>{ar ? "المواعيد النشطة" : "Active appointments"}</h3>
            {!reviewed.activeAppointments?.length && (
              <p>{ar ? "لا توجد مواعيد نشطة" : "No active appointments"}</p>
            )}
            {reviewed.activeAppointments?.map((a: Row) => (
              <p key={a.id}>
                {a.patientId === reviewed.source.id
                  ? ar
                    ? "المصدر"
                    : "Source"
                  : ar
                    ? "المرجع أو ملف سابق"
                    : "Reference or prior file"}{" "}
                · <AppointmentSchedule appointment={a} lang={lang} /> ·{" "}
                {receptionLabel(a.status, lang)}
              </p>
            ))}
            <h3>{ar ? "الزيارات المفتوحة" : "Open visits"}</h3>
            {reviewed.openVisits?.map((v: Row) => (
              <p key={v.id}>
                {receptionLabel(v.status, lang)} · {ar ? "الدور" : "Queue"}{" "}
                {v.queueOrder}
              </p>
            ))}
            <h3>{ar ? "المهام المنتظرة" : "Pending tasks"}</h3>
            {reviewed.pendingTaskCounts?.map((t: Row, i: number) => (
              <p key={i}>
                {receptionLabel(t.kind, lang)} · {t.count}
              </p>
            ))}
            {!!reviewed.conflicts?.length && (
              <p role="alert">
                {ar
                  ? "يوجد تعارض يمنع الدمج؛ أنهِ الزيارة المفتوحة أو راجع الملفات أولًا"
                  : "A conflict prevents merge; resolve the open visits or review the files first"}
              </p>
            )}
          </Card>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <fieldset
              disabled={
                busy ||
                unresolved ||
                !applicationWritable("patients") ||
                draft.completedStages.includes("patient.merge")
              }
            >
              {bindings.map((b) => (
                <Card key={b.bindingId} title={b.contactName}>
                  <p>{b.relationship}</p>
                  <p>
                    {ar
                      ? "الاحتفاظ بالرابط يتيح بيانات الملف المصدر فقط، ولا يمنح بيانات الملف المرجعي."
                      : "Retaining this link keeps source-file access only; it does not grant reference-file access."}
                  </p>
                  <label>
                    {ar
                      ? `القرار لجهة الاتصال ${b.contactName}`
                      : `Decision for ${b.contactName}`}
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
                    {ar
                      ? `سبب القرار لجهة الاتصال ${b.contactName}`
                      : `Decision reason for ${b.contactName}`}
                    <textarea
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
                </Card>
              ))}
            </fieldset>
            <button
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
          </form>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
