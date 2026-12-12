import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { ActionButton } from "../shared/action-button";
import { api, apiSessionIdentity, type Row } from "../shared/api";
import { investigationCategoryLabel } from "./investigation-categories";
import { ResultAttachment } from "./result-attachment";
import {
  resultContentMessage,
  stageResultFiles,
  type StagedResultFile,
} from "./result-content";
import { ResultHistoryCard } from "./result-history-card";
import { Badge, CommandForm, Field, useApp } from "../shared/ui";

type SubmissionFile = { id: string; name: string };
type Submission = {
  revision: string;
  result: string;
  guardianResultAttachments: SubmissionFile[];
};

export function GuardianSubmissionAttachments({
  orderId,
  files,
  portal,
  onRemove,
}: {
  orderId: string;
  files: SubmissionFile[];
  portal: "staff" | "guardian";
  onRemove?: (id: string) => void;
}) {
  const { lang } = useApp();
  if (!files.length) return null;
  return (
    <section className="clinical-saved-test-attachments">
      <strong>{lang === "ar" ? "المرفقات" : "Attachments"}</strong>
      <div className="clinical-saved-test-attachment-content">
        <ul className="clinical-test-attachment-list">
          {files.map((file) => (
            <li key={file.id}>
              <ResultAttachment
                path={`/${portal}/test-orders/${encodeURIComponent(orderId)}/submission-files/${encodeURIComponent(file.id)}`}
                label={file.name}
                filename={file.name}
                iconOnly
                onDelete={onRemove && (() => onRemove(file.id))}
              />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function GuardianRequestedTest({
  order,
  onSubmitted,
}: {
  order: Row;
  onSubmitted: () => void;
}) {
  const { lang, online, t } = useApp();
  const ar = lang === "ar";
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const [editing, setEditing] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [saved, setSaved] = useState<
    (Submission & { previousRevision: string }) | null
  >(null);
  const fileAttempts = useRef(new Map<File, StagedResultFile>());
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const serverRevision = order.guardianResultRevision || "";
  const own = saved?.previousRevision === serverRevision ? saved : null;
  const revision = own?.revision || serverRevision;
  const result = own?.result ?? order.guardianReportedResult ?? "";
  const attachments: SubmissionFile[] =
    own?.guardianResultAttachments ?? order.guardianResultAttachments ?? [];
  const retained = attachments.filter((file) => !removed.includes(file.id));
  const submitted = !!revision || !!order.guardianResultSubmitted;
  const canWrite = !submitted || !!revision;
  const showForm = canWrite && (!submitted || editing);
  const path = "/guardian/test-orders/" + encodeURIComponent(order.id);
  const clearDraft = () => {
    setEditing(false);
    setFiles([]);
    setRemoved([]);
    fileAttempts.current.clear();
    attempt.current = null;
  };

  return (
    <ResultHistoryCard
      external
      visitSymbol={ar ? "<" : ">"}
      title={<bdi dir="auto">{order.name || "—"}</bdi>}
      meta={
        <span className="external-result-summary">
          <span className="external-result-category">
            {ar ? "الفئة: " : "Category: "}
            <bdi dir="auto">
              {investigationCategoryLabel(order.category || "other", ar)}
            </bdi>
          </span>
          <span>
            {ar ? "ملاحظات: " : "Notes: "}
            <bdi dir="auto">{order.instructions || "—"}</bdi>
          </span>
          <span>
            {ar ? "الحالة: " : "Status: "}
            <Badge status={submitted ? "completed" : "pending"}>
              {submitted
                ? ar
                  ? "أُرسلت النتيجة للعيادة"
                  : "Result Sent to the Clinic"
                : ar
                  ? "في انتظار النتيجة"
                  : "Awaiting Result"}
            </Badge>
          </span>
        </span>
      }
      headingActions={
        canWrite && (
          <div className="external-result-heading-actions" ref={setActions}>
            {submitted && !editing && (
              <div className="form-actions">
                <ActionButton
                  action="edit"
                  primary
                  type="button"
                  disabled={!online}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setEditing(true);
                  }}
                >
                  {t("edit")}
                </ActionButton>
              </div>
            )}
          </div>
        )
      }
    >
      {/* Same body as external result cards: labels above, two columns. */}
      <div className="clinical-ordered-test-result external-result-body">
        {showForm ? (
          <CommandForm
            key={revision}
            className="guardian-test-result-form"
            actionsTarget={actions}
            showCancel={submitted}
            onCancel={clearDraft}
            errorMode="inline"
            onSubmit={async ({ result: raw }) => {
              const text = raw.trim();
              if (!text && !files.length && !retained.length)
                throw new Error(resultContentMessage(ar));
              if (files.length + retained.length > 10)
                throw new Error(
                  ar
                    ? "يمكن إرفاق 10 ملفات بحد أقصى."
                    : "You can attach up to 10 files.",
                );
              const session = apiSessionIdentity();
              const uploaded = await stageResultFiles(
                order.patientId,
                files,
                fileAttempts.current,
                path + "/submission-files",
              );
              if (session !== apiSessionIdentity())
                throw new Error(
                  ar
                    ? "تغيرت جلسة المستخدم. أعد فتح الفحص."
                    : "The session changed. Reopen the test.",
                );
              const input = {
                result: text,
                revision,
                attachmentIds: [
                  ...retained.map((file) => file.id),
                  ...uploaded,
                ],
              };
              const payload = JSON.stringify(input);
              if (attempt.current?.payload !== payload)
                attempt.current = { payload, key: crypto.randomUUID() };
              const response = await api<Omit<Submission, "result">>(
                path + "/submit-result",
                "POST",
                input,
                { "Idempotency-Key": attempt.current.key },
              );
              if (session !== apiSessionIdentity()) return;
              setSaved({
                ...response,
                result: text,
                previousRevision: serverRevision,
              });
              clearDraft();
              onSubmitted();
            }}
          >
            <Field
              name="result"
              label={ar ? "النتيجة" : "Result"}
              type="textarea"
              dir="auto"
              rows={4}
              maxLength={4000}
              defaultValue={result}
            />
            <div className="clinical-test-attachments">
              <div className="external-result-attachment">
                <label className="field">
                  <span>
                    <Upload size={17} aria-hidden="true" />
                    {ar ? "المرفقات" : "Attachments"}
                  </span>
                  <input
                    type="file"
                    multiple
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    onChange={(event) => {
                      setFiles(Array.from(event.currentTarget.files || []));
                      fileAttempts.current.clear();
                    }}
                  />
                </label>
                <small>
                  {ar
                    ? "ملفات PDF أو صور، حتى 25 ميجابايت لكل ملف."
                    : "PDFs or images, up to 25 MB per file."}
                </small>
              </div>
            </div>
            <div className="wide">
              <GuardianSubmissionAttachments
                orderId={order.id}
                files={retained}
                portal="guardian"
                onRemove={(id) => setRemoved([...removed, id])}
              />
            </div>
          </CommandForm>
        ) : (
          <div className="clinical-saved-test-layout">
            <div className="clinical-saved-test-value">
              {!!result && (
                <div className="clinical-ordered-test-preview">
                  <strong>{ar ? "النتيجة" : "Result"}</strong>
                  <p className="preserve-lines clinical-result-text" dir="auto">
                    {result}
                  </p>
                </div>
              )}
            </div>
            <GuardianSubmissionAttachments
              orderId={order.id}
              files={attachments}
              portal="guardian"
            />
          </div>
        )}
      </div>
    </ResultHistoryCard>
  );
}
