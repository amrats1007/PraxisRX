import type { ReactNode } from "react";
import { UserRound } from "lucide-react";
import "./patient-name.css";

export function PatientNameIcon({ className = "" }: { className?: string }) {
  return (
    <span
      className={`patient-name-icon ${className}`.trim()}
      aria-hidden="true"
    >
      <UserRound size={18} aria-hidden="true" />
    </span>
  );
}

export function PatientName({
  children,
  icon = true,
}: {
  children: ReactNode;
  icon?: boolean;
}) {
  return (
    <span className="patient-name-label">
      {icon && <PatientNameIcon />}
      <bdi className="patient-name-text" dir="auto">
        {children}
      </bdi>
    </span>
  );
}
