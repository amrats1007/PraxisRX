import { useMemo, useState, type ReactNode } from "react";
import { CalendarPlus, ClipboardPlus } from "lucide-react";
import { WithoutApplicationScope } from "../access/application-access";
import { Clinical } from "./clinical";
import { projectApplicationActor } from "../access/permissions";
import { ReceptionDesk } from "../reception/reception-desk";
import { ReceptionShell } from "../reception/reception-shell";
import type { Row } from "../shared/api";
import { AppContext, useApp } from "../shared/ui";
import { clinicianDeskSection, readWorkspaceLocation } from "../workspaces/workspace-model";
import "./combined-clinical.css";

// Each tab keeps the behaviour of the workspace it comes from and the clinic
// workspace's clinical application, whichever tab is shown, so neither
// remounts or loses its draft.
function TabContext({
  role,
  scope,
  children,
}: {
  role: "doctor" | "assistant";
  scope: string;
  children: ReactNode;
}) {
  const context = useApp();
  // Registering or selecting a patient at the desk must not replace the patient
  // under examination. Entering the room opens the examination explicitly.
  const [deskSelection, setDeskSelection] = useState<Row | null>(null);
  const value = useMemo(
    () => ({
      ...context,
      ...(role === "assistant"
        ? {
            workflowContext: deskSelection,
            updateWorkflowContext: setDeskSelection,
          }
        : {}),
      actor: projectApplicationActor(
        context.sessionActor ?? context.actor,
        context.actor?.applicationScopesConfigured ? scope : null,
      ),
      activeWorkspaceRole: role,
    }),
    [context, role, scope, deskSelection],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

/** The combined clinic workspace's clinical application: the reception desk
 * and the examination side by side as two tabs. */
export function CombinedClinical({
  clinic,
  hidden = false,
}: {
  clinic: Row;
  hidden?: boolean;
}) {
  const { lang, navigate, workspaceLocation } = useApp();
  const ar = lang === "ar";
  const location = workspaceLocation || readWorkspaceLocation();
  const desk = clinicianDeskSection(location);
  const tabs = [
    {
      id: "desk",
      target: "clinical?section=desk",
      label: ar ? "الحجز والتسجيل" : "Booking & Registration",
      Icon: CalendarPlus,
      selected: desk,
    },
    {
      id: "examination",
      target: "clinical",
      label: ar ? "الكشف" : "Examination",
      Icon: ClipboardPlus,
      selected: !desk,
    },
  ];
  return (
    <div className="combined-clinical" hidden={hidden}>
      <div
        className="combined-clinical-tabs"
        role="tablist"
        aria-label={ar ? "الكشف على المرضى" : "Clinical Workspace"}
      >
        {tabs.map(({ id, target, label, Icon, selected }, index) => (
          <button
            key={id}
            id={`combined-clinical-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`combined-clinical-panel-${id}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => !selected && navigate?.(target)}
            onKeyDown={(event) => {
              let next = index;
              if (event.key === "Home") next = 0;
              else if (event.key === "End") next = tabs.length - 1;
              else if (event.key === (ar ? "ArrowLeft" : "ArrowRight"))
                next = (index + 1) % tabs.length;
              else if (event.key === (ar ? "ArrowRight" : "ArrowLeft"))
                next = (index - 1 + tabs.length) % tabs.length;
              else return;
              event.preventDefault();
              if (next === index) return;
              const tab = tabs[next];
              document
                .getElementById(`combined-clinical-tab-${tab.id}`)
                ?.focus();
              navigate?.(tab.target);
            }}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div
        id="combined-clinical-panel-desk"
        role="tabpanel"
        aria-labelledby="combined-clinical-tab-desk"
        hidden={!desk}
      >
        <TabContext role="assistant" scope="clinic/clinical">
          <WithoutApplicationScope>
            <ReceptionShell>
              <ReceptionDesk clinic={clinic} />
            </ReceptionShell>
          </WithoutApplicationScope>
        </TabContext>
      </div>
      <div
        id="combined-clinical-panel-examination"
        role="tabpanel"
        aria-labelledby="combined-clinical-tab-examination"
        hidden={desk}
      >
        <TabContext role="doctor" scope="clinic/clinical">
          <Clinical clinic={clinic} />
        </TabContext>
      </div>
    </div>
  );
}
