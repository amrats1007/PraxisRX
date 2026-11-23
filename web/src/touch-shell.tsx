import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { LayoutGrid, type LucideIcon } from "lucide-react";
import type { DeviceClass } from "./device-class";
import type { WorkspaceItem } from "./workspace-model";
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
  children: ["المرضى", "Patients"],
  appointments: ["المواعيد", "Appointments"],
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
 * App-style navigation for touch screens: a bottom tab bar on phones and a
 * side rail on tablets. Items beyond the fourth move into the "More" sheet
 * together with account and display actions, so every tab stays one tap away
 * and labels never wrap or get cut.
 */
export function TouchNavigation({
  device,
  lang,
  items,
  active,
  title,
  label,
  badges,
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
  onNavigate: (id: string) => void;
  moreActions: TouchMoreAction[][];
  moreHeader?: ReactNode;
  moreActive?: boolean;
}) {
  const ar = lang === "ar";
  const [open, setOpen] = useState(false);
  useScrollStripsIntoPlace();
  const limit = 4;
  const visible = items.length > limit + 1 ? items.slice(0, limit) : items;
  const overflow = items.slice(visible.length);
  const overflowActive = overflow.some((item) => item.id === active);
  const moreLabel = ar ? "المزيد" : "More";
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
          const count = badges?.[item.id];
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
                onNavigate(item.id);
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
          onClick={() => setOpen(true)}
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
      >
        {moreHeader}
        {overflow.length > 0 && (
          <div className="touch-sheet-group">
            {overflow.map((item) => (
              <button
                key={item.id}
                type="button"
                className="touch-sheet-cell"
                aria-current={item.id === active ? "page" : undefined}
                onClick={() => {
                  setOpen(false);
                  onNavigate(item.id);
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
        {moreActions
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
export function TouchSheet({
  open,
  onClose,
  title,
  closeLabel,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; id: number } | null>(null);
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (open) {
      setMounted(true);
      const frame = requestAnimationFrame(() =>
        requestAnimationFrame(() => setShown(true)),
      );
      return () => cancelAnimationFrame(frame);
    }
    setShown(false);
    const timer = setTimeout(() => setMounted(false), 320);
    return () => clearTimeout(timer);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    sheet.current?.focus({ preventScroll: true });
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", key);
    document.documentElement.dataset.touchSheet = "open";
    return () => {
      document.removeEventListener("keydown", key);
      delete document.documentElement.dataset.touchSheet;
      previous?.focus?.({ preventScroll: true });
    };
  }, [open]);
  if (!mounted) return null;
  const start = (event: ReactPointerEvent) => {
    drag.current = { y: event.clientY, id: event.pointerId };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };
  const move = (event: ReactPointerEvent) => {
    if (!drag.current || !sheet.current) return;
    const dy = Math.max(0, event.clientY - drag.current.y);
    sheet.current.style.transition = "none";
    sheet.current.style.transform = `translateY(${dy}px)`;
  };
  const end = (event: ReactPointerEvent) => {
    if (!drag.current || !sheet.current) return;
    const dy = event.clientY - drag.current.y;
    drag.current = null;
    sheet.current.style.transition = "";
    sheet.current.style.transform = "";
    if (dy > 90) onClose();
  };
  return createPortal(
    <div className="touch-sheet-layer" data-shown={shown || undefined}>
      <div className="touch-sheet-scrim" onClick={onClose} />
      <div
        ref={sheet}
        className="touch-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <div
          className="touch-sheet-head"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
        >
          <span className="touch-sheet-grabber" aria-hidden="true" />
          <strong>{title}</strong>
          <button
            type="button"
            className="touch-sheet-close"
            aria-label={closeLabel}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className="touch-sheet-body">{children}</div>
      </div>
    </div>,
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
