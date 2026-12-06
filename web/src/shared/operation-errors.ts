import { ApiError } from "./api";

const announced = new WeakSet<object>();

/** A validation failure that forms announce only as a toast, never inline. */
export class ToastOnlyError extends Error {}

export const operationErrorMessage = (failure: unknown) =>
  failure instanceof Error ? failure.message : String(failure);

/** A failure can pass through an upload, a form and its caller; announce it once. */
export function notifyOperationError(
  notify: (message: string, error?: boolean) => void,
  failure: unknown,
) {
  // Duplicate review is already shown inline by the patient registration form.
  if (failure instanceof ApiError && failure.code === "possible_duplicate")
    return;
  if (failure && typeof failure === "object") {
    if (announced.has(failure)) return;
    announced.add(failure);
  }
  notify(operationErrorMessage(failure), true);
}
