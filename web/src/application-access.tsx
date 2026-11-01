import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { type Row } from "./api";
import { useApp, useResource } from "./ui";

import { applicationMutationPermissions, hasOperation } from "./permissions";
import {
  guardianFeatureAccess,
  type GuardianFeature,
} from "./guardian-permissions";

const guardianApplicationFeatures: Record<string, GuardianFeature[]> = {
  guardians: ["guardian-children"],
  patients: ["guardian-children"],
  appointments: ["guardian-appointments"],
  visits: ["guardian-appointments"],
  clinical: ["guardian-records"],
  results: ["guardian-records"],
  documents: ["guardian-documents"],
  payments: ["guardian-payments"],
  charges: ["guardian-payments"],
  refunds: ["guardian-payments"],
  chat: ["guardian-chat"],
  attachments: ["guardian-records", "guardian-payments", "guardian-chat"],
};

type ApplicationState = {
  id: string;
  nameAr: string;
  nameEn: string;
  closed: boolean;
  version: number;
  canClose: boolean;
  canOpen: boolean;
};
type ApplicationAccess = {
  states: Map<string, ApplicationState>;
  pending: boolean;
  error: string;
  refresh: () => void;
  staff: boolean;
};
const AccessContext = createContext<ApplicationAccess | null>(null);
const ScopeContext = createContext<string | null>(null);
const MutationContext = createContext(true);
const eventName = "praxisrx-applications-changed";
const storageKey = "praxisrx-application-access-refresh";
const readOnlyApplications = new Set([
  "collections",
  "report-visits",
  "report-queue",
  "report-finance",
  "report-clinical",
  "reports",
  "backup-export",
]);

export function ApplicationAccessProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { actor, epochs } = useApp();
  const staff = !!actor;
  const epoch = epochs["application-access"] || 0;
  const resource = useResource<ApplicationState[]>(
    actor ? `/${actor.portal}/application-access` : null,
  );
  const reload = useRef(resource.reload);
  reload.current = resource.reload;
  const [verifiedEpoch, setVerifiedEpoch] = useState<number | null>(null);
  useEffect(() => {
    if (resource.error) setVerifiedEpoch(null);
    else if (!resource.fetching && resource.data) setVerifiedEpoch(epoch);
  }, [resource.error, resource.fetching, resource.data, epoch]);
  const invalidate = useCallback(() => {
    setVerifiedEpoch(null);
    reload.current();
  }, []);
  // Routine focus checks retain confirmed state. Initial reads, failed checks
  // and known access changes still block writes until freshly confirmed.
  const pending =
    !!staff && resource.fetching && (!resource.data || verifiedEpoch !== epoch);
  useEffect(() => {
    if (!staff) return;
    const refresh = () => reload.current();
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const storage = (event: StorageEvent) => {
      if (event.key === storageKey) invalidate();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener(eventName, invalidate);
    window.addEventListener("praxisrx-application-closed", invalidate);
    window.addEventListener("storage", storage);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener(eventName, invalidate);
      window.removeEventListener("praxisrx-application-closed", invalidate);
      window.removeEventListener("storage", storage);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [staff, actor?.id, invalidate]);
  const context = useMemo(
    () => ({
      states: new Map(
        (Array.isArray(resource.data) ? resource.data : []).map((state) => [
          state.id,
          state,
        ]),
      ),
      pending,
      error: resource.error,
      refresh: invalidate,
      staff,
    }),
    [staff, resource.data, pending, resource.error, invalidate],
  );
  return (
    <AccessContext.Provider value={context}>{children}</AccessContext.Provider>
  );
}

export function useApplicationAccess(applicationId?: string | null) {
  const access = useContext(AccessContext);
  const scope = useContext(ScopeContext);
  const id = applicationId === undefined ? scope : applicationId;
  const state = id ? access?.states.get(id) : undefined;
  const mayMutate = useApplicationGate();
  const managed =
    !readOnlyApplications.has(id || "") &&
    !!id &&
    (applicationMutationPermissions[id]?.length > 0 || id === "documents");
  const required = managed && !!access?.staff;
  return {
    id,
    managed,
    state,
    pending: required && !!access?.pending,
    error: access?.error || "",
    canMutate: mayMutate(id),
    refresh: access?.refresh || (() => {}),
  };
}

export function useApplicationGate() {
  const access = useContext(AccessContext);
  const { actor } = useApp();
  const mutationAllowed = useContext(MutationContext);
  const latest = useRef({ access, actor, mutationAllowed });
  latest.current = { access, actor, mutationAllowed };
  return useCallback((id: string | null | undefined) => {
    const { access, actor, mutationAllowed } = latest.current;
    if (!mutationAllowed) return false;
    if (!id || !actor) return true;
    if (id === "chat" && hasOperation(actor, "chat.create")) {
      const state = access?.states.get(id);
      return (
        !access?.pending &&
        !access?.error &&
        (actor.portal === "guardian"
          ? !!state && !state.closed
          : !state || !state.closed)
      );
    }
    if (actor.portal === "guardian") {
      if (id === "profile") return true;
      if (
        !(guardianApplicationFeatures[id] || []).some((feature) =>
          guardianFeatureAccess(actor, feature),
        )
      )
        return false;
      const state = access?.states.get(id);
      return !!state && !state.closed && !access?.pending && !access?.error;
    }
    if (id === "backup-export" && actor.applicationLevels)
      return (
        (actor.applicationLevels[id] || 0) >= 1 &&
        !access?.pending &&
        !access?.error
      );
    if (id === "backup-export") id = "backups-local";
    if (actor.applicationLevels && (actor.applicationLevels[id] || 0) < 2)
      return false;
    if (readOnlyApplications.has(id)) return true;
    if (!(applicationMutationPermissions[id]?.length > 0 || id === "documents"))
      return false;
    const state = access?.states.get(id);
    if (actor.applicationLevels)
      return !access?.pending && !access?.error && (!state || !state.closed);
    return (
      !!state &&
      !state.closed &&
      !access?.pending &&
      !access?.error &&
      (applicationMutationPermissions[id] || []).some((permission) =>
        hasOperation(actor, permission),
      )
    );
  }, []);
}

export function useApplicationMutation(applicationId?: string | null) {
  return useApplicationAccess(applicationId).canMutate;
}
export function useApplicationMinimum(
  minimum: number,
  applicationId?: string | null,
) {
  const { actor } = useApp();
  const scope = useContext(ScopeContext);
  const id = applicationId === undefined ? scope : applicationId;
  const writable = useApplicationMutation(id);
  return (
    writable &&
    (actor?.portal === "guardian" ||
      !actor?.applicationLevels ||
      !id ||
      (id === "chat" && minimum <= 2 && hasOperation(actor, "chat.create")) ||
      (actor.applicationLevels[id] || 0) >= minimum)
  );
}
// Shared legacy route grants never confer an operation in a sibling application.
export function useApplicationOperation(
  permission: string,
  applicationId?: string | null,
) {
  const { actor } = useApp();
  const scope = useContext(ScopeContext);
  const id = applicationId === undefined ? scope : applicationId;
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
  return (
    writable &&
    ((id === "chat" && minimum <= 2 && hasOperation(actor, "chat.create")) ||
      (actor.applicationLevels[id] || 0) >= minimum)
  );
}
export function useApplicationOpen(applicationId: string) {
  const access = useApplicationAccess(applicationId);
  return (
    !!access.state && !access.state.closed && !access.pending && !access.error
  );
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

export function ApplicationBoundary({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return <ApplicationScope id={id}>{children}</ApplicationScope>;
}
export function ApplicationMutationBoundary({
  writable,
  children,
}: {
  writable: boolean;
  children: ReactNode;
}) {
  const parent = useContext(MutationContext);
  return (
    <MutationContext.Provider value={parent && writable}>
      {children}
    </MutationContext.Provider>
  );
}

export function commandApplication(stage: string): string | null {
  if (stage.startsWith("patient.")) return "patients";
  if (stage.startsWith("appointment.") || stage.startsWith("booking_request."))
    return "appointments";
  if (stage.startsWith("visit.intake")) return "intake";
  if (stage.startsWith("visit.")) return "visits";
  if (stage.startsWith("chat.")) return "chat";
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
  if (/\/application-access\//.test(path)) return null;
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
  if (
    /\/(?:guardians|guardian-accounts|bindings|child-requests)(\/|$)/.test(path)
  )
    return "guardians";
  if (/\/(?:appointments|booking-requests)(\/|$)/.test(path))
    return "appointments";
  if (/\/visits\/[^/]+\/observations/.test(path)) return "intake";
  if (/\/visits(\/|$)/.test(path)) return "visits";
  if (/\/(?:results|external-results)(\/|$)/.test(path)) return "results";
  if (/\/(?:attachments|blobs)(\/|$)/.test(path)) return "attachments";
  if (/\/(?:chat|threads|messages)(\/|$)/.test(path)) return "chat";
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
