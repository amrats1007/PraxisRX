import { useApp } from "../shared/ui";
import { staffWorkspaceRole } from "./workspace-model";

// The displayed workspace never replaces the authenticated account's role or grants.
export function useActiveWorkspaceRole() {
  const { actor, activeWorkspaceRole } = useApp();
  return activeWorkspaceRole || staffWorkspaceRole(actor);
}

// The displayed workspace, used for its application list. In the combined
// clinic workspace this is "clinician" while each page runs as doctor or
// reception.
export function useWorkspaceShellRole() {
  const { workspaceRole } = useApp();
  const active = useActiveWorkspaceRole();
  return workspaceRole === "clinician" ? workspaceRole : active;
}
