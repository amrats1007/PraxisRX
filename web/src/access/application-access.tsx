import {
  createContext,
  useCallback,
  useContext,
  useRef,
  type ReactNode,
} from "react";
import type { Row } from "../shared/api";
import { useApp } from "../shared/ui";

import { applicationMutationPermissions, hasOperation } from "./permissions";
import {
  guardianFeatureAccess,
  type GuardianFeature,
} from "../guardian/guardian-permissions";

const guardianApplicationFeatures: Record<string, GuardianFeature[]> = {
  guardians: ["guardian-children"],
  patients: ["guardian-children"],
  appointments: ["guardian-appointments"],
  visits: ["guardian-appointments", "guardian-visits"],
  clinical: ["guardian-records"],
  results: ["guardian-records"],
  documents: ["guardian-documents"],
  payments: ["guardian-payments"],
  charges: ["guardian-payments"],
  refunds: ["guardian-payments"],
  attachments: ["guardian-records", "guardian-payments"],
};

const ScopeContext = createContext<string | null>(null);
const readOnlyApplications = new Set([
  "collections",
  "report-visits",
  "report-queue",
  "report-finance",
  "report-clinical",
  "reports",
  "backup-export",
]);

export function useApplicationGate() {
  const { actor } = useApp();
  const latest = useRef(actor);
  latest.current = actor;
  return useCallback((id: string | null | undefined) => {
    const actor = latest.current;
    if (!id || !actor) return true;
    if (actor.portal === "guardian")
      return (
        id === "profile" ||
        (guardianApplicationFeatures[id] || []).some((feature) =>
          guardianFeatureAccess(actor, feature),
        )
      );
    if (id === "backup-export" && actor.applicationLevels)
      return (actor.applicationLevels[id] || 0) >= 1;
    if (id === "backup-export") id = "backups-local";
    if (actor.applicationLevels && (actor.applicationLevels[id] || 0) < 2)
      return false;
    if (readOnlyApplications.has(id)) return true;
    if (!(applicationMutationPermissions[id]?.length > 0 || id === "documents"))
      return false;
    return (
      actor.applicationLevels != null ||
      (applicationMutationPermissions[id] || []).some((permission) =>
        hasOperation(actor, permission),
      )
    );
  }, []);
}

export function useApplicationID(applicationId?: string | null) {
  const scope = useContext(ScopeContext);
  return applicationId === undefined ? scope : applicationId;
}

export function useApplicationMutation(applicationId?: string | null) {
  const id = useApplicationID(applicationId);
  return useApplicationGate()(id);
}
export function useApplicationMinimum(
  minimum: number,
  applicationId?: string | null,
) {
  const { actor } = useApp();
  const id = useApplicationID(applicationId);
  const writable = useApplicationMutation(id);
  return (
    writable &&
    (actor?.portal === "guardian" ||
      !actor?.applicationLevels ||
      !id ||
      (actor.applicationLevels[id] || 0) >= minimum)
  );
}
// Shared legacy route grants never confer an operation in a sibling application.
export function useApplicationOperation(
  permission: string,
  applicationId?: string | null,
) {
  const { actor } = useApp();
  const id = useApplicationID(applicationId);
  const writable = useApplicationMutation(id);
  if (actor?.portal === "guardian") return writable;
  if (!actor?.applicationLevels || !id)
    return writable && hasOperation(actor, permission);
  const minimum = permission.endsWith(".delete")
    ? 5
    : permission.endsWith(".create")
      ? 2
      : permission.endsWith(".read")
        ? 1
        : 3;
  return writable && (actor.applicationLevels[id] || 0) >= minimum;
}
export function ApplicationScope({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return <ScopeContext.Provider value={id}>{children}</ScopeContext.Provider>;
}

// Pages that run outside any single application, such as the reception desk,
// clear an application inherited from an enclosing page.
export function WithoutApplicationScope({ children }: { children: ReactNode }) {
  return <ScopeContext.Provider value={null}>{children}</ScopeContext.Provider>;
}
export function ApplicationBoundary({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return <ApplicationScope id={id}>{children}</ApplicationScope>;
}
export function commandApplication(stage: string): string | null {
  if (stage.startsWith("patient.")) return "patients";
  if (stage.startsWith("appointment.") || stage.startsWith("booking_request."))
    return "appointments";
  if (stage.startsWith("visit.intake")) return "intake";
  if (stage.startsWith("visit.")) return "visits";
  if (stage.startsWith("result.") || stage.startsWith("external."))
    return "results";
  if (stage.startsWith("attachment.")) return "attachments";
  if (stage.startsWith("refund.")) return "refunds";
  if (stage.startsWith("payment.") || stage.startsWith("register."))
    return "payments";
  return null;
}

export function mutationApplication(path: string, body?: Row): string | null {
  if (/\/notification-settings(?:[/?]|$)/.test(path)) return "notifications";
  if (/\/reception\/(?:visits|appointments)\/[^/]+\/refunds$/.test(path))
    return "refunds";
  if (/\/records\/[^/]+\/print/.test(path)) return "documents";
  if (
    /\/patients(?:\/[^/]+)?\/(?:profile|clinical-profile|chronic|allerg)/.test(
      path,
    ) ||
    /\/(records|test-orders|prescriptions|vaccination-encounters)(\/|$)/.test(
      path,
    )
  )
    return "clinical";
  if (/\/(?:patients)(\/|$)/.test(path)) return "patients";
  if (/\/(?:guardians|guardian-accounts|bindings)(\/|$)/.test(path))
    return "guardians";
  if (/\/(?:appointments|booking-requests)(\/|$)/.test(path))
    return "appointments";
  if (/\/visits\/[^/]+\/observations/.test(path)) return "intake";
  if (/\/visits(\/|$)/.test(path)) return "visits";
  if (/\/(?:results|external-results)(\/|$)/.test(path)) return "results";
  if (/\/(?:attachments|blobs)(\/|$)/.test(path)) return "attachments";
  if (/\/refunds(\/|$)/.test(path)) return "refunds";
  if (/\/charges(\/|$)/.test(path)) return "charges";
  if (/\/(?:payments|register)(\/|$)/.test(path)) return "payments";
  if (/\/print-templates/.test(path)) return "print-templates";
  if (/\/policies/.test(path)) return "policies";
  if (/\/users/.test(path)) return "team";
  if (/\/(?:access-roles|system-roles)/.test(path)) return "roles";
  if (/\/backups\/r2/.test(path)) return "backups-cloud";
  if (/\/backups/.test(path)) return "backups-local";
  if (/\/settings\/vitals/.test(path)) return "vitals";
  if (/\/settings\/growthStandards(?:[/?]|$)/.test(path))
    return "growth-standards";
  if (/\/settings\/paymentMethods(?:[/?]|$)/.test(path))
    return "payment-methods";
  // Shared settings payloads are scoped by their application boundary; the
  // server derives every affected application from its saved-data comparison.
  void body;
  return null;
}
