import { useRef, useState } from "react";
import { ToastOnlyError } from "../shared/operation-errors";
import {
  resultText as savedResultText,
  resultContentMessage,
} from "../investigations/result-content";
import { emptyValueProps } from "../shared/empty-value";
import { ApiError, parse, type Row } from "../shared/api";
import { Attachments } from "../messages/communication";
import { hasPermission } from "../workspaces/workspace-model";
import { Badge, Card, CommandForm, Field, useApp } from "../shared/ui";
import { resultStatusLabel } from "../investigations/result-history-card";
import { investigationCategoryLabel } from "../investigations/investigation-categories";
import { fileDate } from "../patients/patient-file-date";
import { useClinicalTestAttachments } from "./clinical-test-attachments";
import {
  makeReceptionAttempt,
  runReceptionAttempt,
} from "../reception/reception-command";
import type { CommandAttempt } from "../reception/reception-state";
import { GuardianSubmissionAttachments } from "../investigations/guardian-requested-test";

type TestSaveProgress = {
  actorId?: string;
  version: number;
  initialVersion: number;
  resultAttempt?: CommandAttempt;
  signature?: string;
};

/** An order still awaiting the clinic's result that the guardian answered. */
export function hasGuardianReportedResult(order: Row) {
  return (
    order.status === "ordered" &&
    (!!String(order.guardianReportedResult || "").trim() ||
      (Array.isArray(order.guardianResultAttachments) &&
        order.guardianResultAttachments.length > 0))
  );
}

export function GuardianReportedTestResult({
  order,
  label,
}: {
  order: Row;
  /** Replaces the default heading where the guardian is already named. */
  label?: string;
}) {
  const { lang } = useApp();
  const result = order.guardianReportedResult;
  const files = order.guardianResultAttachments || [];
  if (!result && !files.length) return null;
  return (
    <div
      className="clinical-ordered-test-preview"
      data-guardian-reported-result="true"
    >
      <strong>
        {label ||
          (lang === "ar"
            ? "نتيجة أرسلها ولي الأمر"
            : "Result Reported by Guardian")}
      </strong>
      {result && (
        <p className="preserve-lines clinical-result-text" dir="auto">
          {result}
        </p>
      )}
      <GuardianSubmissionAttachments
        orderId={order.id}
        files={files}
        portal="staff"
      />
    </div>
  );
}

export function ClinicalTestOrder({
  test,
  patientId,
  resultVisitId,
  guardian = false,
  compact = false,
  visitDate = "",
  showVisitDate = true,
  onSaved,
  onSavePendingChange,
  stale = false,
}: {
  test: Row;
  patientId: string;
  resultVisitId?: string;
  guardian?: boolean;
  compact?: boolean;
  visitDate?: string;
  showVisitDate?: boolean;
  onSaved?: () => void;
  onSavePendingChange?: (pending: boolean) => void;
  stale?: boolean;
}) {
  const { actor, lang } = useApp(),
    ar = lang === "ar";
  const can = (permission: string) => hasPermission(actor, permission);
  const canCorrect = can("results.capture") || can("clinical.write");
  const [incompleteSave, setIncompleteSave] = useState(false);
  const [editing, setEditing] = useState(false);
  // Set once a save completes here, so a document-only result locks as saved.
  const [completedHere, setCompletedHere] = useState(false);
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const progress = useRef<TestSaveProgress | null>(null);
  const startedWithPendingResult = useRef(test.status === "ordered").current;
  const liveActor = useRef(actor?.id);
  liveActor.current = actor?.id;
  const canReadAttachments =
    guardian ||
    [
      "results.read",
      "results.create",
      "attachments.upload",
      "clinical.read",
      "results.capture",
    ].some(can);
  const result = test.status === "ordered" ? null : parse(test.result);
  const savedResult = test.status === "resulted";
  const text = savedResultText(result);
  // The guardian's result reads as the recorded result, without an editor.
  const guardianReported = !guardian && hasGuardianReportedResult(test);
  const guardianText = String(test.guardianReportedResult || "").trim();
  const capture =
    !guardian &&
    !guardianReported &&
    (test.status === "ordered"
      ? can("clinical.create") || can("results.create")
      : can("clinical.write") || can("results.capture") || incompleteSave) &&
    test.status !== "cancelled";
  const testAttachments = useClinicalTestAttachments({
    patientId: test.patientId || patientId,
    testOrderId: test.id,
    resultVisitId,
    enabled: (compact || savedResult) && canReadAttachments,
    guardian,
    readOnly: guardian || !can("attachments.upload") || !capture,
    editing: editing && !incompleteSave,
    canDelete: capture && canCorrect,
  });
  const resultForm = capture && (
    <CommandForm
      className="clinical-test-result-form"
      // A document-only save must not lock text already entered in this form
      // until the save has completed.
      editFirst={
        (!!result ||
          (savedResult && (!startedWithPendingResult || completedHere))) &&
        !incompleteSave
      }
      editKey={test.id + ":" + test.version}
      disabled={stale}
      reset={false}
      actionsTarget={compact ? actionsTarget : undefined}
      onCancel={testAttachments.clear}
      onEditingChange={setEditing}
      onSubmit={async (values) => {
        testAttachments.validate();
        if (
          !values.text?.trim() &&
          !testAttachments.hasPendingFiles &&
          !testAttachments.retainedFileCount
        )
          throw new ToastOnlyError(resultContentMessage(ar));
        const documentOnly =
          testAttachments.hasPendingFiles && !values.text?.trim();
        if (
          testAttachments.hasPendingFiles &&
          !canCorrect &&
          (!documentOnly || testAttachments.pendingFileCount !== 1)
        )
          throw new Error(
            ar
              ? "حفظ النص مع المرفقات أو أكثر من تقرير يتطلب صلاحية تعديل نتائج الفحوصات. يمكنك حفظ النص وحده أو تقرير واحد دون نص."
              : "Saving text with attachments or multiple reports requires permission to edit test results. You can save text alone or one report without text.",
          );
        const current: TestSaveProgress = (progress.current ??= {
          actorId: actor?.id,
          version: test.version,
          initialVersion: test.version,
        });
        const signature = JSON.stringify([values.text || ""]);
        setIncompleteSave(true);
        onSavePendingChange?.(true);
        try {
          const checkActor = () => {
            if (current.actorId !== liveActor.current)
              throw new Error(
                ar
                  ? "تغيرت جلسة المستخدم. أعد فتح الفحص."
                  : "The user session changed. Reopen the test.",
              );
          };
          checkActor();
          await testAttachments.remove(() => {
            current.version += 1;
          });
          if (documentOnly) {
            await testAttachments.upload(() => {
              current.version += 1;
            });
          } else {
            if (!values.text?.trim())
              await testAttachments.upload(() => {
                current.version += 1;
              });
            if (current.signature !== signature)
              await testAttachments.reconcile(() => {
                current.version += 1;
              });
            checkActor();
            if (
              current.resultAttempt?.status === "uncertain" &&
              current.signature !== signature
            ) {
              await runReceptionAttempt(current.resultAttempt);
              current.version += 1;
            }
            checkActor();
            if (!current.resultAttempt || current.signature !== signature) {
              current.resultAttempt = makeReceptionAttempt(
                "/staff/test-orders/" + encodeURIComponent(test.id) + "/result",
                "POST",
                {
                  version: current.version,
                  result: { text: values.text },
                  ...(resultVisitId ? { resultVisitId } : {}),
                },
              );
              current.signature = signature;
            }
            if (current.resultAttempt.status !== "confirmed") {
              await runReceptionAttempt(current.resultAttempt);
              current.version += 1;
            }
            await testAttachments.upload(() => {
              current.version += 1;
            });
          }
          progress.current = null;
          setIncompleteSave(false);
          setCompletedHere(true);
          onSavePendingChange?.(false);
          onSaved?.();
        } catch (failure) {
          if (
            failure instanceof ApiError &&
            failure.httpStatus &&
            failure.httpStatus >= 400 &&
            failure.httpStatus < 500 &&
            !current.resultAttempt &&
            current.version === current.initialVersion &&
            testAttachments.hasPendingRemovals
          ) {
            progress.current = null;
            setIncompleteSave(false);
            onSavePendingChange?.(false);
          }
          if (
            failure instanceof ApiError &&
            failure.httpStatus === 409 &&
            current.resultAttempt?.status === "pending"
          ) {
            progress.current = null;
            onSaved?.();
          } else if (current.version > current.initialVersion) onSaved?.();
          throw failure;
        }
      }}
    >
      <Field
        name="text"
        label={ar ? "النتيجة" : "Result"}
        type="textarea"
        rows={compact ? 4 : 3}
        defaultValue={result?.text || ""}
      />
      {compact && testAttachments.picker}
      {compact &&
        testAttachments.hasPendingFiles &&
        !can("results.capture") &&
        !can("clinical.write") && (
          <button
            data-action="delete"
            type="button"
            onClick={testAttachments.clear}
          >
            {ar ? "إزالة المرفقات المحددة" : "Remove Selected Attachments"}
          </button>
        )}
    </CommandForm>
  );
  const attachments = (
    <Attachments
      patientId={test.patientId || patientId}
      testOrderId={test.id}
      guardian={guardian}
      readOnly={guardian || !can("attachments.upload") || savedResult}
      hideWhenEmpty
    />
  );
  const resultText = (
    <p
      className="preserve-lines clinical-result-text"
      {...emptyValueProps(text, lang)}
    >
      {text || "—"}
    </p>
  );
  const preview =
    !!text.trim() &&
    (compact || savedResult ? (
      <div className="clinical-ordered-test-preview">
        <strong>{ar ? "النتيجة" : "Result"}</strong>
        {resultText}
      </div>
    ) : (
      resultText
    ));
  return (
    <Card
      className={
        compact || savedResult || guardianReported
          ? "clinical-ordered-test-result"
          : ""
      }
      title={compact ? undefined : test.name}
      aside={
        !compact && test.status !== "ordered" ? (
          <Badge>{resultStatusLabel(test.status, ar)}</Badge>
        ) : undefined
      }
    >
      {compact ? (
        <div className="clinical-ordered-test-heading">
          <dl className="clinical-ordered-test-meta">
            {showVisitDate && (
              <div>
                <dt>{ar ? "تاريخ الزيارة:" : "Visit Date:"}</dt>
                <dd>
                  <bdi dir="ltr">{fileDate(visitDate, lang)}</bdi>
                </dd>
              </div>
            )}
            <div className="clinical-ordered-test-name">
              <dd>
                <h4 dir="auto">{test.name}</h4>
              </dd>
            </div>
            <div>
              <dt>{ar ? "الفئة:" : "Category:"}</dt>
              <dd>
                <bdi dir="auto">
                  {investigationCategoryLabel(
                    test.category?.trim() || "other",
                    ar,
                  )}
                </bdi>
              </dd>
            </div>
            <div>
              <dt>{ar ? "ملاحظات:" : "Notes:"}</dt>
              <dd>
                <bdi dir="auto">{test.instructions || "—"}</bdi>
              </dd>
            </div>
            {guardianReported && (
              <div data-guardian-reported-status="true">
                <dt>{ar ? "الحالة:" : "Status:"}</dt>
                <dd>
                  <Badge status="completed">
                    {ar
                      ? "نتيجة أرسلها ولي الأمر"
                      : "Result Reported by Guardian"}
                  </Badge>
                </dd>
              </div>
            )}
          </dl>
          <div
            className="clinical-test-result-actions"
            ref={setActionsTarget}
          />
        </div>
      ) : test.instructions ? (
        <p>{test.instructions}</p>
      ) : null}
      <div
        className={
          compact || savedResult || guardianReported
            ? "clinical-ordered-test-body"
            : undefined
        }
      >
        {guardianReported ? (
          <div className="clinical-ordered-test-result-content">
            <div
              className="clinical-saved-test-layout"
              data-saved-result="true"
              data-guardian-reported-result="true"
            >
              <div className="clinical-saved-test-value">
                {!!guardianText && (
                  <div className="clinical-ordered-test-preview">
                    <strong>{ar ? "النتيجة" : "Result"}</strong>
                    <p
                      className="preserve-lines clinical-result-text"
                      dir="auto"
                    >
                      {guardianText}
                    </p>
                  </div>
                )}
              </div>
              {canReadAttachments && (
                <GuardianSubmissionAttachments
                  orderId={test.id}
                  files={test.guardianResultAttachments || []}
                  portal="staff"
                />
              )}
            </div>
          </div>
        ) : (
          <div className="clinical-ordered-test-result-content">
            <div
              className="clinical-saved-test-layout"
              data-saved-result={savedResult || undefined}
            >
              <div className="clinical-saved-test-value">
                {preview}
                {!savedResult && !compact && canReadAttachments && attachments}
                {resultForm}
              </div>
              {(savedResult || (compact && !capture)) &&
                canReadAttachments &&
                (testAttachments.retainedFileCount > 0 ||
                  editing ||
                  incompleteSave) && (
                  <section
                    className="clinical-saved-test-attachments"
                    aria-label={ar ? "مرفقات الفحص" : "Test Attachments"}
                  >
                    <strong>{ar ? "المرفقات" : "Attachments"}</strong>
                    <div className="clinical-saved-test-attachment-content">
                      {testAttachments.list}
                    </div>
                  </section>
                )}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
