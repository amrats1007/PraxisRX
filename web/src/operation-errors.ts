const announced = new WeakSet<object>();

export const operationErrorMessage = (failure: unknown) =>
  failure instanceof Error ? failure.message : String(failure);

/** A failure can pass through an upload, a form and its caller; announce it once. */
export function notifyOperationError(
  notify: (message: string, error?: boolean) => void,
  failure: unknown,
) {
  if (failure && typeof failure === "object") {
    if (announced.has(failure)) return;
    announced.add(failure);
  }
  notify(operationErrorMessage(failure), true);
}
