import { withDataLoading } from "./data-loading";
import {
  parseApiEnvelope,
  type ApiCommandContract,
  type CommandOutcome,
} from "./api-contract";
export type Row = Record<string, any>;
export type Actor = {
  id: string;
  name: string;
  nameEn?: string;
  portal: "staff" | "guardian";
  permissions: string[];
  applicationLevels?: Record<string, number>;
  applicationScopes?: Record<string, Record<string, number>>;
  applicationScopesConfigured?: boolean;
  applicationBaseLevels?: Record<string, number>;
  workspaceRole?: "doctor" | "assistant" | "admin";
  workflowMode?: "separate" | "combined";
  roleNameAr?: string;
  roleNameEn?: string;
  language?: "ar" | "en";
  theme?: "light" | "dark";
  mustChangePassword: boolean;
};
let csrf = "";
let language = "ar";
let applicationScope: string | null = null;
export function setApplicationScope(value: string | null) {
  applicationScope = value;
}
export function applicationScopeHeaders(
  path = "",
  overrideScope?: string | null,
): Record<string, string> {
  const scope = overrideScope === undefined ? applicationScope : overrideScope;
  return scope ? { "X-PraxisRX-Application": scope } : {};
}
let sessionRotation: Promise<void> = Promise.resolve();
// A password command revokes the old cookie before its replacement response
// arrives. Socket recovery must wait until that command has settled.
export async function withSessionRotation<T>(command: () => Promise<T>) {
  const result = command();
  sessionRotation = result.then(
    () => {},
    () => {},
  );
  return result;
}
export function waitForSessionRotation() {
  return sessionRotation;
}
export function setLanguage(value: string) {
  language = value;
}
export function setCSRF(value: string) {
  csrf = value;
}
/** Attempts belong to this authenticated session, never a replacement account. */
export function apiSessionIdentity() {
  return csrf;
}
export function apiApplicationScope() {
  return applicationScope;
}
export function apiLanguage() {
  return language;
}
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public requestId?: string,
    public httpStatus?: number,
    public details?: Row,
    public outcome?: CommandOutcome,
  ) {
    // Keep diagnostics structured; user-facing messages contain only their text.
    super(message);
  }
}
export async function api<T = any>(
  path: string,
  method = "GET",
  body?: unknown,
  extraHeaders?: Record<string, string>,
  observeResponse?: (response: Response) => void,
  requestOptions?: {
    signal?: AbortSignal;
    background?: boolean;
    applicationScope?: string | null;
    /** Internal immutable command snapshot; never stringify a retry again. */
    serializedBody?: string;
  },
): Promise<T> {
  const scopeHeaders = applicationScopeHeaders(
    path,
    requestOptions?.applicationScope,
  );
  const mutation = method !== "GET" && method !== "HEAD";
  const domainMutation =
    mutation && !/^\/(?:staff|guardian)\/auth(?:\/|$)/.test(path);
  const serializedBody =
    requestOptions?.serializedBody ??
    (body === undefined
      ? undefined
      : body instanceof FormData
        ? body
        : JSON.stringify(body));
  const headers = new Headers({
    "Accept-Language": language,
    ...scopeHeaders,
    ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }),
    ...(mutation ? { "X-CSRF-Token": csrf } : {}),
    ...extraHeaders,
  });
  if (mutation && !headers.has("Idempotency-Key"))
    headers.set("Idempotency-Key", crypto.randomUUID());
  const unreachableMessage = () =>
    language === "ar"
      ? mutation
        ? "انقطع الاتصال ولم يمكن تأكيد نتيجة الطلب. راجع السجل بعد عودة الاتصال قبل إعادة المحاولة. الحفظ معطل الآن."
        : "تعذر الوصول إلى خادم العيادة. الحفظ معطل حتى عودة الاتصال."
      : mutation
        ? "Connection lost; the request outcome could not be confirmed. Check the current record after reconnecting before retrying. Saving is disabled now."
        : "Cannot reach the clinic server. Saving is disabled until reconnected.";
  const load = async () => {
    // Browser link hints do not establish reachability of a local clinic.
    let response: Response;
    try {
      response = await fetch("/api/v1" + path, {
        method,
        signal: requestOptions?.signal,
        credentials: "include",
        cache: "no-store",
        headers,
        body: serializedBody,
      });
    } catch (error) {
      const interrupted =
        requestOptions?.signal?.aborted ||
        (error instanceof DOMException && error.name === "AbortError");
      if (
        !mutation &&
        (requestOptions?.signal?.aborted ||
          (error instanceof DOMException && error.name === "AbortError"))
      )
        throw error;
      if (
        !requestOptions?.signal?.aborted &&
        !(error instanceof DOMException && error.name === "AbortError")
      )
        window.dispatchEvent(
          new CustomEvent("praxisrx-connection", { detail: false }),
        );
      throw new ApiError(
        interrupted ? "request_unconfirmed" : "disconnected",
        interrupted
          ? language === "ar"
            ? "توقف انتظار الرد؛ نتيجة الطلب غير مؤكدة. احتفظ بالمسودة وراجع السجل قبل إعادة المحاولة."
            : "Waiting for the reply was interrupted; the outcome is unconfirmed. Keep the draft and review the record before retrying."
          : unreachableMessage(),
        undefined,
        undefined,
        undefined,
        mutation ? "uncertain" : undefined,
      );
    }
    observeResponse?.(response);
    const result = parseApiEnvelope(await response.json().catch(() => null));
    // The clinic server wraps every reply, failures and recovered panics
    // included, in an envelope. A bare 5xx therefore comes from the proxy or
    // tunnel in front of it, which could not reach the clinic server.
    const serverUnreachable = !result && response.status >= 500;
    window.dispatchEvent(
      new CustomEvent("praxisrx-connection", { detail: !serverUnreachable }),
    );
    if (serverUnreachable)
      throw new ApiError(
        "disconnected",
        unreachableMessage(),
        response.headers.get("X-Request-ID") || undefined,
        response.status,
        undefined,
        mutation ? "uncertain" : undefined,
      );
    if (!result)
      throw new ApiError(
        "invalid_response",
        language === "ar"
          ? mutation
            ? "تعذر تأكيد نتيجة الطلب من رد الخادم. احتفظ بالمدخلات وراجع السجل قبل بدء طلب جديد."
            : "وصل من خادم العيادة رد غير متوقع، فلم تُعرض البيانات حتى لا تظهر ناقصة. أعد المحاولة، وإن تكرر ذلك فحدّث الصفحة."
          : mutation
            ? "The server reply could not confirm the outcome. Keep your inputs and review the record before starting a new command."
            : "The clinic server sent an unexpected reply, so nothing was shown rather than incomplete data. Try again; if it keeps happening, reload the page.",
        response.headers.get("X-Request-ID") || undefined,
        response.status,
        undefined,
        mutation
          ? response.status >= 400 && response.status < 500
            ? "rejected"
            : "uncertain"
          : undefined,
      );
    if (!response.ok || result.error) {
      if (result.error?.code === "guardian_portal_disabled")
        window.dispatchEvent(
          new CustomEvent("praxisrx-guardian-portal-disabled"),
        );
      if (result.error?.code === "policy_acknowledgement_required")
        window.dispatchEvent(new CustomEvent("praxisrx-policies-required"));
      // An account outside the clinic's workflow mode is signed out the same way.
      if (
        result.error?.code === "unauthorized" ||
        (result.error?.code === "workflow_role_disabled" &&
          response.status === 401)
      )
        window.dispatchEvent(
          new CustomEvent("praxisrx-unauthorized", {
            detail: { portal: path.split("/")[1] },
          }),
        );
      throw new ApiError(
        result.error?.code || "request_failed",
        (result.error?.message || "Request failed") +
          (response.status === 409 &&
          ![
            "patient_booking_pending",
            "patient_booking_same_day",
            "patient_booking_request_same_day",
            "registration_action_disabled",
            "booking_disabled",
            "direct_registration_disabled",
            "booking_date_policy",
            "patient_open_visit",
            "booking_request_open_visit",
            "booking_request_booking_disabled",
            "booking_request_date_policy",
            "patient_registered_same_day",
            "patient_already_arrived",
            // A closed day is a schedule rule, not a record version conflict.
            "clinic_closed",
            // Duplicate accounts are not record versions to compare.
            "username_unavailable",
            "guardian_account_exists",
            "guardian_identity_exists",
            "guardian_phone_exists",
          ].includes(result.error?.code || "")
            ? language === "ar"
              ? " احتفظ بمدخلاتك وقارن السجل الحالي ونسخته قبل حفظ قرارك من جديد."
              : " Keep your inputs and compare the current record and version before explicitly submitting your decision again."
            : domainMutation && response.status >= 500
              ? language === "ar"
                ? " نتيجة الطلب غير مؤكدة؛ احتفظ بالمدخلات وراجع السجل قبل بدء طلب جديد."
                : " The command outcome is unconfirmed; keep your inputs and review the record before starting a new command."
              : ""),
        result.error?.requestId,
        response.status,
        result.error?.details,
        mutation
          ? response.status >= 400 && response.status < 500
            ? "rejected"
            : "uncertain"
          : undefined,
      );
    }
    return result.data as T;
  };
  return requestOptions?.background ? load() : withDataLoading(load);
}
export async function contractCommand<Request, Result>(
  contract: ApiCommandContract<Request, Result>,
  request: NoInfer<Request>,
): Promise<Result> {
  const data = await api<unknown>(
    contract.path,
    contract.method,
    contract.encode(request),
  );
  try {
    return contract.decode(data);
  } catch {
    throw new ApiError(
      "invalid_response",
      language === "ar"
        ? "تعذر تأكيد عقد استجابة الطلب. احتفظ بالمدخلات وراجع السجل."
        : "The command response did not match its contract. Keep your inputs and review the record.",
      undefined,
      undefined,
      undefined,
      "uncertain",
    );
  }
}
// Background reads retain the same connection, authorization and error handling.
export function backgroundRead<T = any>(path: string): Promise<T> {
  return api<T>(path, "GET", undefined, undefined, undefined, {
    background: true,
  });
}
export async function fileBlob(
  path: string,
  signal?: AbortSignal,
  scope?: string | null,
) {
  const scopeHeaders = applicationScopeHeaders(path, scope);
  return withDataLoading(async () => {
    const res = await fetch("/api/v1" + path, {
      signal,
      credentials: "include",
      cache: "no-store",
      headers: { "Accept-Language": language, ...scopeHeaders },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({
        error: { code: "download_failed", message: `HTTP ${res.status}` },
      }));
      if (data.error?.code === "policy_acknowledgement_required")
        window.dispatchEvent(new CustomEvent("praxisrx-policies-required"));
      if (data.error?.code === "unauthorized")
        window.dispatchEvent(
          new CustomEvent("praxisrx-unauthorized", {
            detail: { portal: path.split("/")[1] },
          }),
        );
      throw new ApiError(
        data.error?.code,
        data.error?.message,
        data.error?.requestId,
      );
    }
    return res.blob();
  });
}
export async function download(
  path: string,
  filename: string,
  scope?: string | null,
) {
  const url = URL.createObjectURL(await fileBlob(path, undefined, scope));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function previewBlob(path: string, body: unknown) {
  const scopeHeaders = applicationScopeHeaders(path);
  return withDataLoading(async () => {
    const unavailable =
      language === "ar"
        ? "تعذر تجهيز معاينة الطباعة. تحقق من الاتصال ثم أعد المحاولة."
        : "Could not prepare the print preview. Check the connection and try again.";
    let response: Response;
    try {
      response = await fetch("/api/v1" + path, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "Accept-Language": language,
          ...scopeHeaders,
          "X-CSRF-Token": csrf,
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify(body),
      });
    } catch {
      window.dispatchEvent(
        new CustomEvent("praxisrx-connection", { detail: false }),
      );
      throw new ApiError("disconnected", unavailable);
    }
    window.dispatchEvent(
      new CustomEvent("praxisrx-connection", { detail: true }),
    );
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      const error = data?.error;
      if (error?.code === "policy_acknowledgement_required")
        window.dispatchEvent(new CustomEvent("praxisrx-policies-required"));
      if (error?.code === "unauthorized")
        window.dispatchEvent(
          new CustomEvent("praxisrx-unauthorized", {
            detail: { portal: path.split("/")[1] },
          }),
        );
      throw new ApiError(
        error?.code || "preview_failed",
        typeof error?.message === "string" && error.message.trim()
          ? error.message
          : unavailable,
        error?.requestId || response.headers.get("X-Request-ID") || undefined,
        response.status,
        error?.details,
      );
    }
    return response.blob();
  });
}
export async function preview(path: string, body: unknown) {
  return URL.createObjectURL(await previewBlob(path, body));
}
export async function downloadCommand(
  path: string,
  body: unknown,
  filename: string,
) {
  const url = await preview(path, body);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const field = (row: Row, key: string, fallback: any = "") =>
  row[key] ??
  row[key.replace(/[A-Z]/g, (m) => "_" + m.toLowerCase())] ??
  fallback;
export const list = (value: any): Row[] => (Array.isArray(value) ? value : []);
export const children = (value: any): Row[] =>
  Array.isArray(value) ? value : list(value?.patients);
export const parse = (value: any) => {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};
export function portalURL(clinic: Row, portal: "staff" | "guardian") {
  const current = window.location.origin;
  const remote = [clinic.staffOrigin, clinic.guardianOrigin]
    .filter(Boolean)
    .some((origin) => {
      try {
        return new URL(origin).origin === current;
      } catch {
        return false;
      }
    });
  const target = clinic[portal + "Origin"];
  if (remote && target) {
    try {
      return new URL("/" + portal, target).href;
    } catch {
      return "/" + portal;
    }
  }
  return "/" + portal;
}
