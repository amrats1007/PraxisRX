import { useMemo, type ReactNode } from "react";
import { CalendarPlus, ClipboardPlus } from "lucide-react";
import { WithoutApplicationScope } from "./application-access";
import { Clinical } from "./clinical";
import { projectApplicationActor } from "./permissions";
import { ReceptionDesk } from "./reception-desk";
import { ReceptionShell } from "./reception-shell";
import type { Row } from "./api";
import { AppContext, useApp } from "./ui";
import { clinicianDeskSection, readWorkspaceLocation } from "./workspace-model";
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
  const value = useMemo(
    () => ({
      ...context,
      actor: projectApplicationActor(
        context.sessionActor ?? context.actor,
        context.actor?.applicationScopesConfigured ? scope : null,
      ),
      activeWorkspaceRole: role,
    }),
    [context, role, scope],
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
        {tabs.map(({ id, target, label, Icon, selected }) => (
          <button
            key={id}
            id={`combined-clinical-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`combined-clinical-panel-${id}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => !selected && navigate?.(target)}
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
