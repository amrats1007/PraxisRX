import { useState } from "react";
import type { Row } from "../shared/api";
import { ApplicationScope } from "../access/application-access";
import {
  PatientFileClinical,
  patientClinicalTabs,
} from "./patient-file-clinical";
import { PatientFileTabs } from "./patient-file-tabs";
import {
  ResourceLoadingBoundary,
  useResourceLoading,
} from "../shared/resource-loading-boundary";

export function PatientFileMedical({
  patientId,
  patient,
  tabs,
  active,
  onSelect,
}: {
  patientId: string;
  patient?: Row;
  tabs: ReturnType<typeof patientClinicalTabs>;
  active: string;
  onSelect: (tab: string) => void;
}) {
  const [displayed, setDisplayed] = useState(active);
  const [ready, setReady] = useState(false);
  const current = tabs.some((tab) => tab.id === displayed) ? displayed : active;
  const pending = current !== active;
  // Include the selected subsection's nested reads in the main tab transition.
  useResourceLoading(!ready || pending);
  return (
    <div className="file-workspace-layout" aria-busy={pending || undefined}>
      <PatientFileTabs
        medical
        tabs={tabs}
        active={current}
        onSelect={onSelect}
      />
      {(pending ? [current, active] : [current]).map((tab) => (
        <section
          key={tab}
          className={
            tab === current
              ? "file-medical-panel"
              : "file-medical-pending-panel"
          }
          role="tabpanel"
          id={`patient-medical-file-${tab}`}
          aria-labelledby={`patient-medical-tab-${tab}`}
          hidden={tab !== current}
          inert={tab !== current || undefined}
        >
          <ApplicationScope id={tab === "test" ? "results" : "clinical"}>
            <ResourceLoadingBoundary
              transitionKey={`${patientId}|${tab}`}
              showLoadingText={tab === current}
              onReady={() => {
                if (tab === active) {
                  setDisplayed(tab);
                  setReady(true);
                }
              }}
            >
              {/* Keep the current section until all nested reads have settled. */}
              <PatientFileClinical
                patientId={patientId}
                patient={patient}
                tab={tab}
              />
            </ResourceLoadingBoundary>
          </ApplicationScope>
        </section>
      ))}
    </div>
  );
}
