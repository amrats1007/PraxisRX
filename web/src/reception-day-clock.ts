import { useEffect, useRef, useState } from "react";
import { requestBookingDay, type ReceptionDay } from "./reception-model";

export function nextReceptionDay(day: string) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function useReceptionDayRefresh(
  data: Pick<ReceptionDay, "serverNow" | "nextDayAt"> | null,
  reload: () => void,
) {
  const reloadDay = useRef(reload);
  reloadDay.current = reload;
  useEffect(() => {
    if (!data) return;
    const receivedAt = Date.now();
    const serverNow = Date.parse(data.serverNow);
    const nextDayAt = Date.parse(data.nextDayAt);
    let refreshed = false;
    const refresh = () => {
      if (refreshed) return;
      refreshed = true;
      reloadDay.current();
    };
    const delay = nextDayAt - serverNow;
    const timer =
      Number.isFinite(delay) && delay > 0
        ? setTimeout(refresh, Math.min(delay, 2147483647))
        : undefined;
    const wake = () => {
      if (document.visibilityState !== "visible") return;
      const elapsed = Date.now() - receivedAt;
      if (elapsed >= 30000 || serverNow + elapsed >= nextDayAt) refresh();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("pageshow", wake);
    window.addEventListener("focus", wake);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("pageshow", wake);
      window.removeEventListener("focus", wake);
    };
  }, [data]);
}

export function useReceptionToday(
  clock?: Pick<ReceptionDay, "serverNow" | "nextDayAt"> | null,
) {
  const snapshot = useRef<{
    source: typeof clock;
    serverNow: number;
    receivedAt: number;
  } | null>(null);
  if (clock && clock !== snapshot.current?.source) {
    const serverNow = Date.parse(clock.serverNow);
    if (Number.isFinite(serverNow))
      snapshot.current = {
        source: clock,
        serverNow,
        receivedAt: performance.now(),
      };
  }
  const [, tick] = useState(0);
  useEffect(() => {
    const update = () => tick((value) => value + 1);
    const timer = setInterval(update, 30000);
    window.addEventListener("focus", update);
    window.addEventListener("pageshow", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener("pageshow", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const current = snapshot.current;
  return requestBookingDay(
    new Date(
      current
        ? current.serverNow + performance.now() - current.receivedAt
        : Date.now(),
    ).toISOString(),
  );
}

// The calendar date may advance while the clinic's saved workday is still
// active. Stop fresh attendance at its exact boundary until a new server
// snapshot arrives, including when a sleeping tab wakes up.
export function useReceptionWorkday(
  clock: Pick<ReceptionDay, "day" | "serverNow" | "nextDayAt"> | null,
) {
  // With a same-day cutoff the next operational interval can start this
  // evening; attendance for that future date still waits for Cairo midnight.
  const calendarToday = useReceptionToday(clock);
  const snapshot = useRef({ clock, receivedAt: performance.now() });
  if (snapshot.current.clock !== clock)
    snapshot.current = { clock, receivedAt: performance.now() };
  const [, tick] = useState(0);
  useEffect(() => {
    const update = () => tick((value) => value + 1);
    const remaining = clock
      ? Date.parse(clock.nextDayAt) -
        Date.parse(clock.serverNow) -
        (performance.now() - snapshot.current.receivedAt)
      : NaN;
    const timer =
      Number.isFinite(remaining) && remaining > 0
        ? setTimeout(update, Math.min(Math.ceil(remaining), 2147483647))
        : undefined;
    window.addEventListener("focus", update);
    window.addEventListener("pageshow", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener("pageshow", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [clock]);
  if (!clock) return null;
  const remaining =
    Date.parse(clock.nextDayAt) -
    Date.parse(clock.serverNow) -
    (performance.now() - snapshot.current.receivedAt);
  return remaining > 0 && clock.day <= calendarToday ? clock.day : null;
}
