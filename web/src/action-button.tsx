import type { ComponentProps, ReactNode } from "react";
import {
  LoaderCircle,
  LockKeyhole,
  LockKeyholeOpen,
  Pencil,
  Save,
  X,
} from "lucide-react";
import "./action-button.css";

export type SystemAction = "save" | "edit" | "cancel" | "close" | "open";

const icons = {
  save: Save,
  edit: Pencil,
  cancel: X,
  close: LockKeyhole,
  open: LockKeyholeOpen,
};

/** Shared presentation; callers retain their form, permission and command handling. */
export function ActionButton({
  action,
  children,
  className = "",
  icon,
  busy = false,
  iconOnly = false,
  ...props
}: ComponentProps<"button"> & {
  action: SystemAction;
  icon?: ReactNode;
  busy?: boolean;
  iconOnly?: boolean;
}) {
  const Icon = iconOnly && action === "close" ? X : icons[action];
  const primary = action === "save" || action === "edit";
  return (
    <button
      {...props}
      className={`system-action${primary ? " primary" : ""}${iconOnly ? " system-action-icon" : ""}${className ? ` ${className}` : ""}`}
      data-action={action}
      aria-busy={busy || undefined}
    >
      {busy ? (
        <LoaderCircle size={17} className="spin" aria-hidden="true" />
      ) : (
        (icon ?? <Icon size={17} aria-hidden="true" />)
      )}
      {children}
    </button>
  );
}
