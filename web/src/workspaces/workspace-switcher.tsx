import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ChevronDown,
  ShieldCheck,
  Stethoscope,
  UsersRound,
} from "lucide-react";
import type { Lang } from "../shared/i18n";
import type { StaffWorkspaceRole } from "./workspace-model";
import "./workspace-switcher.css";

type WorkspaceOption = {
  target: StaffWorkspaceRole;
  title: string;
  label: string;
};

export function WorkspaceSwitcher({
  options,
  lang,
  onSelect,
}: {
  options: WorkspaceOption[];
  lang: Lang;
  onSelect: (target: StaffWorkspaceRole) => void;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const last = useRef(false);
  const [open, setOpen] = useState(false);
  const ar = lang === "ar";
  const available = options.map((option) => option.target).join("|");

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target))
        setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [open]);

  useLayoutEffect(() => {
    const popup = panel.current,
      button = trigger.current;
    if (!open || !popup || !button) return;
    popup.showPopover();
    const position = () => {
      const anchor = button.getBoundingClientRect();
      popup.style.width = "max-content";
      popup.style.minWidth = `${Math.min(anchor.width, innerWidth - 16)}px`;
      const bounds = popup.getBoundingClientRect();
      const left = ar ? anchor.right - bounds.width : anchor.left;
      popup.style.left = `${Math.max(8, Math.min(left, innerWidth - bounds.width - 8))}px`;
      popup.style.top = `${Math.max(8, Math.min(anchor.bottom + 8, innerHeight - bounds.height - 8))}px`;
    };
    position();
    const resize = new ResizeObserver(position);
    resize.observe(popup);
    resize.observe(button);
    const buttons = popup.querySelectorAll<HTMLButtonElement>("button");
    buttons[last.current ? buttons.length - 1 : 0]?.focus();
    window.addEventListener("resize", position);
    document.addEventListener("scroll", position, true);
    return () => {
      resize.disconnect();
      window.removeEventListener("resize", position);
      document.removeEventListener("scroll", position, true);
      if (popup.matches(":popover-open")) popup.hidePopover();
    };
  }, [open, ar, available]);

  if (!options.length) return null;
  return (
    <div className="workspace-switcher" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="workspace-switch"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          last.current = false;
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            setOpen(false);
            return;
          }
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          last.current = event.key === "ArrowUp";
          if (open) {
            const buttons =
              panel.current?.querySelectorAll<HTMLButtonElement>("button");
            buttons?.[last.current ? buttons.length - 1 : 0]?.focus();
          }
          setOpen(true);
        }}
      >
        <ArrowLeftRight size={21} aria-hidden="true" />
        <span>{ar ? "تبديل المساحة" : "Switch Workspace"}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <div
        id={id}
        ref={panel}
        className="workspace-switch-panel"
        popover="manual"
        role="group"
        aria-label={ar ? "المساحات المتاحة" : "Available Workspaces"}
        onToggle={(event) => {
          setOpen(event.currentTarget.matches(":popover-open"));
        }}
        onBlur={(event) => {
          // WebKit can blur to the page during a trigger click; pointer dismissal handles that case.
          if (
            event.relatedTarget &&
            !root.current?.contains(event.relatedTarget)
          )
            setOpen(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            setOpen(false);
            trigger.current?.focus();
            return;
          }
          const buttons = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>("button"),
          );
          const index = buttons.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          const next =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? buttons.length - 1
                : event.key === "ArrowDown"
                  ? (index + 1) % buttons.length
                  : event.key === "ArrowUp"
                    ? (index + buttons.length - 1) % buttons.length
                    : -1;
          if (next < 0) return;
          event.preventDefault();
          buttons[next]?.focus();
        }}
      >
        {options.map(({ target, title, label }) => {
          const Icon =
            target === "admin"
              ? ShieldCheck
              : target === "doctor" || target === "clinician"
                ? Stethoscope
                : UsersRound;
          return (
            <button
              type="button"
              key={target}
              className="workspace-switch-option"
              aria-label={label}
              onClick={() => {
                setOpen(false);
                trigger.current?.focus();
                onSelect(target);
              }}
            >
              <Icon size={21} aria-hidden="true" />
              <span>{title}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
