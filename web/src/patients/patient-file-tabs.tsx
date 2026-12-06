import type { LucideIcon } from "lucide-react";
import { useApp } from "../shared/ui";

type FileTab = { id: string; label: string; icon: LucideIcon };

export function PatientFileTabs({
  tabs,
  active,
  onSelect,
  medical = false,
}: {
  tabs: FileTab[];
  active: string;
  onSelect: (id: string) => void;
  medical?: boolean;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const tabPrefix = medical ? "patient-medical-tab" : "patient-tab";
  const panelPrefix = medical ? "patient-medical-file" : "patient-file";
  return (
    <div
      className={medical ? "patient-file-medical-tabs" : "patient-file-tabs"}
      role="tablist"
      aria-orientation={medical ? "vertical" : "horizontal"}
      aria-label={medical
        ? ar ? "أقسام السجلات الطبية" : "Medical Records Sections"
        : ar ? "أقسام ملف المريض" : "Patient File Sections"}
    >
      {tabs.map((tab, at) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`${tabPrefix}-${tab.id}`}
          aria-selected={active === tab.id}
          aria-controls={`${panelPrefix}-${tab.id}`}
          tabIndex={active === tab.id ? 0 : -1}
          onClick={() => onSelect(tab.id)}
          onKeyDown={(event) => {
            let next = at;
            if (event.key === "Home") next = 0;
            else if (event.key === "End") next = tabs.length - 1;
            else {
              const forward = medical ? "ArrowDown" : ar ? "ArrowLeft" : "ArrowRight";
              const backward = medical ? "ArrowUp" : ar ? "ArrowRight" : "ArrowLeft";
              if (event.key === forward) next = (at + 1) % tabs.length;
              else if (event.key === backward) next = (at - 1 + tabs.length) % tabs.length;
              else return;
            }
            event.preventDefault();
            onSelect(tabs[next].id);
            document.getElementById(`${tabPrefix}-${tabs[next].id}`)?.focus();
          }}
        >
          <tab.icon size={18} aria-hidden="true" />
          <span>{tab.label}</span>
        </button>
      ))}
    </div>
  );
}
