import { withDataLoading } from "./data-loading";
export type Row = Record<string, any>;
export type Actor = {
  id: string;
  name: string;
  portal: "staff" | "guardian";
  permissions: string[];
  applicationLevels?: Record<string, number>;
  applicationScopes?: Record<string, Record<string, number>>;
  applicationScopesConfigured?: boolean;
  applicationBaseLevels?: Record<string, number>;
  workspaceRole?: "doctor" | "assistant" | "admin";
  roleNameAr?: string;
  roleNameEn?: string;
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
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public requestId?: string,
    public httpStatus?: number,
    public details?: Row,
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
  },
): Promise<T> {
  const scopeHeaders = applicationScopeHeaders(
    path,
    requestOptions?.applicationScope,
  );
  const load = async () => {
    if (!navigator.onLine)
      throw new ApiError(
        "disconnected",
        language === "ar"
          ? "الخادم غير متصل. لا يمكن حفظ التغييرات."
          : "Disconnected. Changes cannot be saved.",
      );
    const mutation = method !== "GET";
    let response: Response;
    try {
      response = await fetch("/api/v1" + path, {
        method,
        signal: requestOptions?.signal,
        credentials: "include",
        cache: "no-store",
        headers: {
          "Accept-Language": language,
          ...scopeHeaders,
          ...(body instanceof FormData
            ? {}
            : { "Content-Type": "application/json" }),
          ...(mutation
            ? { "X-CSRF-Token": csrf, "Idempotency-Key": crypto.randomUUID() }
            : {}),
          ...extraHeaders,
        },
        body:
          body === undefined
            ? undefined
            : body instanceof FormData
              ? body
              : JSON.stringify(body),
      });
      window.dispatchEvent(
        new CustomEvent("praxisrx-connection", { detail: true }),
      );
    } catch (error) {
      if (
        requestOptions?.signal?.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      )
        throw error;
      window.dispatchEvent(
        new CustomEvent("praxisrx-connection", { detail: false }),
      );
      throw new ApiError(
        "disconnected",
        language === "ar"
          ? mutation
            ? "انقطع الاتصال ولم يمكن تأكيد نتيجة الطلب. راجع السجل بعد عودة الاتصال قبل إعادة المحاولة. الحفظ معطل الآن."
            : "تعذر الوصول إلى خادم العيادة. الحفظ معطل حتى عودة الاتصال."
          : mutation
            ? "Connection lost; the request outcome could not be confirmed. Check the current record after reconnecting before retrying. Saving is disabled now."
            : "Cannot reach the clinic server. Saving is disabled until reconnected.",
      );
    }
    observeResponse?.(response);
    const result = await response.json().catch(() => ({
      error: { code: "invalid_response", message: `HTTP ${response.status}` },
    }));
    if (!response.ok || result.error) {
      if (result.error?.code === "guardian_portal_disabled")
        window.dispatchEvent(
          new CustomEvent("praxisrx-guardian-portal-disabled"),
        );
      if (result.error?.code === "application_closed")
        window.dispatchEvent(new CustomEvent("praxisrx-application-closed"));
      if (result.error?.code === "data_closed")
        window.dispatchEvent(new CustomEvent("praxisrx-data-closed"));
      if (result.error?.code === "policy_acknowledgement_required")
        window.dispatchEvent(new CustomEvent("praxisrx-policies-required"));
      if (result.error?.code === "unauthorized")
        window.dispatchEvent(
          new CustomEvent("praxisrx-unauthorized", {
            detail: { portal: path.split("/")[1] },
          }),
        );
      throw new ApiError(
        result.error?.code || "request_failed",
        result.error?.message || "Request failed",
        result.error?.requestId,
        response.status,
        result.error?.details,
      );
    }
    return result.data;
  };
  return requestOptions?.background ? load() : withDataLoading(load);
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
export async function preview(path: string, body: unknown) {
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
      if (error?.code === "application_closed")
        window.dispatchEvent(new CustomEvent("praxisrx-application-closed"));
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
    return URL.createObjectURL(await response.blob());
  });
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
