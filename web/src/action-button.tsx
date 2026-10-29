import type { ComponentProps, ReactNode } from "react";
import {
  ArrowRight,
  Check,
  ClipboardCheck,
  Download,
  FolderOpen,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  LockKeyholeOpen,
  LogIn,
  Pencil,
  Printer,
  Save,
  Send,
  Trash2,
  Unlink,
  Upload,
  UserPlus,
  UserX,
  X,
} from "lucide-react";
import "./action-button.css";

const icons = {
  save: Save,
  edit: Pencil,
  cancel: X,
  close: X,
  open: FolderOpen,
  lock: LockKeyhole,
  unlock: LockKeyholeOpen,
  login: LogIn,
  continue: ArrowRight,
  register: UserPlus,
  confirm: Check,
  delete: Trash2,
  deactivate: UserX,
  download: Download,
  print: Printer,
  send: Send,
  upload: Upload,
  unlink: Unlink,
  publish: ClipboardCheck,
  credentials: KeyRound,
};

export type SystemAction = keyof typeof icons;

/** Shared presentation; callers retain their form, permission and command handling. */
export function ActionButton({
  action,
  children,
  className = "",
  icon,
  busy = false,
  iconOnly = false,
  primary = action === "save" || action === "edit",
  ...props
}: ComponentProps<"button"> & {
  action: SystemAction;
  icon?: ReactNode;
  busy?: boolean;
  iconOnly?: boolean;
  primary?: boolean;
}) {
  const Icon = icons[action];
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
