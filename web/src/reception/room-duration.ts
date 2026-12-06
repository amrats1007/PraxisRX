import type { Row } from "../shared/api";

// Saved exits are authoritative. Historical visits closed while in the room
// may lack an exit; display their valid closure boundary without rewriting data.
export function roomSessionExit(visit: Row, session: Row): string | null {
  if (session.exitedAt != null) return session.exitedAt;
  const entered = Date.parse(session.enteredAt);
  const closed = Date.parse(visit.closedAt);
  return visit.lifecycle === "closed" &&
    visit.status === "in_room" &&
    Number.isFinite(entered) &&
    Number.isFinite(closed) &&
    closed >= entered
    ? visit.closedAt
    : null;
}

// Each room session contributes only its own stay; time between sessions is
// excluded. Only an open visit currently in the room has a running session.
export function roomDuration(visit: Row, now: number) {
  let milliseconds = 0;
  let recorded = false;
  const running = visit.status === "in_room" && visit.lifecycle !== "closed";
  for (const session of visit.roomSessions || []) {
    const enteredAt = Date.parse(session.enteredAt);
    const effectiveExit = roomSessionExit(visit, session);
    const exitedAt =
      effectiveExit == null
        ? running
          ? Math.max(enteredAt, now)
          : NaN
        : Date.parse(effectiveExit);
    if (
      !Number.isFinite(enteredAt) ||
      !Number.isFinite(exitedAt) ||
      exitedAt < enteredAt
    )
      continue;
    milliseconds += exitedAt - enteredAt;
    recorded = true;
  }
  if (!recorded) return "—";
  return formatDuration(milliseconds);
}

export function roomWaitDuration(visitAt: string, roomSessions: Row[] = []) {
  const start = Date.parse(visitAt);
  const firstEntry = Math.min(
    ...roomSessions
      .map((session) => Date.parse(session.enteredAt))
      .filter(Number.isFinite),
  );
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(firstEntry) ||
    firstEntry < start
  )
    return "—";
  return formatDuration(firstEntry - start);
}

function formatDuration(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}
