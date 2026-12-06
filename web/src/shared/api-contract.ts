/** JSON values at new API boundaries; legacy Row callers can migrate by domain. */
export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type ApiErrorBody = {
  code: string;
  message: string;
  requestId?: string;
  details?: Record<string, unknown>;
};
export type ApiEnvelope<T> =
  { data: T; error?: never } | { error: ApiErrorBody; data?: never };
export type CommandOutcome = "not_sent" | "rejected" | "uncertain";

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** An absent data member is a broken contract, including on HTTP 200. */
export function parseApiEnvelope(value: unknown): ApiEnvelope<unknown> | null {
  if (!record(value)) return null;
  if (Object.hasOwn(value, "error")) {
    if (Object.hasOwn(value, "data") || !record(value.error)) return null;
    const error = value.error;
    if (
      typeof error.code !== "string" ||
      !error.code ||
      typeof error.message !== "string"
    )
      return null;
    if (error.requestId !== undefined && typeof error.requestId !== "string")
      return null;
    if (error.details !== undefined && !record(error.details)) return null;
    return { error: error as ApiErrorBody };
  }
  return Object.hasOwn(value, "data") ? { data: value.data } : null;
}

/** Domain contracts supply a runtime decoder rather than trusting a type cast. */
export interface ApiCommandContract<Request, Result> {
  path: string;
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  encode: (request: Request) => JsonValue;
  decode: (data: unknown) => Result;
}
