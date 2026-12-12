import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Search,
  X,
  type LucideIcon,
} from "lucide-react";
import type { DeviceClass } from "../shared/device-class";
import type { WorkspaceItem } from "../workspaces/workspace-model";
import type { Row } from "../shared/api";
import { normalizeApplicationSearch } from "../administration/administration-model";
import { emptyDataText } from "../shared/i18n";
import { useResource } from "../shared/ui";
import "./touch-shell.css";
import "./touch-clinical.css";
import "./touch-tables.css";
import "./touch-reception.css";
import "./touch-portal.css";
import "./touch-admin.css";

/** Short labels that fit one line under a tab icon. */
const tabLabels: Record<string, [string, string]> = {
  dashboard: ["الرئيسية", "Home"],
  home: ["الرئيسية", "Home"],
  clinical: ["الكشف", "Visit"],
  patients: ["المرضى", "Patients"],
  "patient-file": ["ملف المريض", "Patient File"],
  reception: ["الاستقبال", "Reception"],
  "booking-requests": ["طلبات الحجز", "Requests"],
  "guardian-portal": ["البوابة", "Portal"],
  "patient-merge": ["دمج الملفات", "Merge"],
  messages: ["الرسائل", "Messages"],
  children: ["المرضى", "Patients"],
  records: ["السجل", "Records"],
  documents: ["المستندات", "Documents"],
  finance: ["المالية", "Finance"],
  profile: ["الحساب", "Account"],
  administration: ["الإدارة", "Admin"],
  team: ["الفريق", "Team"],
  collections: ["التقارير", "Reports"],
  "system-health": ["النظام", "System"],
};

/**
 * Administration has dozens of applications; its home is already a grouped,
 * searchable launcher. On touch screens the tab bar keeps that home plus the
 * applications used day to day; every other one stays in "More".
 */
export const adminTouchTabs = [
  "administration",
  "team",
  "collections",
  "system-health",
];

/** Moves the pinned items (those present) to the front, in pinned order. */
export function pinTouchItems<T extends { id: string }>(
  items: T[],
  pinned: string[],
) {
  const first = pinned
    .map((id) => items.find((item) => item.id === id))
    .filter((item): item is T => !!item);
  return [...first, ...items.filter((item) => !first.includes(item))];
}

export function touchTabLabel(id: string, lang: "ar" | "en", full: string) {
  return tabLabels[id]?.[lang === "ar" ? 0 : 1] || full;
}

/**
 * Live counts on the doctor's tabs, like an app's badges: patients waiting on
 * Home and patients in the room on Visit. The workday dashboard is the same
 * read the doctor home makes, refreshed by live events; one queue row is
 * enough because only the totals are used.
 */
function useDoctorBadges(
  enabled: boolean,
  scoped: boolean,
  scope = "doctor/dashboard",
): Record<string, number> {
  const workday = useResource<Row>(
    enabled ? "/staff/dashboard?view=workday&limit=1" : null,
    "append",
    { applicationScope: scoped ? scope : null },
  );
  const data = enabled ? workday.data : null;
  if (!data) return {};
  // Same reading as the doctor home: totals may sit under "counts".
  const counts = data.counts || data;
  return {
    dashboard: Number(counts.waiting) || 0,
    clinical: Number(counts.inRoom) || 0,
  };
}

/** Where each tab was scrolled to, so returning to a tab lands in the same place. */
const tabScroll = new Map<string, number>();

/**
 * Brings a tab back to where it was left. The page reloads its data after the
 * switch, so keep trying for a moment until it is tall enough, and stop as
 * soon as the person touches or scrolls the screen themselves.
 */
function restoreTabScroll(top: number) {
  let frames = 0;
  let frame = 0;
  let stopped = false;
  const stop = () => {
    stopped = true;
    cancelAnimationFrame(frame);
    window.removeEventListener("touchstart", stop);
    window.removeEventListener("wheel", stop);
  };
  window.addEventListener("touchstart", stop, { passive: true });
  window.addEventListener("wheel", stop, { passive: true });
  const step = () => {
    if (stopped) return;
    frames += 1;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    // The page resets to the top on the frame after a switch; restore after it.
    if (frames > 2)
      window.scrollTo({
        top: Math.min(top, Math.max(0, max)),
        behavior: "instant" as ScrollBehavior,
      });
    if (frames <= 2 || (max < top - 1 && frames < 60))
      frame = requestAnimationFrame(step);
    else stop();
  };
  frame = requestAnimationFrame(step);
  return stop;
}

/** Back in the app bar for screens opened from another screen. */
export function TouchBackButton({ lang }: { lang: "ar" | "en" }) {
  const ar = lang === "ar";
  // Back points to where the reading started: right in Arabic, left in English.
  const Icon = ar ? ChevronRight : ChevronLeft;
  return (
    <button
      type="button"
      className="touch-back"
      aria-label={ar ? "رجوع" : "Back"}
      onClick={() => history.back()}
    >
      <Icon size={26} aria-hidden="true" />
    </button>
  );
}

/**
 * Swipe from the reading-start edge to go back, as in native apps. Browsers
 * already do this themselves (and Android's system gesture always does), so
 * only an installed app, which has no browser gestures, gets it here.
 */
function useEdgeSwipeBack(enabled: boolean, rtl: boolean) {
  useEffect(() => {
    const installed =
      matchMedia("(display-mode: standalone), (display-mode: fullscreen)")
        .matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!enabled || !installed) return;
    const edge = 24;
    const commit = 90;
    let start: { x: number; y: number } | null = null;
    let decided = false;
    let tracking = false;
    let distance = 0;
    const cue = document.createElement("div");
    cue.className = "touch-edge-back";
    cue.setAttribute("aria-hidden", "true");
    cue.textContent = rtl ? "›" : "‹";
    document.body.appendChild(cue);
    const page = () =>
      document.querySelector<HTMLElement>("main.workspace-main");
    const paint = (dx: number) => {
      const main = page();
      if (main) {
        main.style.transition = dx ? "none" : "";
        main.style.transform = dx
          ? `translateX(${(rtl ? -1 : 1) * dx * 0.35}px)`
          : "";
      }
      cue.style.opacity = String(Math.min(1, dx / commit));
      cue.style.transform = `translateY(-50%) translateX(${(rtl ? -1 : 1) * Math.min(dx, commit) * 0.5}px) scale(${dx >= commit ? 1.15 : 1})`;
    };
    const down = (event: TouchEvent) => {
      start = null;
      if (event.touches.length !== 1) return;
      if (
        document.documentElement.dataset.touchSheet === "open" ||
        document.querySelector("dialog[open]")
      )
        return;
      const touch = event.touches[0];
      const fromEdge = rtl ? window.innerWidth - touch.clientX : touch.clientX;
      if (fromEdge > edge) return;
      start = { x: touch.clientX, y: touch.clientY };
      decided = false;
      tracking = false;
      distance = 0;
    };
    const move = (event: TouchEvent) => {
      if (!start) return;
      const touch = event.touches[0];
      const dx = rtl ? start.x - touch.clientX : touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (!decided) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        decided = true;
        tracking = dx > Math.abs(dy);
        if (!tracking) {
          start = null;
          return;
        }
      }
      event.preventDefault();
      distance = Math.max(0, dx);
      paint(distance);
    };
    const up = () => {
      if (!start) return;
      const go = tracking && distance >= commit;
      start = null;
      paint(0);
      if (go) history.back();
    };
    document.addEventListener("touchstart", down, { passive: true });
    document.addEventListener("touchmove", move, { passive: false });
    document.addEventListener("touchend", up);
    document.addEventListener("touchcancel", up);
    return () => {
      document.removeEventListener("touchstart", down);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", up);
      document.removeEventListener("touchcancel", up);
      paint(0);
      cue.remove();
    };
  }, [enabled, rtl]);
}

export type TouchMoreAction = {
  id: string;
  label: string;
  description?: string;
  icon: LucideIcon;
  onSelect: () => void;
  pressed?: boolean;
  danger?: boolean;
  disabled?: boolean;
};

/**
 * Items beyond the tab bar sit in More, alongside account and display actions.
 */
export function TouchNavigation({
  device,
  lang,
  items,
  active,
  title,
  label,
  badges,
  doctorBadges,
  canGoBack = false,
  onNavigate,
  moreActions,
  moreHeader,
  moreActive,
}: {
  device: Exclude<DeviceClass, "desktop">;
  lang: "ar" | "en";
  items: WorkspaceItem[];
  active: string;
  title: (id: string) => string;
  label: string;
  badges?: Record<string, number | undefined>;
  /** Doctor workspace: show live waiting and in-room counts on its tabs. */
  // scope: the home dashboard of the doctor or the combined clinic workspace.
  doctorBadges?: { scoped: boolean; scope?: string };
  /** The current screen was opened from another one (back is available). */
  canGoBack?: boolean;
  onNavigate: (id: string) => void;
  moreActions: TouchMoreAction[][];
  moreHeader?: ReactNode;
  moreActive?: boolean;
}) {
  const ar = lang === "ar";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  useScrollStripsIntoPlace();
  const live = useDoctorBadges(
    !!doctorBadges && items.some((item) => item.id === "dashboard"),
    !!doctorBadges?.scoped,
    doctorBadges?.scope,
  );
  const counts: Record<string, number | undefined> = { ...live, ...badges };
  useEdgeSwipeBack(canGoBack, ar);
  // Switching tabs keeps each tab's place; the restore waits for the switch.
  const restoreFor = useRef<string | null>(null);
  useEffect(() => {
    if (restoreFor.current !== active) return;
    restoreFor.current = null;
    const top = tabScroll.get(active) || 0;
    if (top > 0) return restoreTabScroll(top);
  }, [active]);
  const choose = (id: string) => {
    if (id !== active) {
      tabScroll.set(active, window.scrollY);
      restoreFor.current = id;
    } else tabScroll.delete(id);
    onNavigate(id);
  };
  const limit = device === "phone" || items[0]?.id === "administration" ? 4 : 5;
  const visible = items.slice(0, limit);
  const overflow = items.slice(limit);
  const overflowActive = overflow.some((item) => item.id === active);
  const moreLabel = ar ? "المزيد" : "More";
  const searchable = overflow.length >= 7;
  const search = searchable ? normalizeApplicationSearch(query) : "";
  const compactQuickActions = !search && searchable;
  const quickActions = compactQuickActions ? moreActions.flat() : [];
  const matching = search
    ? overflow.filter((item) =>
        normalizeApplicationSearch(title(item.id)).includes(search),
      )
    : overflow;
  const searchLabel = ar ? "البحث في التطبيقات" : "Search Applications";
  return (
    <>
      <nav
        className="touch-nav"
        data-device={device}
        aria-label={label}
        data-touch-navigation=""
      >
        {visible.map((item) => {
          const selected = item.id === active && !moreActive;
          const count = counts[item.id];
          return (
            <button
              key={item.id}
              type="button"
              className="touch-tab"
              aria-current={selected ? "page" : undefined}
              title={title(item.id)}
              onClick={() => {
                setOpen(false);
                if (item.id === active) {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                  document
                    .querySelector<HTMLElement>("main.workspace-main")
                    ?.focus({ preventScroll: true });
                }
                choose(item.id);
              }}
            >
              <span className="touch-tab-icon">
                <item.icon size={22} aria-hidden="true" />
                {!!count && (
                  <span className="touch-tab-badge" aria-hidden="true">
                    {count > 99 ? "99+" : count}
                  </span>
                )}
              </span>
              <span className="touch-tab-label">
                {touchTabLabel(item.id, lang, title(item.id))}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          className="touch-tab"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-current={overflowActive || moreActive ? "page" : undefined}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            setQuery("");
            setOpen(true);
          }}
        >
          <span className="touch-tab-icon">
            <LayoutGrid size={22} aria-hidden="true" />
          </span>
          <span className="touch-tab-label">{moreLabel}</span>
        </button>
      </nav>
      <TouchSheet
        open={open}
        onClose={() => setOpen(false)}
        title={moreLabel}
        closeLabel={ar ? "إغلاق" : "Close"}
        toolbar={
          searchable && (
            <label className="touch-sheet-search">
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                aria-label={searchLabel}
                placeholder={searchLabel}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          )
        }
      >
        {!search && moreHeader && (
          // Anything chosen in the header (the account) leaves the sheet.
          <div
            className="touch-sheet-header-slot"
            onClick={() => setOpen(false)}
          >
            {moreHeader}
          </div>
        )}
        {quickActions.length > 0 && (
          <div className="touch-sheet-quick-actions">
            {quickActions.map((action) => (
              <button
                key={action.id}
                type="button"
                className="touch-sheet-quick-action"
                data-danger={action.danger || undefined}
                aria-pressed={action.pressed}
                disabled={action.disabled}
                onClick={() => {
                  setOpen(false);
                  action.onSelect();
                }}
              >
                <action.icon size={17} aria-hidden="true" />
                <span>{action.label}</span>
              </button>
            ))}
          </div>
        )}
        {matching.length > 0 && (
          <div className="touch-sheet-group touch-sheet-apps">
            {matching.map((item) => (
              <button
                key={item.id}
                type="button"
                className="touch-sheet-cell"
                aria-current={
                  item.id === active && !moreActive ? "page" : undefined
                }
                onClick={() => {
                  setOpen(false);
                  choose(item.id);
                }}
              >
                <span className="touch-sheet-icon">
                  <item.icon size={19} aria-hidden="true" />
                </span>
                <span className="touch-sheet-text">{title(item.id)}</span>
              </button>
            ))}
          </div>
        )}
        {search && matching.length === 0 && (
          <p className="touch-sheet-empty" role="status">
            {emptyDataText(ar, "administrationApplicationSearch")}
          </p>
        )}
        {!search &&
          !compactQuickActions &&
          moreActions
            .filter((group) => group.length)
            .map((group, index) => (
              <div className="touch-sheet-group" key={index}>
                {group.map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    className="touch-sheet-cell"
                    data-danger={action.danger || undefined}
                    aria-pressed={action.pressed}
                    disabled={action.disabled}
                    onClick={() => {
                      setOpen(false);
                      action.onSelect();
                    }}
                  >
                    <span className="touch-sheet-icon">
                      <action.icon size={19} aria-hidden="true" />
                    </span>
                    <span className="touch-sheet-text">
                      <span>{action.label}</span>
                      {action.description && (
                        <small dir="auto">{action.description}</small>
                      )}
                    </span>
                    {action.pressed !== undefined && (
                      <span
                        className="touch-switch"
                        aria-hidden="true"
                        data-on={action.pressed || undefined}
                      />
                    )}
                  </button>
                ))}
              </div>
            ))}
      </TouchSheet>
    </>
  );
}

/**
 * Bottom sheet on phones, centred dialog on tablets (by CSS). Drag the handle
 * down or tap outside to close; Escape closes it from a keyboard.
 */
function TouchSheet({
  open,
  onClose,
  title,
  closeLabel,
  toolbar,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; id: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const element = dialog.current!;
    const trigger = document.activeElement;
    element.showModal();
    document.documentElement.dataset.touchSheet = "open";
    return () => {
      element.close();
      drag.current = null;
      delete document.documentElement.dataset.touchSheet;
      if (
        document.activeElement === document.body &&
        trigger instanceof HTMLElement
      )
        trigger.focus({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  const dismiss = () => {
    dialog.current?.close();
    onClose();
  };
  const start = (event: ReactPointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return;
    drag.current = { y: event.clientY, id: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: ReactPointerEvent) => {
    if (drag.current?.id !== event.pointerId || !sheet.current) return;
    const dy = Math.max(0, event.clientY - drag.current.y);
    sheet.current.style.setProperty("--touch-sheet-drag", `${dy}px`);
  };
  const end = (event: ReactPointerEvent) => {
    if (drag.current?.id !== event.pointerId || !sheet.current) return;
    const dy = event.clientY - drag.current.y;
    drag.current = null;
    sheet.current.style.removeProperty("--touch-sheet-drag");
    if (event.type === "pointerup" && dy > 90) dismiss();
  };
  return createPortal(
    <dialog
      ref={dialog}
      className="touch-sheet-layer"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = event.currentTarget.querySelectorAll<HTMLElement>(
          ":is(button, input):not(:disabled)",
        );
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (document.activeElement !== (event.shiftKey ? first : last)) return;
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }}
    >
      <div ref={sheet} className="touch-sheet">
        <div className="touch-sheet-head">
          <div
            className="touch-sheet-grab-area"
            aria-hidden="true"
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={end}
            onLostPointerCapture={end}
          >
            <span className="touch-sheet-grabber" />
          </div>
          <strong>{title}</strong>
          <button
            type="button"
            className="touch-sheet-close"
            aria-label={closeLabel}
            onClick={dismiss}
          >
            <X size={22} aria-hidden="true" />
          </button>
        </div>
        {toolbar}
        <div className="touch-sheet-body">{children}</div>
      </div>
    </dialog>,
    document.body,
  );
}

/**
 * Section strips (the visit sections) scroll sideways on touch screens. When a
 * section is chosen, centre its chip in the strip; the page itself stays put.
 */
function useScrollStripsIntoPlace() {
  useEffect(() => {
    const strips = ".clinical-workflow-tabs";
    const centre = (button: HTMLElement) => {
      const strip = button.closest<HTMLElement>(strips);
      if (!strip) return;
      const box = strip.getBoundingClientRect();
      const chip = button.getBoundingClientRect();
      strip.scrollBy({
        left: chip.left + chip.width / 2 - (box.left + box.width / 2),
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    };
    const click = (event: MouseEvent) => {
      const button = (event.target as HTMLElement | null)?.closest<HTMLElement>(
        `${strips} > button`,
      );
      if (!button) return;
      requestAnimationFrame(() => centre(button));
    };
    document.addEventListener("click", click);
    const initial = document.querySelector<HTMLElement>(
      `${strips} > button[aria-pressed="true"]`,
    );
    if (initial) centre(initial);
    return () => document.removeEventListener("click", click);
  }, []);
}
