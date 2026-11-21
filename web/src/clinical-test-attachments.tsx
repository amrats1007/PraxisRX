import { useOperationFeedback } from "./operation-feedback";
import { stageResultFiles, type StagedResultFile } from "./result-content";
import { useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { type Row } from "./api";
import { ResultAttachment } from "./result-attachment";
import {
  useApplicationGate,
  useApplicationOperation,
} from "./application-access";
import { makeReceptionAttempt, runReceptionAttempt } from "./reception-command";
import type { CommandAttempt } from "./reception-state";
import { State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";

type PendingFile = { file: File; attempt?: CommandAttempt };
const acceptedTypes = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

export function useClinicalTestAttachments({
  patientId,
  testOrderId,
  resultVisitId,
  externalResultId,
  recordId,
  attachmentIds,
  enabled,
  guardian = false,
  readOnly = false,
  editing = false,
  canDelete = false,
}: {
  patientId: string;
  testOrderId?: string;
  resultVisitId?: string;
  externalResultId?: string;
  recordId?: string;
  attachmentIds?: string[];
  enabled: boolean;
  guardian?: boolean;
  readOnly?: boolean;
  editing?: boolean;
  canDelete?: boolean;
}) {
  const app = useApp(),
    { actor, lang, online } = app;
  const ar = lang === "ar";
  const writable = useApplicationGate();
  const deletionAllowed = useApplicationOperation(
    "attachments.delete",
    "attachments",
  );
  const prefix = guardian ? "/guardian" : "/staff";
  const files = useResource<Row[]>(
    enabled
      ? `${prefix}/attachments?patientId=${encodeURIComponent(patientId)}${testOrderId ? `&testOrderId=${encodeURIComponent(testOrderId)}` : ""}`
      : null,
  );
  const [queue, setQueue] = useState<PendingFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError, reportError, inlineError] = useOperationFeedback();
  const pending = useRef<PendingFile[]>([]);
  const stagedFiles = useRef(new Map<File, StagedResultFile>());
  const removals = useRef<{ id: string; attempt?: CommandAttempt }[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const running = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const owner = useRef(actor?.id).current;
  const live = useRef(app);
  live.current = app;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const mayUpload =
    enabled &&
    !readOnly &&
    !guardian &&
    hasPermission(actor, "attachments.upload");
  const allowed = () =>
    mounted.current &&
    mayUpload &&
    live.current.actor?.id === owner &&
    hasPermission(live.current.actor, "attachments.upload") &&
    live.current.online &&
    writable("attachments");
  const validation = (selected: File[]) => {
    if (selected.some((file) => !file.size || file.size > 25 * 1024 * 1024))
      return ar
        ? "اختر ملفات غير فارغة لا يتجاوز حجم كل منها 25 ميجابايت."
        : "Choose non-empty files no larger than 25 MB each.";
    if (
      selected.some(
        (file) =>
          !acceptedTypes.includes(file.type) &&
          (file.type || !/\.(pdf|jpe?g|png|webp)$/i.test(file.name)),
      )
    )
      return ar
        ? "اختر ملفات PDF أو صور JPEG أو PNG أو WebP."
        : "Choose PDF, JPEG, PNG or WebP files.";
    return "";
  };
  const validate = () => {
    const issue =
      validation(pending.current.map((item) => item.file)) ||
      (pending.current.length && !allowed()
        ? ar
          ? "رفع المرفقات غير متاح حاليًا."
          : "Attachment upload is not currently available."
        : "") ||
      (removals.current.some((item) => item.attempt?.status !== "confirmed") &&
      (!deletionAllowed || !canDelete || !online || !writable("attachments"))
        ? ar
          ? "حذف المرفقات غير متاح حاليًا."
          : "Attachment deletion is not currently available."
        : "");
    if (issue) {
      const failure = new Error(issue);
      reportError(failure);
      throw failure;
    }
    setError("");
  };
  const remove = async (onConfirmed: () => void) => {
    validate();
    const selected = removals.current.filter(
      (item) => item.attempt?.status !== "confirmed",
    );
    if (!selected.length) return;
    if (running.current)
      throw new Error(
        ar ? "جارٍ حفظ المرفقات." : "Attachments are being saved.",
      );
    running.current = true;
    setBusy(true);
    try {
      for (const item of selected) {
        if (
          !mounted.current ||
          live.current.actor?.id !== owner ||
          !live.current.online ||
          !deletionAllowed ||
          !writable("attachments")
        )
          throw new Error(
            ar
              ? "حذف المرفقات غير متاح حاليًا."
              : "Attachment deletion is not currently available.",
          );
        item.attempt ??= makeReceptionAttempt(
          `/staff/attachments/${encodeURIComponent(item.id)}/remove`,
          "POST",
          { patientId, testOrderId, externalResultId },
        );
        await runReceptionAttempt(item.attempt);
        onConfirmed();
        files.reload();
      }
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const upload = async (
    onConfirmed: () => void,
    uncertainOnly = false,
    targetExternalResultId = externalResultId,
  ) => {
    validate();
    const selected = pending.current.filter(
      (item) => !uncertainOnly || item.attempt?.status === "uncertain",
    );
    if (!selected.length) return;
    if (running.current)
      throw new Error(
        ar ? "جارٍ حفظ المرفقات." : "Attachments are being saved.",
      );
    running.current = true;
    setBusy(true);
    try {
      for (const item of selected) {
        if (!allowed())
          throw new Error(
            ar
              ? "رفع المرفقات غير متاح حاليًا."
              : "Attachment upload is not currently available.",
          );
        item.attempt ??= makeReceptionAttempt("/staff/attachments", "POST", {
          patientId,
          testOrderId,
          externalResultId: targetExternalResultId,
          ...(resultVisitId ? { resultVisitId } : {}),
          uploadFile: item.file,
          fileName: item.file.name,
          fileType: item.file.type,
        });
        await runReceptionAttempt(item.attempt);
        pending.current = pending.current.filter((value) => value !== item);
        onConfirmed();
        if (!mounted.current || live.current.actor?.id !== owner)
          throw new Error(
            ar ? "تغير سياق الفحص." : "The test context changed.",
          );
        setQueue([...pending.current]);
        files.reload();
      }
      if (!pending.current.length && input.current) input.current.value = "";
    } catch (failure) {
      if (mounted.current && live.current.actor?.id === owner)
        reportError(failure);
      throw failure;
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const clear = () => {
    if (
      running.current ||
      pending.current.some((item) => item.attempt?.status === "uncertain") ||
      removals.current.some((item) => item.attempt?.status === "uncertain")
    )
      return;
    pending.current = [];
    removals.current = removals.current.filter(
      (item) => item.attempt?.status === "confirmed",
    );
    setRemoved(removals.current.map((item) => item.id));
    setQueue([]);
    setError("");
    if (input.current) {
      input.current.value = "";
      input.current.setCustomValidity("");
    }
  };
  const uploadedFiles = externalResultId
    ? [
        ...(attachmentIds || []).map(
          (id, index) =>
            (files.data || []).find(
              (file) => file.id === id && file.patientId === patientId,
            ) || { id, name: (ar ? "مرفق " : "Attachment ") + (index + 1) },
        ),
        ...(recordId
          ? (files.data || []).filter(
              (file) =>
                file.patientId === patientId &&
                file.recordId === recordId &&
                !(attachmentIds || []).includes(file.id),
            )
          : []),
      ]
    : (files.data || []).filter(
        (file) =>
          file.patientId === patientId && file.testOrderId === testOrderId,
      );
  const uncertain = queue.some((item) => item.attempt?.status === "uncertain");
  const visibleFiles = uploadedFiles.filter(
    (file) => !removed.includes(file.id),
  );
  const list = enabled && (
    <State resource={files}>
      {visibleFiles.length ? (
        <ul className="clinical-test-attachment-list">
          {visibleFiles.map((file) => (
            <li key={file.id}>
              <ResultAttachment
                path={`${prefix}/attachments/${encodeURIComponent(file.id)}`}
                filename={file.name}
                label={file.name}
                previewLabel={ar ? "معاينة" : "Preview"}
                iconOnly
                onDelete={
                  editing && canDelete && deletionAllowed && !guardian
                    ? () => {
                        removals.current.push({ id: file.id });
                        setRemoved(removals.current.map((item) => item.id));
                      }
                    : undefined
                }
                deleteDisabled={busy || !online || !writable("attachments")}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p data-empty-value="true">—</p>
      )}
    </State>
  );
  const picker = mayUpload && (
    <section
      className="clinical-test-attachments wide"
      aria-label={ar ? "مرفقات الفحص" : "Test Attachments"}
    >
      <div className="external-result-attachment wide">
        <label className="field">
          <span>
            <Upload size={17} aria-hidden="true" />{" "}
            {ar ? "مرفقات" : "Attachments"}
          </span>
          <input
            ref={input}
            name="files"
            type="file"
            multiple
            accept={acceptedTypes.join(",")}
            aria-label={ar ? "مرفقات الفحص" : "Test Attachments"}
            disabled={busy || uncertain || !online || !writable("attachments")}
            onChange={(event) => {
              const selected = Array.from(event.currentTarget.files || []);
              const message = validation(selected);
              event.currentTarget.setCustomValidity(message);
              setError(message);
              pending.current = selected.map((file) => ({ file }));
              setQueue([...pending.current]);
            }}
          />
        </label>
        <small>
          {ar
            ? "ملفات PDF أو صور، بحد أقصى 25 ميجابايت لكل ملف. يمكنك اختيار أكثر من مرفق."
            : "PDF files or images, up to 25 MB each. You can select multiple attachments."}
        </small>
        {!!queue.length && (
          <ul className="clinical-test-attachment-queue">
            {queue.map((item, index) => (
              <li key={index}>
                <bdi dir="auto">{item.file.name}</bdi>
              </li>
            ))}
          </ul>
        )}
      </div>
      {inlineError && <p role="alert">{inlineError}</p>}
    </section>
  );
  return {
    stage: () =>
      stageResultFiles(
        patientId,
        pending.current.map((item) => item.file),
        stagedFiles.current,
      ),
    retainedFileCount: visibleFiles.length,
    hasPendingFiles: queue.length > 0,
    pendingFileCount: queue.length,
    hasPendingRemovals: removals.current.some(
      (item) => item.attempt?.status !== "confirmed",
    ),
    picker,
    list,
    validate,
    upload,
    remove,
    clear,
    reconcile: (onConfirmed: () => void) => upload(onConfirmed, true),
  };
}
