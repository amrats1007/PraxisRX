import {
  api,
  ApiError,
  apiApplicationScope,
  apiSessionIdentity,
  apiLanguage,
} from "./api";

/** This model stays in memory with its owning editor; no clinical browser cache. */
export interface RetainedCommandAttempt {
  idempotencyKey: string;
  path: string;
  method: string;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
  status: "pending" | "uncertain" | "confirmed";
  result?: unknown;
}
type Snapshot = {
  path: string;
  method: string;
  key: string;
  serializedBody: string;
  headers: Record<string, string>;
  scope: string | null;
  session: string;
  sends: number;
  uncertain: boolean;
  blocked: boolean;
  rejection?: ApiError;
};
const snapshots = new WeakMap<RetainedCommandAttempt, Snapshot>();
const recovered = new WeakSet<RetainedCommandAttempt>();

/** A decrypted payload has no live original session/snapshot identity. Keep its
 * key and inputs for review, but never silently assign it to today's session. */
export function markRecoveredCommandAttempt(attempt: RetainedCommandAttempt) {
  recovered.add(attempt);
  // A pending snapshot may have been written immediately before the original
  // server commit. Recovery cannot prove that it was never sent.
  if (attempt.status !== "confirmed") attempt.status = "uncertain";
}
export function commandAttemptUnresolved(attempt: RetainedCommandAttempt) {
  const snapshot = snapshots.get(attempt);
  return (
    (recovered.has(attempt) && attempt.status !== "confirmed") ||
    attempt.status === "uncertain" ||
    (attempt.status === "pending" && !!snapshot?.sends && !snapshot.blocked)
  );
}

function snapshotFor(attempt: RetainedCommandAttempt) {
  let snapshot = snapshots.get(attempt);
  if (!snapshot) {
    snapshot = {
      path: attempt.path,
      method: attempt.method,
      key: attempt.idempotencyKey,
      serializedBody: JSON.stringify(attempt.body),
      headers: { ...attempt.headers },
      scope: apiApplicationScope(),
      session: apiSessionIdentity(),
      sends: 0,
      uncertain: attempt.status === "uncertain",
      blocked: false,
    };
    snapshots.set(attempt, snapshot);
  }
  return snapshot;
}
export function sealCommandAttempt(attempt: RetainedCommandAttempt): void {
  snapshotFor(attempt);
}

export function sameCommandAttempt(
  attempt: RetainedCommandAttempt,
  path: string,
  method: string,
  body: unknown,
  headers?: Record<string, string>,
) {
  const snapshot = snapshotFor(attempt);
  return (
    snapshot.path === path &&
    snapshot.method === method &&
    snapshot.serializedBody === JSON.stringify(body) &&
    JSON.stringify(snapshot.headers) === JSON.stringify(headers || {})
  );
}

/** Staff attachment uploads are receipt-backed: the server keys the command by
 * idempotency key and content hash, so resending the same in-memory File with
 * the same key returns the first attachment. A recovered attempt has no File
 * and is refused before this check. */
function uploadReplayEligible(path: string, method: string, upload?: FormData) {
  return (
    method === "POST" &&
    path === "/staff/attachments" &&
    upload?.get("file") instanceof File
  );
}

/** Only receipt-backed JSON routes audited in operations are eligible. Other
 * uploads, passwords, bindings and account/credential production require
 * manual review. */
function replayEligible(path: string, method: string) {
  if (method === "PUT")
    return /^\/staff\/(?:patients|appointments)\/[^/?]+$/.test(path);
  if (method !== "POST") return false;
  return (
    /^\/staff\/patients(?:\/[^/?]+\/merge)?$/.test(path) ||
    /^\/(?:staff|guardian)\/appointments$/.test(path) ||
    /^\/staff\/appointments\/[^/?]+\/(?:cancel|restore|swap|reorder|no-show)$/.test(
      path,
    ) ||
    /^\/guardian\/appointments\/[^/?]+\/cancel$/.test(path) ||
    /^\/staff\/visits(?:\/[^/?]+\/(?:registration|payment-choice|carry-forward|room-entry|room-exit|queue(?:\/reorder)?|cancel|restore|observations))?$/.test(
      path,
    ) ||
    // The server replays the stored refund receipt for the same idempotency key.
    /^\/staff\/reception\/(?:visits|appointments)\/[^/?]+\/refunds$/.test(
      path,
    ) ||
    /^\/guardian\/booking-requests$/.test(path) ||
    /^\/(?:staff|guardian)\/booking-requests\/[^/?]+\/(?:approve|reject|cancel)$/.test(
      path,
    )
  );
}
export function unresolvedCommandError() {
  return new ApiError(
    "command_unresolved",
    apiLanguage() === "ar"
      ? "نتيجة الطلب الأصلي غير مؤكدة. احتفظ بالمدخلات واحسم نفس المحاولة قبل تغييرها أو بدء طلب جديد."
      : "The original outcome is unresolved. Keep your inputs and resolve the same attempt before changing it or starting a new command.",
    undefined,
    undefined,
    undefined,
    "uncertain",
  );
}
function retryError(code: string, ar: string, en: string) {
  return new ApiError(
    code,
    apiLanguage() === "ar" ? ar : en,
    undefined,
    undefined,
    undefined,
    "uncertain",
  );
}

/** One explicit invocation sends at most once. Every replay re-enters the server's
 * current authority guards with the original bytes and command identity. */
export async function runRetainedCommand<T>(
  attempt: RetainedCommandAttempt,
  uploadBody?: FormData,
): Promise<T> {
  if (recovered.has(attempt))
    throw retryError(
      "command_recovered_review_required",
      "استُعيدت مدخلات الطلب وهويته من نسخة مشفرة. لا يمكن إسناده إلى الجلسة الحالية تلقائيًا؛ راجع النتيجة الأصلية مع المسؤول قبل إجراء جديد.",
      "The command inputs and identity were recovered from encrypted storage. They cannot be assigned to this session automatically; review the original outcome with an administrator before a new action.",
    );
  const snapshot = snapshotFor(attempt);
  if (snapshot.session !== apiSessionIdentity())
    throw retryError(
      "command_session_changed",
      "تغيّرت جلسة المستخدم. احتفظ بالمدخلات وراجع النتيجة من الحساب المخوّل؛ لا تعاد المحاولة عبر جلسة أخرى.",
      "The signed-in session changed. Keep your inputs and review the result using the authorized account; this attempt cannot cross sessions.",
    );
  if (attempt.status === "confirmed") return attempt.result as T;
  if (snapshot.blocked && !snapshot.uncertain && snapshot.rejection) {
    const error = snapshot.rejection;
    throw new ApiError(
      error.code,
      error.message,
      error.requestId,
      error.httpStatus,
      error.details,
      "rejected",
    );
  }
  if (snapshot.blocked)
    throw retryError(
      "command_retry_blocked",
      "توقفت إعادة الطلب بعد رفض الخادم. احتفظ بالمدخلات وراجع الصلاحية أو التعارض والنتيجة الأصلية قبل طلب جديد.",
      "Replay stopped after the server rejected it. Keep your inputs and review access, conflicts and the original outcome before a new command.",
    );
  if (
    snapshot.sends > 0 &&
    (uploadBody
      ? !uploadReplayEligible(snapshot.path, snapshot.method, uploadBody)
      : !replayEligible(snapshot.path, snapshot.method))
  )
    throw retryError(
      "command_retry_ineligible",
      "لا يمكن إعادة هذا الإجراء بأمان. قد يكون نُفّذ؛ احتفظ بالمدخلات وراجع السجل مع المسؤول قبل بدء إجراء جديد.",
      "This action cannot safely be replayed. It may have completed; keep your inputs and review the record with an administrator before a new action.",
    );
  if (snapshot.sends >= 3)
    throw retryError(
      "command_retry_exhausted",
      "بلغت المحاولة حد التحقق. النتيجة ما زالت غير مؤكدة؛ احتفظ بالمدخلات وراجع السجل مع المسؤول قبل طلب جديد.",
      "The verification limit was reached. The outcome remains unresolved; keep your inputs and review the record with an administrator before a new command.",
    );
  snapshot.sends++;
  attempt.status = "pending";
  try {
    const result = await api<T>(
      snapshot.path,
      snapshot.method,
      uploadBody,
      {
        ...snapshot.headers,
        "Idempotency-Key": snapshot.key,
      },
      undefined,
      {
        applicationScope: snapshot.scope,
        ...(uploadBody ? {} : { serializedBody: snapshot.serializedBody }),
      },
    );
    attempt.status = "confirmed";
    attempt.result = result;
    return result;
  } catch (failure) {
    if (failure instanceof ApiError && failure.outcome === "not_sent")
      snapshot.sends--;
    else if (failure instanceof ApiError && failure.outcome === "rejected") {
      snapshot.blocked = true;
      snapshot.rejection = failure;
    } else snapshot.uncertain = true;
    attempt.status = snapshot.uncertain ? "uncertain" : "pending";
    throw failure;
  }
}
