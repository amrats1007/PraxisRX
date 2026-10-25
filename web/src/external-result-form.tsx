import { useState, useRef, useEffect } from "react";
import { Upload } from "lucide-react";
import { ResultHistoryCard, resultStatusLabel } from "./result-history-card";
import { useApplicationGate } from "./application-access";
import { api, download, field, parse, type Row } from "./api";
import { Field, State, useApp, useResource } from "./ui";
import { receptionPatientReference } from "./reception-model";
import { commandAttempt, receptionCommandPermissions } from "./reception-state";
import {
  runReceptionAttempt,
  isReceptionAttemptRunning,
} from "./reception-command";
import {
  PreparationForm,
  usePreparationDraft,
  ExistingRecordRecovery,
  existingScopedRecord,
} from "./visit-preparation-form";
export type ExternalResult = {
  id: string;
  patientId: string;
  patientNumber?: string;
  visitId?: string;
  name: string;
  category: string;
  testDate?: string;
  source?: string;
  provider?: string;
  status: string;
  recordId: string;
  sourceId?: string;
  result: Row;
  version: number;
  restricted: boolean;
  recordVersion: number;
  attachmentIds: string[];
};
export function ExternalResultForm({
  patientId,
  visitId,
  result,
  onSaved,
}: {
  patientId: string;
  visitId?: string;
  result?: ExternalResult;
  onSaved: () => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  return (
    <PreparationForm
      editFirst={!!result}
      draftKey={"external:" + (result?.id || patientId + ":" + (visitId || ""))}
      stage={result ? "result.correct" : "result.capture"}
      section="results"
      recoveryReview={{
        scope: [patientId, visitId, result?.id].join("|"),
        read: async (id) => {
          const x = await checkedExternalResult(id, patientId, visitId);
          if (result && x.sourceId !== result.id)
            throw new Error(
              "Correction must be linked to this original result",
            );
          return x;
        },
        onAdopt: () => onSaved(),
      }}
      version={result?.version}
      initial={{
        name: result?.name || "",
        category: result?.category || "laboratory",
        testDate: result?.testDate || "",
        source: result?.source || "",
        provider: result?.provider || "",
        text: parse(result?.result)?.text || "",
      }}
      path={
        result
          ? "/staff/external-results/" + result.id + "/correct"
          : "/staff/external-results"
      }
      label={
        result
          ? ar
            ? "حفظ التصحيح"
            : "Save correction"
          : ar
            ? "حفظ نتيجة خارجية"
            : "Save external result"
      }
      onSaved={onSaved}
      body={(v) => ({
        ...(!result
          ? { patientId, visitId: visitId || undefined }
          : { version: v.__version, reason: v.reason }),
        name: v.name,
        category: v.category,
        testDate: v.testDate || undefined,
        source: v.source || undefined,
        provider: v.provider || undefined,
        result: {
          ...(parse(result?.result) || {}),
          text: v.text ?? "",
        },
      })}
    >
      <Field name="name" label={ar ? "اسم الفحص" : "Test name"} required />
      <Field
        name="category"
        label={ar ? "الفئة" : "Category"}
        required
        options={Array.from(
          new Set([
            ...(result?.category?.trim() ? [result.category] : []),
            "laboratory",
            "imaging",
            "other",
          ]),
        ).map((value) => ({
          value,
          label: ar
            ? { laboratory: "معمل", imaging: "أشعة", other: "أخرى" }[value] ||
              value
            : value,
        }))}
      />
      <Field
        name="testDate"
        label={ar ? "تاريخ الفحص" : "Test date"}
        type="date"
      />
      <Field name="source" label={ar ? "مصدر النتيجة" : "Result source"} />
      <Field name="provider" label={ar ? "جهة الفحص" : "Provider"} />
      <Field
        name="text"
        label={
          ar
            ? "نص النتيجة (اختياري للمستند)"
            : "Result text (optional for document)"
        }
        type="textarea"
      />
      {result && (
        <Field name="reason" label={ar ? "سبب التصحيح" : "Correction reason"} />
      )}
    </PreparationForm>
  );
}
export function ExternalResultCard({
  id,
  guardian = false,
  record,
  compact = false,
  clinical = false,
}: {
  id: string;
  guardian?: boolean;
  record?: Row;
  compact?: boolean;
  clinical?: boolean;
}) {
  const { actor, lang, receptionAccessPending, notify, receptionDrafts } =
      useApp(),
    ar = lang === "ar",
    can = (p: string) =>
      !receptionAccessPending &&
      actor?.permissions.some((x) => x === "*" || x === p);
  const allowed =
    guardian ||
    can("results.read") ||
    can("clinical.read") ||
    can("results.capture") ||
    can("results.create");
  const r = useResource<ExternalResult>(
      allowed
        ? (guardian ? "/guardian" : "/staff") +
            "/external-results/" +
            encodeURIComponent(id)
        : null,
    ),
    [correct, setCorrect] = useState(false);
  if (!allowed) return null;
  const x = r.data;
  const correctionRecovery =
    !!receptionDrafts.current["external:" + id]?.versions[
      "reviewRequired:result.correct"
    ];
  const uploadRecovery =
    !!receptionDrafts.current["external-upload:" + id]?.versions[
      "reviewRequired:external.upload"
    ];
  const restrictionRecovery =
    !!receptionDrafts.current["external-restrict:" + id]?.versions[
      "reviewRequired:result.restrict"
    ];
  return (
    <State resource={r}>
      {x && (
        <ResultHistoryCard
          title={x.name}
          compact={compact}
          clinical={clinical}
          external
          status={
            compact || clinical
              ? resultStatusLabel(x.status, ar)
              : ar
                ? (
                    {
                      captured: "نتيجة محفوظة",
                      superseded: "نتيجة سابقة لها تصحيح",
                    } as Record<string, string>
                  )[x.status] || x.status
                : x.status
          }
          meta={[x.testDate, x.source, x.provider].filter(Boolean).join(" · ")}
        >
          <p className={clinical ? "clinical-result-origin" : undefined}>
            {ar ? "هوية المصدر الأصلية" : "Original source identity"}:{" "}
            {receptionPatientReference(x)} {x.sourceId && " · " + x.sourceId}
          </p>
          <pre
            className={
              clinical
                ? "preserve-lines clinical-result-text"
                : "preserve-lines"
            }
          >
            {typeof x.result?.text === "string"
              ? x.result.text
              : JSON.stringify(x.result, null, 2)}
          </pre>
          {(!clinical || x.attachmentIds.length > 0) && (
            <p
              className={clinical ? "clinical-result-document-hint" : undefined}
            >
              {ar
                ? "المستند المرفوع هو تقرير النتيجة"
                : "The uploaded document is the result report"}
            </p>
          )}
          {(guardian ||
            can("results.read") ||
            can("results.create") ||
            can("clinical.read") ||
            can("results.capture")) &&
            x.attachmentIds.map((file) => (
              <button
                key={file}
                onClick={() =>
                  download(
                    (guardian ? "/guardian" : "/staff") +
                      "/attachments/" +
                      file,
                    "PraxisRX-result-" + file,
                  ).catch((e) => notify(e.message, true))
                }
              >
                {ar
                  ? "عرض / تنزيل المستند الأصلي"
                  : "View / download original document"}{" "}
                · {file}
              </button>
            ))}
          {!guardian && can("results.capture") && x.status !== "superseded" && (
            <button
              className={clinical ? "clinical-result-correct" : undefined}
              aria-expanded={correct || correctionRecovery}
              onClick={() => setCorrect((v) => !v)}
            >
              {clinical &&
              !String(x.result?.text || "").trim() &&
              !Object.keys(x.result || {}).some((key) => key !== "text")
                ? ar
                  ? "إدخال النتيجة"
                  : "Enter result"
                : ar
                  ? "تصحيح النتيجة"
                  : "Correct external result"}
            </button>
          )}
          {(correct || correctionRecovery) &&
            !guardian &&
            can("results.capture") && (
              <ExternalResultForm
                patientId={x.patientId}
                visitId={x.visitId}
                result={x}
                onSaved={() => {
                  setCorrect(false);
                  r.reload();
                }}
              />
            )}
          {!guardian &&
            (x.recordId || restrictionRecovery) &&
            can("clinical.restrict") && (
              <details>
                <summary>
                  {ar ? "إدارة رؤية ولي الأمر" : "Guardian visibility"}
                </summary>
                <PreparationForm
                  editFirst
                  draftKey={"external-restrict:" + x.id}
                  stage="result.restrict"
                  recoveryReview={{
                    scope: [x.patientId, x.visitId, x.id, x.recordId].join("|"),
                    read: async (checkedId) => {
                      if (checkedId !== x.id)
                        throw new Error(
                          "Visibility must retain the exact original result",
                        );
                      const current = await checkedExternalResult(
                        checkedId,
                        x.patientId,
                        x.visitId,
                      );
                      if (current.recordId !== x.recordId)
                        throw new Error("Linked record identity changed");
                      return current;
                    },
                    onAdopt: () => r.reload(),
                  }}
                  section="resultRestriction"
                  version={x.recordVersion ?? record?.version}
                  initial={{ restricted: String(x.restricted) }}
                  path={"/staff/records/" + x.recordId + "/restrict"}
                  label={ar ? "حفظ الرؤية" : "Save visibility"}
                  body={(v) => ({
                    version: v.__version,
                    restricted: v.restricted === "true",
                    reason: v.reason,
                  })}
                  onSaved={() => r.reload()}
                >
                  <Field
                    name="restricted"
                    label={ar ? "الرؤية" : "Visibility"}
                    options={[
                      { value: "true", label: ar ? "مقيدة" : "Restricted" },
                      { value: "false", label: ar ? "متاحة" : "Visible" },
                    ]}
                    required
                  />
                  <Field name="reason" label={ar ? "السبب" : "Reason"} />
                </PreparationForm>
              </details>
            )}
          {!guardian &&
            can("attachments.upload") &&
            (can("results.capture") || can("results.create")) &&
            (x.status === "captured" || uploadRecovery) && (
              <ResultUpload
                compact={compact || clinical}
                patientId={x.patientId}
                visitId={x.visitId}
                externalResultId={x.id}
                onSaved={() => r.reload()}
              />
            )}
        </ResultHistoryCard>
      )}
    </State>
  );
}
export function ResultUpload({
  patientId,
  externalResultId,
  testOrderId,
  visitId,
  onSaved,
  compact = false,
}: {
  patientId: string;
  externalResultId?: string;
  testOrderId?: string;
  visitId?: string;
  onSaved: () => void;
  compact?: boolean;
}) {
  const applicationWritable = useApplicationGate();
  const app = useApp(),
    { lang, actor, receptionAccessPending, receptionDrafts, changed } = app,
    ar = lang === "ar",
    key =
      (externalResultId ? "external-upload:" : "test-upload:") +
      (externalResultId || testOrderId);
  const draft = usePreparationDraft(key, {
      patientId,
    }),
    [busy, setBusy] = useState(false),
    [selectedFileName, setSelectedFileName] = useState(""),
    [error, setError] = useState(""),
    [, render] = useState(0),
    owner = useRef(actor?.id).current,
    live = useRef(app),
    mounted = useRef(true);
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
    receptionDrafts.current[key] === draft &&
    !!live.current.actor &&
    receptionCommandPermissions(live.current.actor)[
      externalResultId ? "external.upload" : "result.upload"
    ];
  const stage = externalResultId ? "external.upload" : "result.upload",
    attempt = draft.attempts[stage],
    unresolved =
      attempt &&
      (attempt.status === "uncertain" || isReceptionAttemptRunning(attempt));
  const submit = async (file?: File, reason?: string) => {
    if (
      !owns() ||
      !applicationWritable("results") ||
      !applicationWritable("attachments") ||
      busy ||
      draft.versions["reviewRequired:" + stage]
    )
      return;
    setBusy(true);
    setError("");
    try {
      let pending = unresolved ? attempt : undefined;
      if (!pending) {
        if (!file) throw new Error(ar ? "اختر ملفًا" : "Select a file");
        const bytes = await file.arrayBuffer();
        if (!owns()) return;
        const fingerprint = Array.from(new Uint8Array(bytes)).join(",");
        pending = commandAttempt(
          draft.attempts[stage],
          "/staff/attachments",
          "POST",
          {
            patientId,
            externalResultId,
            testOrderId,
            reason: reason || undefined,
            uploadFile: file,
            fileName: file.name,
            fileType: file.type,
            fingerprint,
          },
        );
        draft.attempts[stage] = pending;
      }
      render((x) => x + 1);
      await runReceptionAttempt(pending);
      if (!owns() || draft.attempts[stage] !== pending) return;
      delete draft.sections.externalUpload;
      onSaved();
      changed();
      render((x) => x + 1);
    } catch (e) {
      if (owns()) setError((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  if (
    !actor ||
    receptionAccessPending ||
    !receptionCommandPermissions(actor)[stage]
  )
    return null;
  if (draft.versions["reviewRequired:" + stage])
    return (
      <div role="alert">
        <p>
          {ar
            ? "راجع المستند الموجود قبل محاولة رفع أخرى"
            : "Review the existing document before another upload attempt"}
        </p>
        <ExistingRecordRecovery
          key={key + ":" + stage + ":" + patientId + ":" + (visitId || "")}
          draft={draft}
          stage={stage}
          section="externalUpload"
          owns={owns}
          onResolved={() => render((x) => x + 1)}
          review={{
            read: async (id) => {
              const result = externalResultId
                ? await checkedExternalResult(
                    externalResultId,
                    patientId,
                    visitId,
                  )
                : await api<Row>(
                    "/staff/test-orders/" + encodeURIComponent(testOrderId!),
                  );
              if (
                field(result, "patientId") !== patientId ||
                result.id !== (externalResultId || testOrderId) ||
                (field(result, "visitId") || "") !== (visitId || "") ||
                !(Number(result.version) > 0)
              )
                throw new Error("Result identity/version mismatch");
              const file = await existingScopedRecord(
                "/staff/attachments?patientId=" + encodeURIComponent(patientId),
                id,
                (f) =>
                  f.patientId === patientId &&
                  f.uploadedBy === owner &&
                  !f.recordId &&
                  !f.threadId &&
                  (externalResultId
                    ? !f.testOrderId && result.attachmentIds.includes(f.id)
                    : f.testOrderId === testOrderId),
              );
              return { id: file.id, result, file };
            },
            onAdopt: () => onSaved(),
          }}
        />
      </div>
    );
  return (
    <div className={compact ? "result-upload" : undefined}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const file = (
            e.currentTarget.elements.namedItem("file") as HTMLInputElement
          ).files?.[0];
          const reason = (
            e.currentTarget.elements.namedItem(
              "reason",
            ) as HTMLInputElement | null
          )?.value;
          void submit(file, reason);
        }}
      >
        <fieldset
          disabled={
            busy ||
            !!unresolved ||
            receptionAccessPending ||
            !applicationWritable("results") ||
            !applicationWritable("attachments")
          }
        >
          {compact ? (
            <div className="result-upload-picker">
              <Upload size={25} aria-hidden="true" />
              <p>
                {ar
                  ? "أرفق تقرير الفحص أو صورته"
                  : "Attach the test report or its image"}
              </p>
              <label className="result-upload-file-control">
                <span>{ar ? "اختيار ملف" : "Choose file"}</span>
                <input
                  name="file"
                  type="file"
                  required
                  aria-label={ar ? "ملف النتيجة" : "Result document"}
                  onChange={(event) =>
                    setSelectedFileName(
                      event.currentTarget.files?.[0]?.name || "",
                    )
                  }
                />
              </label>
              {selectedFileName && (
                <span className="result-upload-file-name" dir="auto">
                  {selectedFileName}
                </span>
              )}
            </div>
          ) : (
            <Field
              name="file"
              type="file"
              label={ar ? "ملف النتيجة" : "Result document"}
              required
            />
          )}
          {testOrderId &&
            (compact ? (
              <details className="result-upload-reason">
                <summary>
                  {ar
                    ? "إضافة سبب لتصحيح المستند"
                    : "Add a document correction reason"}
                </summary>
                <Field
                  name="reason"
                  label={
                    ar
                      ? "سبب إضافة أو تصحيح المستند"
                      : "Additional/revised document reason"
                  }
                />
              </details>
            ) : (
              <Field
                name="reason"
                label={
                  ar
                    ? "سبب إضافة أو تصحيح المستند"
                    : "Additional/revised document reason"
                }
              />
            ))}
          <button
            disabled={
              busy ||
              !!unresolved ||
              receptionAccessPending ||
              !applicationWritable("results") ||
              !applicationWritable("attachments")
            }
            type="submit"
          >
            {ar ? "رفع المستند" : "Upload result document"}
          </button>
        </fieldset>
      </form>
      {unresolved && !busy && (
        <button
          disabled={
            busy ||
            !applicationWritable("results") ||
            !applicationWritable("attachments")
          }
          onClick={() => void submit()}
        >
          {ar ? "إعادة رفع نفس المستند" : "Retry same upload"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export async function checkedExternalResult(
  id: string,
  patientId: string,
  visitId?: string,
): Promise<ExternalResult> {
  const x = await api<ExternalResult>(
    "/staff/external-results/" + encodeURIComponent(id),
  );
  if (
    x.id !== id ||
    x.patientId !== patientId ||
    (x.visitId || "") !== (visitId || "") ||
    !(x.version > 0) ||
    !(x.recordVersion > 0) ||
    !x.recordId
  )
    throw new Error(
      "Existing result does not match the exact original patient, visit and linked record version",
    );
  return x;
}
