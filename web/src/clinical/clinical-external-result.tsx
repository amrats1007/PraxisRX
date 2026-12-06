import { useRef, useState } from "react";
import { ToastOnlyError } from "../shared/operation-errors";
import { resultContentMessage } from "../investigations/result-content";
import { emptyValueProps } from "../shared/empty-value";
import { ApiError, parse } from "../shared/api";
import { ApplicationScope } from "../access/application-access";
import { useClinicalTestAttachments } from "./clinical-test-attachments";
import type { ExternalResult } from "../investigations/external-result-form";
import { makeReceptionAttempt, runReceptionAttempt } from "../reception/reception-command";
import type { CommandAttempt } from "../reception/reception-state";
import { CommandForm, Field, useApp } from "../shared/ui";
import { hasPermission } from "../workspaces/workspace-model";

export function ClinicalExternalResult({
  result,
  guardian,
  readOnly = false,
  recordId,
  onSaved,
  editActionsTarget,
}: {
  result: ExternalResult;
  guardian: boolean;
  readOnly?: boolean;
  recordId?: string;
  onSaved: (saved: ExternalResult) => void;
  editActionsTarget?: HTMLDivElement | null;
}) {
  const { actor, lang, receptionAccessPending } = useApp();
  const ar = lang === "ar";
  const currentResult =
    !readOnly &&
    !guardian &&
    !receptionAccessPending &&
    result.status === "captured";
  const mayCorrect = currentResult && hasPermission(actor, "results.capture");
  const mayUpload =
    currentResult &&
    hasPermission(actor, "attachments.upload") &&
    (hasPermission(actor, "results.capture") ||
      hasPermission(actor, "results.create"));
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const [savePending, setSavePending] = useState(false);
  const [editing, setEditing] = useState(false);
  const progress = useRef<{
    text: string;
    version: number;
    initialVersion: number;
    attempt?: CommandAttempt;
    saved?: ExternalResult;
  } | null>(null);
  const liveActor = useRef(actor?.id);
  liveActor.current = actor?.id;
  const attachments = useClinicalTestAttachments({
    patientId: result.patientId,
    externalResultId: result.id,
    recordId,
    attachmentIds: result.attachmentIds,
    enabled: true,
    guardian,
    readOnly: readOnly || (!mayUpload && !progress.current),
    editing: editing && !savePending,
    canDelete: mayCorrect,
  });
  const value = parse(result.result);
  const text =
    typeof value?.text === "string"
      ? value.text
      : value && Object.keys(value).length
        ? JSON.stringify(value, null, 2)
        : "";
  return (
    <ApplicationScope id="results">
      <div className="clinical-ordered-test-result external-result-body">
        <div className="external-result-actions" ref={setActionsTarget} />
        <div className="clinical-saved-test-layout" data-saved-result="true">
          <div className="clinical-saved-test-value">
            {!!text.trim() && (
              <div className="clinical-ordered-test-preview">
                <strong>{ar ? "النتيجة" : "Result"}</strong>
                <p
                  className="preserve-lines clinical-result-text"
                  dir="auto"
                  {...emptyValueProps(text, lang)}
                >
                  {text}
                </p>
              </div>
            )}
            {!readOnly && (mayCorrect || mayUpload || progress.current) && (
              <CommandForm
                className="clinical-test-result-form"
                editFirst
                minimumLevel={mayCorrect ? 3 : 2}
                editKey={result.id + ":" + result.version}
                reset={false}
                actionsTarget={editActionsTarget ?? actionsTarget}
                editActionsTarget={editActionsTarget}
                cancelDisabled={savePending}
                onEditingChange={setEditing}
                onCancel={() => {
                  if (!progress.current?.attempt && !progress.current?.saved)
                    attachments.clear();
                }}
                onSubmit={async (values) => {
                  attachments.validate();
                  if (
                    !values.text?.trim() &&
                    !attachments.hasPendingFiles &&
                    !attachments.retainedFileCount
                  )
                    throw new ToastOnlyError(resultContentMessage(ar));
                  const owner = actor?.id;
                  const checkOwner = () => {
                    if (liveActor.current !== owner)
                      throw new Error(
                        ar
                          ? "تغيرت جلسة المستخدم. أعد فتح الفحص."
                          : "The user session changed. Reopen the test.",
                      );
                  };
                  checkOwner();
                  if (!mayCorrect && !progress.current) {
                    if (!attachments.hasPendingFiles)
                      throw new Error(
                        ar
                          ? "اختر مرفقًا لحفظه."
                          : "Choose an attachment to save.",
                      );
                    setSavePending(true);
                    try {
                      await attachments.upload(() => {});
                    } catch (failure) {
                      if (
                        failure instanceof ApiError &&
                        failure.httpStatus &&
                        failure.httpStatus >= 400 &&
                        failure.httpStatus < 500
                      )
                        setSavePending(false);
                      throw failure;
                    }
                    checkOwner();
                    setSavePending(false);
                    onSaved(result);
                    return;
                  }
                  if (
                    progress.current &&
                    progress.current.text !== values.text
                  ) {
                    if (
                      progress.current.saved ||
                      progress.current.attempt?.status === "uncertain"
                    )
                      throw new Error(
                        ar
                          ? "أكمل حفظ النتيجة والمرفقات السابقة قبل تغيير النص."
                          : "Finish saving the previous result and attachments before changing the text.",
                      );
                    progress.current.text = values.text || "";
                    progress.current.attempt = undefined;
                  }
                  const current = (progress.current ??= {
                    text: values.text || "",
                    version: result.version,
                    initialVersion: result.version,
                  });
                  setSavePending(true);
                  try {
                    await attachments.remove(() => {
                      current.version += 1;
                    });
                  } catch (failure) {
                    if (
                      failure instanceof ApiError &&
                      failure.httpStatus &&
                      failure.httpStatus >= 400 &&
                      failure.httpStatus < 500 &&
                      current.version === current.initialVersion
                    ) {
                      progress.current = null;
                      setSavePending(false);
                    }
                    throw failure;
                  }
                  let attachmentIds: string[] = [];
                  try {
                    if (!current.attempt)
                      attachmentIds = await attachments.stage();
                    checkOwner();
                  } catch (failure) {
                    setSavePending(false);
                    throw failure;
                  }
                  current.attempt ??= makeReceptionAttempt(
                    "/staff/external-results/" +
                      encodeURIComponent(result.id) +
                      "/correct",
                    "POST",
                    {
                      version: current.version,
                      result: { ...(value || {}), text: values.text || "" },
                      attachmentIds,
                    },
                  );
                  try {
                    current.saved ??= await runReceptionAttempt<ExternalResult>(
                      current.attempt,
                    );
                  } catch (failure) {
                    if (current.attempt.status === "pending") {
                      current.attempt = undefined;
                      if (current.version === current.initialVersion)
                        progress.current = null;
                      setSavePending(false);
                    }
                    throw failure;
                  }
                  checkOwner();
                  attachments.clear();
                  checkOwner();
                  progress.current = null;
                  setSavePending(false);
                  onSaved(current.saved);
                }}
              >
                <Field
                  name="text"
                  label={ar ? "النتيجة" : "Result"}
                  type="textarea"
                  rows={4}
                  defaultValue={value?.text || ""}
                  readOnly={savePending || !mayCorrect}
                />
                {attachments.picker}
              </CommandForm>
            )}
          </div>
          {(attachments.retainedFileCount > 0 || editing) && (
            <section
              className="clinical-saved-test-attachments external-result-attachments"
              aria-label={ar ? "المرفقات" : "Attachments"}
            >
              <strong>{ar ? "المرفقات" : "Attachments"}</strong>
              <div className="clinical-saved-test-attachment-content">
                {attachments.list}
              </div>
            </section>
          )}
        </div>
      </div>
    </ApplicationScope>
  );
}
