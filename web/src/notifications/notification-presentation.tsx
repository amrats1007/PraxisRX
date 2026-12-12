import { ActionButton } from "../shared/action-button";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BellRing, Volume2 } from "lucide-react";
import { api } from "../shared/api";
import { date, useApp } from "../shared/ui";
import {
  notificationTitle,
  presentationCandidates,
  type NotificationFeed,
  type NotificationItem,
} from "./notification-model";
import "./notification-presentation.css";

let audio: AudioContext | null = null;
function audioContext() {
  if (audio?.state === "closed") audio = null;
  if (!audio) {
    const Context =
      window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Context) return null;
    audio = new Context();
  }
  return audio;
}
function playNotificationSound(volume: number) {
  if (volume <= 0) return true;
  if (!audio || audio.state !== "running") return false;
  try {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const start = audio.currentTime;
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(660, start);
    oscillator.frequency.setValueAtTime(880, start + 0.13);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(
      Math.min(1, volume) * 0.22,
      start + 0.025,
    );
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.3);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.32);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
    return true;
  } catch {
    return false;
  }
}

/** Explicit local preview; never sends an event or changes administrative rules. */
export async function previewNotificationSound(
  volume: number,
): Promise<boolean> {
  try {
    const context = audioContext();
    if (!context) return false;
    if (context.state !== "running") {
      await Promise.race([
        context.resume(),
        new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
      ]);
    }
    return playNotificationSound(Math.max(0, Math.min(1, volume)));
  } catch {
    return false;
  }
}

export function NotificationPresentation({
  feed,
  ready,
}: {
  feed: NotificationFeed;
  ready: boolean;
}) {
  const { actor, lang, online, notify } = useApp();
  const ar = lang === "ar";
  const [alerts, setAlerts] = useState<NotificationItem[]>([]);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [popoverTarget, setPopoverTarget] = useState<HTMLElement | null>(null);
  const stack = useRef<HTMLDivElement>(null);
  const baseline = useRef<number | null>(null);
  const alive = useRef(false);
  const generation = useRef(0);
  const lastSound = useRef(-Infinity);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const current = useRef({ feed, online });
  current.current = { feed, online };

  const dismiss = (id: string) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
    setAlerts((items) => items.filter((item) => item.id !== id));
  };

  useEffect(() => {
    alive.current = true;
    const reset = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (
        detail &&
        (detail.userId !== actor?.id || detail.portal !== actor?.portal)
      )
        return;
      baseline.current = null;
      generation.current++;
      for (const timer of timers.current.values()) clearTimeout(timer);
      timers.current.clear();
      setAlerts([]);
    };
    window.addEventListener("praxisrx-live-connected", reset);
    window.addEventListener("praxisrx-live-disconnected", reset);
    return () => {
      alive.current = false;
      generation.current++;
      window.removeEventListener("praxisrx-live-connected", reset);
      window.removeEventListener("praxisrx-live-disconnected", reset);
      for (const timer of timers.current.values()) clearTimeout(timer);
      timers.current.clear();
    };
  }, [actor?.id, actor?.portal]);

  useEffect(() => {
    if (!ready || !actor || !online) return;
    const candidates = presentationCandidates(feed, baseline.current);
    baseline.current = Math.max(baseline.current ?? 0, feed.latestSeq);
    if (document.visibilityState !== "visible" || !candidates.length) return;
    const started = generation.current;
    void (async () => {
      for (const event of candidates) {
        if (!alive.current || started !== generation.current) return;
        try {
          const result = await api<{ claimed: boolean }>(
            `/${actor.portal}/notifications/${encodeURIComponent(event.id)}/present`,
            "POST",
            {},
          );
          const latest = current.current;
          if (
            !alive.current ||
            started !== generation.current ||
            !latest.online ||
            document.visibilityState !== "visible" ||
            latest.feed.presentation.quiet ||
            latest.feed.presentation.muted ||
            !result.claimed
          )
            continue;
          // A concurrent permission refresh can remove a once-eligible row.
          const eligible = latest.feed.items.find(
            (item) => item.id === event.id,
          );
          if (!eligible || eligible.read) continue;
          if (eligible.delivery.popup) {
            setAlerts((items) =>
              [...items.filter((item) => item.id !== event.id), eligible].slice(
                -3,
              ),
            );
            const duration = latest.feed.presentation.durationSeconds * 1000;
            const timer = setTimeout(() => {
              timers.current.delete(event.id);
              if (alive.current)
                setAlerts((items) =>
                  items.filter((item) => item.id !== event.id),
                );
            }, duration);
            timers.current.set(event.id, timer);
          }
          if (
            eligible.delivery.sound &&
            performance.now() - lastSound.current >= 1500
          ) {
            const played = playNotificationSound(
              latest.feed.presentation.volume,
            );
            lastSound.current = performance.now();
            if (!played) setSoundBlocked(true);
          }
        } catch {
          // An uncertain claim is not retried as a sound/popup. The bell remains available.
        }
      }
    })();
  }, [feed, ready, actor?.id, actor?.portal, online]);

  // Remove visible content immediately when a fresh authorized feed no longer contains it.
  const shown = alerts.filter((item) =>
    feed.items.some(
      (currentItem) => currentItem.id === item.id && currentItem.delivery.popup,
    ),
  );
  useLayoutEffect(() => {
    const update = () => {
      const dialogs = Array.from(
        document.querySelectorAll<HTMLDialogElement>("dialog[open]"),
      );
      setPopoverTarget(dialogs.at(-1) || document.body);
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = stack.current;
    if (!element || typeof element.showPopover !== "function") return;
    if (!element.isConnected || !actor || (!shown.length && !soundBlocked))
      return;
    element.showPopover();
    return () => {
      if (element.matches(":popover-open")) element.hidePopover();
    };
  }, [popoverTarget, actor, shown.length, soundBlocked]);

  if (!popoverTarget || !actor || (!shown.length && !soundBlocked)) return null;
  return createPortal(
    <div
      ref={stack}
      popover="manual"
      className="notification-alert-stack"
      aria-label={ar ? "تنبيهات الإشعارات" : "Notification Alerts"}
    >
      {shown.map((event) => (
        <article
          key={event.id}
          className="notification-popup"
          role="status"
          aria-atomic="true"
        >
          <BellRing size={21} aria-hidden="true" />
          <div>
            <strong>{notificationTitle(event, lang)}</strong>
            <small>{date(event.createdAt, lang)}</small>
          </div>
          <ActionButton
            action="close"
            iconOnly
            type="button"
            onClick={() => dismiss(event.id)}
            aria-label={ar ? "إخفاء التنبيه" : "Dismiss Alert"}
          ></ActionButton>
        </article>
      ))}
      {soundBlocked && (
        <div className="notification-audio-help">
          <Volume2 size={20} aria-hidden="true" />
          <div>
            <p>
              {ar
                ? "فعّل الصوت على هذا الجهاز لسماع الإشعارات المسموح بها."
                : "Enable sound on this device to hear allowed notifications."}
            </p>
            <button
              type="button"
              disabled={enabling || !online}
              onClick={async () => {
                setEnabling(true);
                const enabled = await previewNotificationSound(
                  current.current.feed.presentation.volume,
                );
                if (alive.current) {
                  setEnabling(false);
                  if (!enabled)
                    notify(
                      ar
                        ? "تعذر تشغيل الصوت في هذا المتصفح. يمكنك المحاولة مجددًا."
                        : "This browser could not play sound. You can try again.",
                      true,
                    );
                  setSoundBlocked(!enabled);
                }
              }}
            >
              {ar ? "تفعيل صوت الإشعارات" : "Enable Notification Sound"}
            </button>
          </div>
          <ActionButton
            action="close"
            iconOnly
            type="button"
            onClick={() => setSoundBlocked(false)}
            aria-label={ar ? "إخفاء طلب تفعيل الصوت" : "Dismiss Sound Prompt"}
          ></ActionButton>
        </div>
      )}
    </div>,
    popoverTarget,
  );
}
