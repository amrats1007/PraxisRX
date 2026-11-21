import { createContext, useContext, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import "./administration-design.css";

const AdministrationDesignContext = createContext(false);

/** Presentation scope follows React portals without changing access or form state. */
export function AdministrationDesignScope({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <AdministrationDesignContext.Provider value={true}>
      {children}
    </AdministrationDesignContext.Provider>
  );
}

export function useAdministrationDesign() {
  return useContext(AdministrationDesignContext);
}

type ContentProps = { children: ReactNode; className?: string };

export function AdministrationToolbar({
  children,
  className = "",
}: ContentProps) {
  return <div className={`admin-toolbar ${className}`}>{children}</div>;
}

export function AdministrationSummary({
  children,
  className = "",
}: ContentProps) {
  if (useAdministrationDesign()) return null;
  return <div className={`admin-summary ${className}`}>{children}</div>;
}

export function AdministrationEditorLayout({
  navigation,
  children,
  className = "",
  compact = false,
}: ContentProps & { navigation: ReactNode; compact?: boolean }) {
  return (
    <div
      className={`admin-editor-layout${compact ? " admin-editor-layout-compact" : ""} ${className}`}
    >
      <div className="admin-editor-navigation">{navigation}</div>
      <div className="admin-editor-content">{children}</div>
    </div>
  );
}

export function AdministrationSelectionPrompt({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <div
      className="admin-selection-prompt"
      data-empty-state="compact"
      role="status"
    >
      <Icon size={30} aria-hidden="true" />
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

export function AdministrationSection({
  title,
  description,
  actions,
  children,
  className = "",
}: ContentProps & {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  const showHeading = Boolean(title || description || actions);
  return (
    <section className={`admin-section ${className}`}>
      {showHeading && (
        <header className="admin-section-heading">
          <div>
            {title && <h3>{title}</h3>}
            {description && <p>{description}</p>}
          </div>
          {actions && <div className="admin-section-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function AdministrationStatus({
  children,
  tone = "neutral",
  showDot = true,
}: {
  children: ReactNode;
  tone?: "neutral" | "success" | "warning" | "danger";
  showDot?: boolean;
}) {
  return (
    <span className="admin-status" data-tone={tone}>
      {showDot && <span className="admin-status-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}
