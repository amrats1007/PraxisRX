import { api, ApiError } from "./api";
import { commandAttempt, type CommandAttempt } from "./reception-state";
// Runtime promise coordination only; CommandAttempt remains the sole durable model.
const running = new WeakMap<CommandAttempt, Promise<unknown>>();
export function isReceptionAttemptRunning(attempt: CommandAttempt) {
  return running.has(attempt);
}
export function makeReceptionAttempt(
  path: string,
  method: string,
  body: unknown,
): CommandAttempt {
  return commandAttempt(
    undefined,
    path,
    method,
    body as CommandAttempt["body"],
  );
}
export function runReceptionAttempt<T>(attempt: CommandAttempt): Promise<T> {
  if (attempt.status === "confirmed")
    return Promise.resolve(attempt.result as T);
  const current = running.get(attempt);
  if (current) return current as Promise<T>;
  const request = (async () => {
    attempt.status = "pending";
    try {
      const result = await api<T>(attempt.path, attempt.method, attempt.body, {
        "Idempotency-Key": attempt.idempotencyKey,
      });
      attempt.status = "confirmed";
      attempt.result = result;
      return result;
    } catch (error) {
      attempt.status =
        error instanceof ApiError &&
        !!error.httpStatus &&
        error.httpStatus >= 400 &&
        error.httpStatus < 500
          ? "pending"
          : "uncertain";
      throw error;
    }
  })().finally(() => running.delete(attempt));
  running.set(attempt, request);
  return request;
}
