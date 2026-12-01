import { useOperationFeedback } from "./operation-feedback";
import { ToastOnlyError } from "./operation-errors";
import { resultContentMessage, stageResultFiles } from "./result-content";
import type { StagedResultFile } from "./result-content";
import { ActionButton } from "./action-button";
import { RequiredMark } from "./required-mark";
import { useState, useRef, useEffect } from "react";
import { Upload } from "lucide-react";
import { ResultHistoryCard, resultStatusLabel } from "./result-history-card";
import { ClinicalExternalResult } from "./clinical-external-result";
import { fileDate } from "./patient-file-date";
import { useApplicationGate } from "./application-access";
import { api, download, field, parse, type Row } from "./api";
import {
  investigationCategories,
  investigationCategoryLabel,
} from "./investigation-categories";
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
  onCancel,
  captureAttachment = false,
  saveLabel,
}: {
  patientId: string;
  visitId?: string;
  result?: ExternalResult;
  onSaved: () => void;
  onCancel?: () => void;
  captureAttachment?: boolean;
  saveLabel?: string;
}) {
  const { lang, actor, receptionAccessPending } = useApp(),
    ar = lang === "ar";
  const applicationWritable = useApplicationGate();
  const [files, setFiles] = useState<File[]>([]);
  const stagedFiles = useRef(new Map<File, StagedResultFile>());
  const mayAttach =
    captureAttachment &&
    !result &&
    !!actor &&
    !receptionAccessPending &&
    receptionCommandPermissions(actor)["external.upload"];
  const saved = (_value: Row) => {
    onSaved();
  };
  const catalog = useResource<Row>("/staff/clinical-master-data");
  return (
    <PreparationForm
      submitAction="save"
      editFirst={!!result}
      draftKey={"external:" + (result?.id || patientId + ":" + (visitId || ""))}
      stage={result ? "result.correct" : "result.capture"}
      section="results"
      recoveryReview={{
        scope: [patientId, visitId, result?.id].join("|"),
        read: async (id) => {
          const x = await checkedExternalResult(id, patientId, visitId);
          // Corrections overwrite the result in place; older saves linked a
          // new copy back to it.
          if (result && x.id !== result.id && x.sourceId !== result.id)
            throw new Error(
              "Correction must be linked to this original result",
            );
          return x;
        },
        onAdopt: saved,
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
        saveLabel ||
        (result
          ? ar
            ? "حفظ التصحيح"
            : "Save Correction"
          : ar
            ? "حفظ"
            : "Save")
      }
      onSaved={saved}
      onCancel={onCancel}
      cancelCreate={!!onCancel}
      beforeSubmit={async () => {
        if (files.length && (!mayAttach || !applicationWritable("attachments")))
          throw new Error(
            ar
              ? "رفع المرفقات غير متاح حاليًا لهذا الحساب."
              : "Attachment upload is not currently available to this account.",
          );
        if (files.some((file) => !file.size || file.size > 25 * 1024 * 1024))
          throw new Error(
            ar
              ? "اختر ملفات غير فارغة لا يتجاوز حجم كل منها 25 ميجابايت."
              : "Choose non-empty files no larger than 25 MB each.",
          );
      }}
      body={async (v) => {
        if (
          !String(v.text || "").trim() &&
          !files.length &&
          !result?.attachmentIds?.length
        )
          throw new ToastOnlyError(resultContentMessage(ar));
        if (files.length && (!mayAttach || !applicationWritable("attachments")))
          throw new Error(
            ar
              ? "رفع المرفقات غير متاح حاليًا لهذا الحساب."
              : "Attachment upload is not currently available to this account.",
          );
        const attachmentIds = await stageResultFiles(
          patientId,
          files,
          stagedFiles.current,
        );
        return {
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
          attachmentIds,
        };
      }}
    >
      <Field
        name="name"
        label={ar ? "اسم الفحص" : "Test Name"}
        dir="auto"
        required
      />
      <Field
        name="category"
        label={ar ? "الفئة" : "Category"}
        required
        options={investigationCategories(
          catalog.data?.value,
          result?.category,
        ).map((value) => ({
          value,
          label: investigationCategoryLabel(value, ar),
        }))}
      />
      <Field
        name="testDate"
        label={ar ? "تاريخ الفحص" : "Test Date"}
        type="date"
      />
      <Field
        name="source"
        label={ar ? "مصدر النتيجة" : "Result Source"}
        dir="auto"
      />
      <Field name="provider" label={ar ? "جهة الفحص" : "Provider"} dir="auto" />
      <Field
        name="text"
        label={ar ? "النتيجة" : "Result"}
        type="textarea"
        dir="auto"
      />
      {result && (
        <Field
          name="reason"
          label={ar ? "سبب التصحيح" : "Correction Reason"}
          dir="auto"
        />
      )}
      {mayAttach && (
        <div className="external-result-attachment wide">
          <label className="field">
            <span>
              <Upload size={17} aria-hidden="true" />{" "}
              {ar ? "مرفقات" : "Attachments"}
            </span>
            <input
              type="file"
              multiple
              accept="application/pdf,image/jpeg,image/png,image/webp"
              disabled={!applicationWritable("attachments")}
              onChange={(event) => {
                const selected = Array.from(event.currentTarget.files || []);
                event.currentTarget.setCustomValidity(
                  selected.some(
                    (file) => !file.size || file.size > 25 * 1024 * 1024,
                  )
                    ? ar
                      ? "اختر ملفات غير فارغة لا يتجاوز حجم كل منها 25 ميجابايت."
                      : "Choose non-empty files no larger than 25 MB each."
                    : "",
                );
                setFiles(selected);
              }}
            />
          </label>
          <small>
            {ar
              ? "ملفات PDF أو صور، بحد أقصى 25 ميجابايت لكل ملف. يمكنك اختيار أكثر من مرفق."
              : "PDF files or images, up to 25 MB each. You can select multiple attachments."}
          </small>
        </div>
      )}
    </PreparationForm>
  );
}
export function ExternalResultCard({
  id,
  guardian = false,
  compact = false,
  clinical = false,
  readOnly = false,
  recordId,
}: {
  id: string;
  guardian?: boolean;
  compact?: boolean;
  clinical?: boolean;
  readOnly?: boolean;
  recordId?: string;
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
  const mayCorrect =
    !readOnly &&
    !guardian &&
    can("results.capture") &&
    x?.status !== "superseded";
  const correctionRecovery =
    !!receptionDrafts.current["external:" + id]?.versions[
      "reviewRequired:result.correct"
    ];
  const uploadRecovery =
    !!receptionDrafts.current["external-upload:" + id]?.versions[
      "reviewRequired:external.upload"
    ];
  const strip = compact || clinical;
  const value = parse(x?.result);
  const resultText =
    typeof value?.text === "string"
      ? value.text
      : value && Object.keys(value).length
        ? JSON.stringify(value, null, 2)
        : "";
  if (strip)
    return (
      <State resource={r}>
        {x && (
          <ExternalResultDetailsCard
            result={x}
            guardian={guardian}
            readOnly={readOnly}
            recordId={recordId}
            clinical={clinical}
            defaultOpen={!readOnly && (correctionRecovery || uploadRecovery)}
            onSaved={() => r.reload()}
          />
        )}
      </State>
    );
  return (
    <State resource={r}>
      {x && (
        <ResultHistoryCard
          title={
            <>
              <span className="external-result-title-label">
                {ar ? "الفحص:" : "Test:"}
              </span>{" "}
              {x.name}
            </>
          }
          compact={false}
          external
          status={resultStatusLabel(x.status, ar)}
          meta={[x.testDate, x.source, x.provider].filter(Boolean).join(" · ")}
        >
          <p>
            {ar ? "هوية المصدر الأصلية" : "Original Source Identity"}:{" "}
            {receptionPatientReference(x)} {x.sourceId && " · " + x.sourceId}
          </p>
          {!!resultText.trim() && (
            <pre className="preserve-lines">{resultText}</pre>
          )}
          {x.attachmentIds.length > 0 && (
            <p>
              {ar
                ? "المستند المرفوع هو تقرير النتيجة"
                : "The uploaded document is the result report"}
            </p>
          )}
          {(x.attachmentIds.length > 0 || mayCorrect) && (
            <div className="form-actions">
              {x.attachmentIds.map((file) => (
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
                    : "View / Download Original Document"}{" "}
                  · {file}
                </button>
              ))}
              {mayCorrect && (
                <button
                  aria-expanded={correct || correctionRecovery}
                  onClick={() => setCorrect((v) => !v)}
                >
                  {ar ? "تصحيح النتيجة" : "Correct External Result"}
                </button>
              )}
            </div>
          )}
          {!readOnly &&
            (correct || correctionRecovery) &&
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
          {!readOnly &&
            !guardian &&
            can("attachments.upload") &&
            (can("results.capture") || can("results.create")) &&
            (x.status === "captured" || uploadRecovery) && (
              <ResultUpload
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
export function ExternalResultDetailsCard({
  result,
  guardian = false,
  readOnly = false,
  recordId,
  clinical = false,
  defaultOpen = false,
  onSaved,
}: {
  result: ExternalResult;
  guardian?: boolean;
  readOnly?: boolean;
  recordId?: string;
  clinical?: boolean;
  defaultOpen?: boolean;
  onSaved: () => void;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const [editActionsTarget, setEditActionsTarget] =
    useState<HTMLDivElement | null>(null);
  return (
    <ResultHistoryCard
      title={
        <>
          <span className="external-result-title-label">
            {ar ? "الفحص:" : "Test:"}
          </span>{" "}
          {result.name}
        </>
      }
      compact
      clinical={clinical}
      external
      visitSymbol={ar ? "<" : ">"}
      status={
        !readOnly && result.status === "superseded"
          ? resultStatusLabel(result.status, ar)
          : undefined
      }
      defaultOpen={defaultOpen}
      headingActions={
        !readOnly && (
          <div
            className="external-result-heading-actions"
            ref={setEditActionsTarget}
          />
        )
      }
      meta={
        <span className="external-result-summary">
          <span>
            {ar ? "الفئة: " : "Category: "}
            <bdi dir="auto">
              {investigationCategoryLabel(result.category, ar)}
            </bdi>
          </span>
          <span>
            {ar ? "تاريخ الفحص: " : "Test Date: "}
            <bdi dir="ltr">
              {result.testDate ? fileDate(result.testDate, lang) : "—"}
            </bdi>
          </span>
          <span>
            {ar ? "جهة الفحص: " : "Provider: "}
            <bdi dir="auto">{result.provider || "—"}</bdi>
          </span>
          <span>
            {ar ? "مصدر النتيجة: " : "Result Source: "}
            <bdi dir="auto">{result.source || "—"}</bdi>
          </span>
        </span>
      }
    >
      <ClinicalExternalResult
        key={result.id}
        result={result}
        guardian={guardian}
        readOnly={readOnly}
        recordId={recordId}
        editActionsTarget={editActionsTarget}
        onSaved={onSaved}
      />
    </ResultHistoryCard>
  );
}

export function ResultUpload({
  patientId,
  externalResultId,
  testOrderId,
  visitId,
  onSaved,
  compact = false,
  initialFile,
  saveLabel,
  onCancel,
}: {
  patientId: string;
  externalResultId?: string;
  testOrderId?: string;
  visitId?: string;
  onSaved: () => void;
  compact?: boolean;
  initialFile?: File;
  saveLabel?: string;
  onCancel?: () => void;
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
    [selectedFileName, setSelectedFileName] = useState(initialFile?.name || ""),
    [error, setError, reportError, inlineError] = useOperationFeedback(),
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
      if (owns()) reportError(e);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  const autoStarted = useRef(false);
  const writableUpload =
    applicationWritable("results") && applicationWritable("attachments");
  useEffect(() => {
    if (!initialFile || autoStarted.current || !writableUpload || !owns())
      return;
    autoStarted.current = true;
    void submit(initialFile);
  }, [initialFile, writableUpload, actor?.id, receptionAccessPending]);
  const uploadButton = (
    <ActionButton
      busy={busy}
      action="upload"
      primary
      disabled={
        busy ||
        !!unresolved ||
        receptionAccessPending ||
        !applicationWritable("results") ||
        !applicationWritable("attachments")
      }
      type="submit"
    >
      {saveLabel || (ar ? "رفع المستند" : "Upload Result Document")}
    </ActionButton>
  );
  if (
    !actor ||
    receptionAccessPending ||
    !receptionCommandPermissions(actor)[stage]
  )
    return onCancel ? (
      <ActionButton action="cancel" type="button" onClick={onCancel}>
        {ar ? "إلغاء" : "Cancel"}
      </ActionButton>
    ) : null;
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
                  (externalResultId
                    ? !f.testOrderId && result.attachmentIds.includes(f.id)
                    : f.testOrderId === testOrderId),
              );
              return { id: file.id, result, file };
            },
            onAdopt: () => onSaved(),
          }}
        />
        {onCancel && (
          <ActionButton action="cancel" type="button" onClick={onCancel}>
            {ar ? "إلغاء" : "Cancel"}
          </ActionButton>
        )}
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
          void submit(file || initialFile, reason);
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
                <span>
                  {ar ? "اختيار ملف" : "Choose File"}
                  <RequiredMark required={!initialFile} />
                </span>
                <input
                  name="file"
                  type="file"
                  required={!initialFile}
                  aria-label={ar ? "ملف النتيجة" : "Result Document"}
                  onChange={(event) =>
                    setSelectedFileName(
                      event.currentTarget.files?.[0]?.name ||
                        initialFile?.name ||
                        "",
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
              label={ar ? "ملف النتيجة" : "Result Document"}
              required={!initialFile}
            />
          )}
          {testOrderId &&
            (compact ? (
              <details className="result-upload-reason">
                <summary>
                  {ar
                    ? "إضافة سبب لتصحيح المستند"
                    : "Add a Document Correction Reason"}
                </summary>
                <Field
                  name="reason"
                  label={
                    ar
                      ? "سبب إضافة أو تصحيح المستند"
                      : "Additional/Revised Document Reason"
                  }
                />
              </details>
            ) : (
              <Field
                name="reason"
                label={
                  ar
                    ? "سبب إضافة أو تصحيح المستند"
                    : "Additional/Revised Document Reason"
                }
              />
            ))}
          {onCancel ? (
            <div className="form-actions result-upload-actions">
              {uploadButton}
              <ActionButton action="cancel" type="button" onClick={onCancel}>
                {ar ? "إلغاء" : "Cancel"}
              </ActionButton>
            </div>
          ) : (
            uploadButton
          )}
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
          {ar ? "إعادة رفع نفس المستند" : "Retry Same Upload"}
        </button>
      )}
      {inlineError && <p role="alert">{inlineError}</p>}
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
