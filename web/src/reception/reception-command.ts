import { runRetainedCommand } from "../shared/command-attempt";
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
  const current = running.get(attempt);
  if (current) return current as Promise<T>;
  const request = (async () => {
    let body: FormData | undefined;
    if (
      attempt.path === "/staff/attachments" &&
      attempt.body.uploadFile instanceof File
    ) {
      const form = new FormData();
      form.append("file", attempt.body.uploadFile);
      for (const key of [
        "patientId",
        "externalResultId",
        "testOrderId",
        "resultVisitId",
        "reason",
      ])
        if (attempt.body[key]) form.append(key, attempt.body[key]);
      body = form;
    }
    return runRetainedCommand<T>(attempt, body);
  })().finally(() => running.delete(attempt));
  running.set(attempt, request);
  return request;
}
