import { useApp } from "./ui";
import { staffWorkspaceRole } from "./workspace-model";

// The displayed workspace never replaces the authenticated account's role or grants.
export function useActiveWorkspaceRole() {
  const { actor, activeWorkspaceRole } = useApp();
  return activeWorkspaceRole || staffWorkspaceRole(actor);
}
