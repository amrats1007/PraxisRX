import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Card } from "../shared/ui";

export function PatientFilePanel({
  title,
  icon: Icon,
  aside,
  className = "",
  children,
}: {
  title?: ReactNode;
  icon?: LucideIcon;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card
      className={`file-panel file-section ${className}`}
      title={
        title && Icon ? (
          <>
            <Icon size={20} aria-hidden="true" />
            {title}
          </>
        ) : (
          title
        )
      }
      aside={aside}
    >
      {children}
    </Card>
  );
}

export function PatientFileEmpty({ children }: { children: ReactNode }) {
  return (
    <p className="file-empty" data-empty-state="true">
      {children}
    </p>
  );
}
