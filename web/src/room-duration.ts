import type { Row } from "./api";

// Each room session contributes only its own stay; time between sessions is
// excluded. Only an open visit currently in the room has a running session.
export function roomDuration(visit: Row, now: number) {
  let milliseconds = 0;
  let recorded = false;
  const running = visit.status === "in_room" && visit.lifecycle !== "closed";
  for (const session of visit.roomSessions || []) {
    const enteredAt = Date.parse(session.enteredAt);
    const exitedAt =
      session.exitedAt == null
        ? running
          ? Math.max(enteredAt, now)
          : NaN
        : Date.parse(session.exitedAt);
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
  const seconds = Math.floor(milliseconds / 1000);
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}
