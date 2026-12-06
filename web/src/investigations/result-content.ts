import {
  api,
  parse,
  apiSessionIdentity,
  apiApplicationScope,
  apiLanguage,
} from "../shared/api";

export type StagedResultFile = {
  patientId: string;
  session: string;
  scope: string | null;
  path: string;
  key: string;
  uploaded?: { id: string };
};

export function resultText(raw: unknown): string {
  const value = parse(raw);
  if (typeof value?.text === "string") return value.text;
  return value && Object.keys(value).length
    ? JSON.stringify(value, null, 2)
    : "";
}
export const resultContentMessage = (ar: boolean) =>
  ar
    ? "أدخل نتيجة الفحص أو ارفع مرفقًا واحدًا على الأقل."
    : "Enter the test result or upload at least one attachment.";

// Upload an unlinked report first. Capture links it transactionally only after
// the server has received the file. A user-submitted retry reuses the exact
// immutable File, patient, session, application scope and upload receipt key.
// This is deliberately separate from automatic JSON command recovery.
export async function stageResultFiles(
  patientId: string,
  files: File[],
  attempts: Map<File, StagedResultFile>,
  path = "/staff/attachments",
) {
  const ids: string[] = [];
  for (const file of files) {
    if (!file.size || file.size > 25 * 1024 * 1024)
      throw new Error(
        apiLanguage() === "ar"
          ? "اختر ملفات غير فارغة لا يتجاوز حجم كل منها 25 ميجابايت."
          : "Choose non-empty files no larger than 25 MB each.",
      );
    let attempt = attempts.get(file);
    if (!attempt) {
      attempt = {
        patientId,
        session: apiSessionIdentity(),
        scope: apiApplicationScope(),
        path,
        key: crypto.randomUUID(),
      };
      attempts.set(file, attempt);
    }
    if (
      attempt.patientId !== patientId ||
      attempt.path !== path ||
      attempt.session !== apiSessionIdentity()
    )
      throw new Error(
        apiLanguage() === "ar"
          ? "تغيرت جلسة المستخدم أو المريض. أعد فتح الفحص."
          : "The session or patient changed. Reopen the test.",
      );
    if (!attempt.uploaded) {
      const body = new FormData();
      body.append("patientId", patientId);
      body.append("file", file);
      attempt.uploaded = await api<{ id: string }>(
        path,
        "POST",
        body,
        { "Idempotency-Key": attempt.key },
        undefined,
        { applicationScope: attempt.scope },
      );
    }
    ids.push(attempt.uploaded.id);
  }
  return ids;
}
