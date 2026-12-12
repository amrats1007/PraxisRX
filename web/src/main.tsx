// Install shared stylesheets in cascade order before the page modules load.
import "virtual:praxisrx-stylesheets";
import { lazyPage } from "./shared/page-module-retry";
import { useStartupHandoff } from "./shared/startup-handoff";
import { confirmLeaveSettings, hasUnsavedSettings } from "./administration/unsaved-settings";
import { UnsavedSettingsDialog } from "./administration/unsaved-settings-dialog";
import { DraftRecovery } from "./drafts/draft-recovery";
import {
  hasClinicalDraftWork,
  hasReceptionDraftWork,
} from "./drafts/draft-recovery-content";
import {
  initialConnectivityStatus,
  updateConnectivityStatus,
  connectivityPresentation,
} from "./shared/connectivity-status";
import "./drafts/draft-recovery.css";
import { ActionButton } from "./shared/action-button";
import React, {
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  useTransition,
} from "react";
import { PageModuleLoading, PageModuleBoundary } from "./shared/page-module-boundary";
import { Toast } from "./shared/toast";
import { installValidationToasts } from "./shared/validation-toast";
import { useLive, Notifications } from "./shared/live";
import { createRoot } from "react-dom/client";
import { SystemTooltips } from "./shared/system-tooltips";
import { observePlaceholderAlignment } from "./shared/placeholder-alignment";
import {
  AlertCircle,
  Check,
  ChevronLeft,
  Download,
  LogOut,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  Wifi,
  WifiOff,
  Globe,
  ArrowLeftRight,
  UserRound,
  Stethoscope,
  UsersRound,
  HeartPulse,
  KeyRound,
} from "lucide-react";
import "./shared/fonts.css";
import {
  api,
  ApiError,
  backgroundRead,
  children as linkedChildren,
  setCSRF,
  setLanguage,
  setApplicationScope,
  type Actor,
  type Row,
} from "./shared/api";
import {
  clearSessionSnapshot,
  readSessionSnapshot,
  saveSessionSnapshot,
} from "./shared/session-snapshot";
import { clearMessageFileCache } from "./messages/message-file-cache";
import { dictionary, displayLocale, type Lang } from "./shared/i18n";
import { AppContext, State, day, useApp, useResource } from "./shared/ui";
import { ApplicationBoundary, ApplicationScope } from "./access/application-access";
import { Login, PasswordChange, PolicyAcknowledgement } from "./shared/auth";
import {
  PageHeading,
  PageHeadingScope,
  WorkspaceHeadingDate,
  workspacePageDescription,
} from "./shared/page-heading";
import { guardianPageDescription } from "./guardian/guardian-page-description";
import { SystemBrand } from "./shared/system-brand";
import { SystemHeader } from "./shared/system-header";
import { WorkspaceSwitcher } from "./workspaces/workspace-switcher";
import {
  getPWAInstallState,
  subscribePWAInstallState,
  takePWAInstallPrompt,
  registerPWAUpdates,
  type PWAUpdateState,
} from "./shared/pwa-install";
import Modal from "./shared/modal";
import { DataLoadingIndicator } from "./shared/data-loading-indicator";
import { version as systemVersion } from "../package.json";
import { Landing } from "./guardian/landing";
import { GuardianPortalUnavailable } from "./shared/portal-entry";
import { AdministrationHome } from "./administration/administration-home";
import { ReceptionShell } from "./reception/reception-shell";
import { RegistrationSourcesProvider } from "./registration/registration-sources";
import { PaymentMethodsProvider } from "./finance/payment-methods";
import { receptionAliases } from "./reception/reception-model";
import {
  sanitizeReceptionDrafts,
  type ReceptionDraft,
} from "./reception/reception-state";
import {
  activeWorkspaceRole,
  administratorWorkspaces,
  clinicianPageRole,
  type WorkRole,
  canUseAdministration,
  hasPermission,
  readWorkspaceLocation,
  resolveWorkspaceLocation,
  staffWorkspaceRole,
  workspaceNavigation,
  workspacePageTitle,
  workspacePath,
  workspaceTitle,
  workspaceApplicationScope,
  type WorkspaceLocation,
  type StaffWorkspaceRole,
} from "./workspaces/workspace-model";
import "./style.css";
import "./guardian/landing.css";
import "./workspaces/workspace-shell.css";
import "./guardian/family-workspace.css";
import { FamilyMenuClinic, FamilyMenuToday } from "./guardian/family-menu";
import "./shared/system-header.css";
import "./shared/design-system.css";
import "./patients/patient-directory.css";
import "./shared/system-theme.css";
import "./shared/page-heading.css";
import "./shared/system-messages.css";
import "./shared/placeholder-alignment.css";
import "./shared/empty-states.css";
import "./shared/scrollbars.css";
import "./shared/system-toggle.css";
import { useActiveWorkspaceRole } from "./workspaces/active-workspace";
import { useLineSeparators } from "./shared/line-separators";
import { projectApplicationActor } from "./access/permissions";
import { useDeviceClass } from "./shared/device-class";
import {
  TouchBackButton,
  TouchNavigation,
  adminTouchTabs,
  pinTouchItems,
  type TouchMoreAction,
} from "./touch/touch-shell";
import { installTouchTables } from "./touch/touch-tables";
import { MessagesNavBadge } from "./messages/messages-badge";
import { guardianFeatureAccess, guardianPageAccess } from "./guardian/guardian-permissions";
import { GuardianSelectionEmpty } from "./guardian/guardian-patient-context";

// Declare at module scope so navigation preserves component identities and drafts.
// First-run setup is shown once per installation, so it stays out of the
// initial bundle that every sign-in and page load pays for.
const Setup = lazyPage("clinic-setup", "Setup", () =>
  import("./clinic-settings/clinic-setup").then((m) => ({ default: m.Setup })),
);
const StaffHome = lazyPage("staff-home", "StaffHome", () =>
  import("./workspaces/staff-home").then((m) => ({ default: m.StaffHome })),
);
const ReceptionHome = lazyPage("reception-home", "ReceptionHome", () =>
  import("./reception/reception-home").then((m) => ({ default: m.ReceptionHome })),
);
const AccountProfile = lazyPage("account-profile", "AccountProfile", () =>
  import("./accounts/account-profile").then((m) => ({ default: m.AccountProfile })),
);
const Appointments = lazyPage("operations", "Appointments", () =>
  import("./shared/operations").then((m) => ({ default: m.Appointments })),
);
const GuardianBookingRequests = lazyPage(
  "guardian-booking-requests",
  "GuardianBookingRequests",
  () =>
    import("./guardian/guardian-booking-requests").then((m) => ({
      default: m.GuardianBookingRequests,
    })),
);
const Patients = lazyPage("operations", "Patients", () =>
  import("./shared/operations").then((m) => ({ default: m.Patients })),
);
const Queue = lazyPage("operations", "Queue", () =>
  import("./shared/operations").then((m) => ({ default: m.Queue })),
);
const PatientFile = lazyPage("patient-file", "PatientFile", () =>
  import("./patients/patient-file").then((m) => ({ default: m.PatientFile })),
);
const PatientMerge = lazyPage("patient-merge", "PatientMerge", () =>
  import("./patients/patient-merge").then((m) => ({ default: m.PatientMerge })),
);
const Clinical = lazyPage("clinical", "Clinical", () =>
  import("./clinical/clinical").then((m) => ({ default: m.Clinical })),
);
const CombinedClinical = lazyPage("combined-clinical", "CombinedClinical", () =>
  import("./clinical/combined-clinical").then((m) => ({ default: m.CombinedClinical })),
);
const Results = lazyPage("clinical", "Results", () =>
  import("./clinical/clinical").then((m) => ({ default: m.Results })),
);
const GuardianDocuments = lazyPage(
  "guardian-documents",
  "GuardianDocuments",
  () =>
    import("./guardian/guardian-documents").then((m) => ({
      default: m.GuardianDocuments,
    })),
);
const Finance = lazyPage("finance", "Finance", () =>
  import("./finance/finance").then((m) => ({ default: m.Finance })),
);
const Profile = lazyPage("communication", "Profile", () =>
  import("./messages/communication").then((m) => ({ default: m.Profile })),
);
const Reports = lazyPage("reports", "Reports", () =>
  import("./reports/reports").then((m) => ({ default: m.Reports })),
);
const GuardianVisits = lazyPage("guardian-visits", "GuardianVisits", () =>
  import("./guardian/guardian-visits").then((m) => ({ default: m.GuardianVisits })),
);
const GuardianChildren = lazyPage("guardian-children", "GuardianChildren", () =>
  import("./guardian/guardian-children").then((m) => ({ default: m.GuardianChildren })),
);
const Settings = lazyPage("settings", "Settings", () =>
  import("./administration/settings").then((m) => ({ default: m.Settings })),
);
const AdministrationApplication = lazyPage(
  "administration-application",
  "AdministrationApplication",
  () =>
    import("./administration/administration-application").then((m) => ({
      default: m.AdministrationApplication,
    })),
);
const ReceptionDesk = lazyPage("reception-desk", "ReceptionDesk", () =>
  import("./reception/reception-desk").then((m) => ({ default: m.ReceptionDesk })),
);
const ReceptionBookingRequests = lazyPage(
  "reception-booking-requests",
  "ReceptionBookingRequests",
  () =>
    import("./reception/reception-booking-requests").then((m) => ({
      default: m.ReceptionBookingRequests,
    })),
);
const ReceptionGuardianPortal = lazyPage(
  "reception-guardian-portal",
  "ReceptionGuardianPortal",
  () =>
    import("./reception/reception-guardian-portal").then((m) => ({
      default: m.ReceptionGuardianPortal,
    })),
);
const GuardianHome = lazyPage("guardian-home", "GuardianHome", () =>
  import("./guardian/guardian-home").then((m) => ({ default: m.GuardianHome })),
);
const Messages = lazyPage("messages", "Messages", () =>
  import("./messages/messages").then((m) => ({ default: m.Messages })),
);
// The header shows the account name written in the interface language and
// falls back to the other language only when that name is empty.
function actorDisplayName(actor: Pick<Actor, "name" | "nameEn">, lang: string) {
  const ar = actor.name?.trim() || "",
    en = actor.nameEn?.trim() || "";
  return lang === "ar" ? ar || en : en || ar;
}
function App() {
  const [pagePending, startPageTransition] = useTransition();
  const device = useDeviceClass();
  const [lang, setLang] = useState<Lang>(() =>
    localStorage.getItem("praxisrx-language") === "en" ? "en" : "ar",
  );
  const [dark, setDark] = useState(
    () => localStorage.getItem("praxisrx-theme") === "dark",
  );
  // Header preference saves run one after another so quick toggles reach the
  // account in the order they were made.
  const preferenceSaves = useRef(Promise.resolve());
  const [actor, setActor] = useState<Actor | null>(null);
  const [policiesAcknowledged, setPoliciesAcknowledged] = useState(true);
  const [clinic, setClinic] = useState<Row>({});
  const [setup, setSetup] = useState(false);
  const [development, setDevelopment] = useState(false);
  const [loading, setLoading] = useState(true);
  const [bootstrapped, setBootstrapped] = useState(false);
  useStartupHandoff(bootstrapped);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [connectivity, setConnectivity] = useState(() =>
    initialConnectivityStatus(navigator.onLine),
  );
  const connection = connectivityPresentation(connectivity, lang);
  const online = connection.canSave;
  const [pwaUpdate, setPWAUpdate] = useState<
    PWAUpdateState & { dismissed?: boolean }
  >({
    phase: "unknown",
  });
  const [refresh, setRefresh] = useState(0);
  const [accessRevision, setAccessRevision] = useState(0);
  const [epochs, setEpochs] = useState<Record<string, number>>({});
  const [clinicalContext, setClinicalContext] = useState<Row | null>(null);
  const [workflowContext, setWorkflowContext] = useState<Row | null>(null);
  // Bumped whenever patient selection is reset on the way into the patient
  // file. A Back press can cancel a pending page transition, which would
  // otherwise leave the patient file mounted with its previous patient.
  const [patientFileReset, setPatientFileReset] = useState(0);
  const historyContexts = useRef(new Map<string, Row | null>());
  // Browser history keeps only an opaque token; patient context stays in memory.
  const rememberContext = (selected: Row | null) => {
    const token =
      typeof history.state?.praxisrxEntry === "string"
        ? history.state.praxisrxEntry
        : crypto.randomUUID();
    historyContexts.current.set(token, selected);
    historyEntry.current = token;
    if (history.state?.praxisrxEntry !== token)
      history.replaceState(
        {
          ...history.state,
          praxisrxEntry: token,
          praxisrxIndex: Number(history.state?.praxisrxIndex) || 0,
        },
        "",
      );
  };
  const updateWorkflowContext = (selected: Row | null) => {
    setWorkflowContext(selected);
    rememberContext(selected);
  };
  const pushLocation = (
    next: WorkspaceLocation,
    selected = workflowContext,
    // A screen opened from another screen (not a tab or home): touch screens
    // offer Back on it, like a pushed screen in an app.
    opened = true,
  ) => {
    setApplicationScope(workspaceApplicationScope(actor, next));
    rememberContext(workflowContext);
    const token = crypto.randomUUID();
    historyContexts.current.set(token, selected);
    historyEntry.current = token;
    historyIndex.current += 1;
    history.pushState(
      {
        praxisrxEntry: token,
        praxisrxIndex: historyIndex.current,
        praxisrxOpened: opened,
      },
      "",
      workspacePath(next),
    );
  };
  const [view, setView] = useState<WorkspaceLocation>(readWorkspaceLocation);
  const viewLocation = useRef(view);
  viewLocation.current = view;
  const historyNavigation = useRef(false);
  const historyIndex = useRef(Number(history.state?.praxisrxIndex) || 0);
  const historyEntry = useRef<string | null>(
    history.state?.praxisrxEntry || null,
  );
  const restoringHistory = useRef<number | null>(null);
  const operationalLocation = useRef<WorkspaceLocation>({
    surface: "work",
    page: "dashboard",
  });
  const drafts = useRef<Record<string, import("./shared/ui").ClinicalDraft>>({});
  const receptionDrafts = useRef<Record<string, ReceptionDraft>>({});
  const [receptionAccessPending, setReceptionAccessPending] = useState(false);
  useEffect(() => {
    const protectDrafts = (event: BeforeUnloadEvent) => {
      if (hasUnsavedSettings()) {
        event.preventDefault();
        event.returnValue = "";
        return;
      }
      const dirty = Object.values(drafts.current).some(hasClinicalDraftWork);
      if (
        dirty ||
        Object.values(receptionDrafts.current).some(hasReceptionDraftWork)
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", protectDrafts);
    return () => window.removeEventListener("beforeunload", protectDrafts);
  }, []);
  const [toast, setToast] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const [installState, setInstallState] = useState(getPWAInstallState);
  const installed = installState.installed;
  const [installBusy, setInstallBusy] = useState(false);
  const [installHelp, setInstallHelp] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const path = window.location.pathname.split("/").filter(Boolean);
  const portal =
    path[0] === "staff" ? "staff" : path[0] === "guardian" ? "guardian" : null;
  const location = actor ? resolveWorkspaceLocation(actor, view) : view;
  const workRole = activeWorkspaceRole(actor, location);
  // In the combined clinic workspace each page runs as the workspace it
  // comes from, so existing doctor and reception pages keep their behaviour.
  const clinician = workRole === "clinician";
  const pageRole = clinician ? clinicianPageRole(location) : workRole;
  const page = location.page;
  const administrative = location.surface === "admin";
  const reception =
    actor?.portal === "staff" && pageRole === "assistant" && !administrative;
  const doctor =
    actor?.portal === "staff" && pageRole === "doctor" && !administrative;
  const applicationScope = workspaceApplicationScope(actor, location, workRole);
  // Render sets the transport context before children can start resource reads.
  setApplicationScope(applicationScope);
  const pageActor = projectApplicationActor(actor, applicationScope);
  const t = (key: string) => (dictionary[lang] as Row)[key] || key;
  const notify = (message: string, isError = false) =>
    setToast({ message, error: isError });
  const acceptAuth = (result: any) => {
    setToast(null);
    if (actor && actor.id !== result.actor.id) {
      drafts.current = {};
      receptionDrafts.current = {};
      setClinicalContext(null);
      setWorkflowContext(null);
      historyContexts.current.clear();
      operationalLocation.current = { surface: "work", page: "dashboard" };
    }
    if (actor?.id === result.actor.id)
      sanitizeReceptionDrafts(receptionDrafts, result.actor);
    // Saved display preferences belong to the account and win over the last
    // browser default, so the workspace opens in the person's chosen setup.
    if (result.actor.language === "ar" || result.actor.language === "en")
      setLang(result.actor.language);
    if (result.actor.theme === "light" || result.actor.theme === "dark")
      setDark(result.actor.theme === "dark");
    setReceptionAccessPending(false);
    setCSRF(result.csrf);
    setActor(result.actor);
    setPoliciesAcknowledged(result.policiesAcknowledged ?? true);
    setSetup(false);
  };
  const signOutLocal = () => {
    clearSessionSnapshot(actor?.portal);
    clearMessageFileCache();
    setActor(null);
    setProfileOpen(false);
    setCSRF("");
    setClinicalContext(null);
    setWorkflowContext(null);
    historyContexts.current.clear();
    history.replaceState(null, "");
    operationalLocation.current = { surface: "work", page: "dashboard" };
    setView({
      surface: actor?.portal === "guardian" ? "guardian" : "work",
      page: actor?.portal === "guardian" ? "home" : "dashboard",
    });
    drafts.current = {};
    receptionDrafts.current = {};
    setReceptionAccessPending(false);
  };
  useEffect(() => {
    if (actor) saveSessionSnapshot(actor, policiesAcknowledged);
  }, [actor, policiesAcknowledged]);
  const live = useLive(
    actor?.portal === "guardian" && !policiesAcknowledged ? null : actor,
    online,
    (scopes) =>
      setEpochs((previous) => {
        const next = { ...previous };
        for (const scope of scopes) next[scope] = (next[scope] || 0) + 1;
        return next;
      }),
    setClinicalContext,
    signOutLocal,
    acceptAuth,
    () => {
      setAccessRevision((value) => value + 1);
      if (actor?.portal === "staff" && pageRole === "assistant") {
        setReceptionAccessPending(true);
        return;
      }
      drafts.current = {};
      setClinicalContext(null);
      setWorkflowContext(null);
      historyContexts.current.clear();
    },
    doctor,
  );
  const liveLabel =
    lang === "ar"
      ? live
        ? "التحديث المباشر متصل"
        : "إعادة اتصال التحديث المباشر"
      : live
        ? "Live Updates Connected"
        : "Reconnecting Live Updates";
  useEffect(() => {
    const unauthorized = (event: Event) => {
      if (actor && (event as CustomEvent).detail?.portal === actor.portal)
        signOutLocal();
    };
    window.addEventListener("praxisrx-unauthorized", unauthorized);
    return () =>
      window.removeEventListener("praxisrx-unauthorized", unauthorized);
  }, [actor?.id, actor?.portal]);
  useEffect(() => {
    const unavailable = () => {
      setClinic((current) => ({ ...current, guardianPortalEnabled: false }));
      if (actor?.portal === "guardian") signOutLocal();
    };
    window.addEventListener("praxisrx-guardian-portal-disabled", unavailable);
    return () =>
      window.removeEventListener(
        "praxisrx-guardian-portal-disabled",
        unavailable,
      );
  }, [actor?.id, actor?.portal]);
  useEffect(() => {
    const required = () => {
      if (actor?.portal === "guardian") {
        setPoliciesAcknowledged(false);
        if (policiesAcknowledged) {
          setAccessRevision((value) => value + 1);
          drafts.current = {};
        }
      }
    };
    window.addEventListener("praxisrx-policies-required", required);
    return () =>
      window.removeEventListener("praxisrx-policies-required", required);
  }, [actor?.id, actor?.portal, policiesAcknowledged]);
  useEffect(() => {
    setLanguage(lang);
    localStorage.setItem("praxisrx-language", lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);
  useEffect(() => {
    localStorage.setItem("praxisrx-theme", dark ? "dark" : "light");
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  useEffect(
    () =>
      installValidationToasts((message) => setToast({ message, error: true })),
    [],
  );
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const checkServer = () => {
      void backgroundRead("/setup").catch(() => {});
    };
    const update = () => {
      const browserOnline = navigator.onLine;
      setConnectivity((current) =>
        updateConnectivityStatus(current, {
          type: "browser-link",
          online: browserOnline,
        }),
      );
      if (browserOnline) checkServer();
    };
    const host = (e: Event) => {
      const reachable = (e as CustomEvent).detail;
      if (typeof reachable === "boolean")
        setConnectivity((current) =>
          updateConnectivityStatus(current, {
            type: "server",
            status: reachable ? "reachable" : "unreachable",
            observedAt: Date.now(),
          }),
        );
    };
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    window.addEventListener("praxisrx-connection", host);
    const reconnect = setInterval(checkServer, 15000);
    let stopObserving = () => {};
    if ("serviceWorker" in navigator && import.meta.env.PROD)
      stopObserving = registerPWAUpdates(navigator.serviceWorker, (next) =>
        setPWAUpdate((current) =>
          current.phase === next.phase ? current : next,
        ),
      );
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.removeEventListener("praxisrx-connection", host);
      clearInterval(reconnect);
      stopObserving();
    };
  }, []);
  useEffect(
    () =>
      subscribePWAInstallState((state) => {
        setInstallState(state);
        if (state.available || state.installed) setInstallHelp(false);
      }),
    [],
  );
  async function boot() {
    setLoading(true);
    setError("");
    setErrorCode("");
    try {
      const status = await api("/setup");
      setSetup(status.required);
      setDevelopment(status.development);
      if (!status.required) {
        const data = await api("/public/clinic");
        setClinic({
          ...data.clinic,
          schedule: data.schedule,
          visitTypes: data.visitTypes,
          staffOrigin: data.staffOrigin,
          guardianOrigin: data.guardianOrigin,
          guardianPortalEnabled: data.guardianPortalEnabled === true,
          guardianMessagesEnabled: data.guardianMessagesEnabled !== false,
          policies: data.policies,
        });
        if (
          portal &&
          (portal !== "guardian" || data.guardianPortalEnabled === true)
        ) {
          try {
            acceptAuth(await api("/" + portal + "/auth/me"));
          } catch (e) {
            if (!["unauthorized", "unauthenticated"].includes((e as any).code))
              throw e;
            // A workspace reopened during an outage ends once the server
            // reports that its session is gone.
            clearSessionSnapshot(portal);
            setActor(null);
          }
        }
      }
    } catch (e) {
      setError((e as Error).message);
      setErrorCode(e instanceof ApiError ? e.code || "" : "");
      // A signed-in tab reloaded while the clinic server is unreachable keeps
      // its workspace layout; the outage shows inside it and the session is
      // confirmed again on reconnect.
      if (portal && e instanceof ApiError && e.code === "disconnected") {
        const snapshot = readSessionSnapshot(portal);
        if (snapshot) {
          setActor(snapshot.actor);
          setPoliciesAcknowledged(snapshot.policiesAcknowledged);
        }
      }
    } finally {
      setLoading(false);
      setBootstrapped(true);
    }
  }
  useEffect(() => {
    boot();
  }, []);
  // A start that failed while the clinic server was away resumes by itself.
  // Only a real outage counts: the first server reply moves reachability from
  // "unknown" to "reachable", which is not a reconnect, so an error answered by
  // a reachable server (e.g. 503) keeps its Retry screen.
  const wasAway = useRef(false);
  useEffect(() => {
    if (!online) {
      if (connectivity.server === "unreachable" || !connectivity.browserOnline)
        wasAway.current = true;
      return;
    }
    const reconnected = wasAway.current;
    wasAway.current = false;
    if (reconnected && error && !loading) boot();
  }, [online, connectivity.server, connectivity.browserOnline]);
  useEffect(() => {
    let disposed = false;
    let deciding = false;
    let pendingPop: {
      state: any;
      index: number;
      location: WorkspaceLocation;
    } | null = null;
    const pop = async (event: PopStateEvent) => {
      const index = Number(event.state?.praxisrxIndex) || 0;
      if (restoringHistory.current === index) {
        restoringHistory.current = null;
        return;
      }
      restoringHistory.current = null;
      pendingPop = {
        state: event.state,
        index,
        location: readWorkspaceLocation(),
      };
      // Back/Forward can fire again while the application dialog is open.
      // Make one decision for the latest target, with its URL and state together.
      if (deciding) return;
      deciding = true;
      const originEntry = historyEntry.current;
      const leave = await confirmLeaveSettings(document.documentElement.lang);
      const target = pendingPop!;
      pendingPop = null;
      deciding = false;
      if (disposed) {
        historyIndex.current = Number(history.state?.praxisrxIndex) || 0;
        return;
      }
      const nextIndex = target.index;
      if (!leave) {
        const distance = historyIndex.current - nextIndex;
        if (distance) {
          restoringHistory.current = historyIndex.current;
          history.go(distance);
        } else if (
          !originEntry ||
          target.state?.praxisrxEntry !== originEntry
        ) {
          // Entries from an older client have no index. Keep the form mounted
          // rather than reloading through history.go(0).
          const token = crypto.randomUUID();
          historyEntry.current = token;
          history.pushState(
            {
              praxisrxEntry: token,
              praxisrxIndex: historyIndex.current,
            },
            "",
            workspacePath(viewLocation.current),
          );
        }
        return;
      }
      historyIndex.current = nextIndex;
      historyEntry.current = target.state?.praxisrxEntry || null;
      historyNavigation.current = true;
      const requested = target.location;
      const next = actor
        ? resolveWorkspaceLocation(actor, requested)
        : requested;
      setApplicationScope(workspaceApplicationScope(actor, next));
      const selected =
        ["patient-file", "patient-merge"].includes(next.page) ||
        (["doctor", "clinician"].includes(activeWorkspaceRole(actor, next)) &&
          next.page === "clinical")
          ? null
          : historyContexts.current.get(target.state?.praxisrxEntry) || null;
      setWorkflowContext(selected);
      if (next.page === "clinical") setClinicalContext(selected);
      if (next.page === "patient-file")
        setPatientFileReset((value) => value + 1);
      setProfileOpen(target.state?.praxisrxProfile === true);
      setView(next);
    };
    window.addEventListener("popstate", pop);
    return () => {
      disposed = true;
      window.removeEventListener("popstate", pop);
    };
  }, [actor]);
  const nav = workspaceNavigation(actor, location.surface, workRole);
  // Guardians reach their profile from the header and documents/finance from
  // each patient's card on home, so the menu leaves those pages out.
  const menuNav =
    actor?.portal === "guardian"
      ? nav.filter(
          (item) => !["documents", "finance", "profile"].includes(item.id),
        )
      : nav;
  const active = page;
  const titleForPage = (id: string) =>
    workspacePageTitle(id, lang, t, location.surface);
  const pageTitle = titleForPage(active);
  const policyReviewRequired =
    !profileOpen && actor?.portal === "guardian" && !policiesAcknowledged;
  const displayedPageTitle = actor?.mustChangePassword
    ? t("changePassword")
    : policyReviewRequired
      ? lang === "ar"
        ? "مراجعة سياسات العيادة الحالية"
        : "Review Current Clinic Policies"
      : pageTitle;
  const PageIcon = actor?.mustChangePassword
    ? KeyRound
    : policyReviewRequired
      ? ShieldCheck
      : nav.find((item) => item.id === active)?.icon;
  // Reception and doctor applications name the open page in the header
  // instead of a page banner; home and the account page keep their heading.
  const applicationInHeader =
    (reception || doctor) &&
    !profileOpen &&
    active !== "dashboard" &&
    !actor?.mustChangePassword &&
    !policyReviewRequired;
  // The combined clinic workspace keeps its clinical page (both tabs) mounted
  // the same way, whichever tab is shown.
  const retainClinicalWorkspace =
    (doctor || (clinician && !administrative)) &&
    !actor?.mustChangePassword &&
    ["clinical", "records"].includes(active);
  const ownsPageHeading =
    !actor?.mustChangePassword &&
    !policyReviewRequired &&
    (profileOpen ||
      (actor?.portal === "guardian" && active === "profile") ||
      (actor?.portal === "staff" && active === "dashboard") ||
      ((doctor || (clinician && !administrative)) &&
        ["clinical", "records"].includes(active)) ||
      (administrative && active !== "administration"));
  const surfaceTitle = workspaceTitle(actor, location.surface, lang, workRole);
  // Touch screens: a screen opened from another one (not a tab or home) gets
  // Back in the app bar. Read on each render; every navigation re-renders.
  const touchCanGoBack =
    device !== "desktop" &&
    !!actor &&
    !actor.mustChangePassword &&
    !policyReviewRequired &&
    history.state?.praxisrxOpened === true &&
    (Number(history.state?.praxisrxIndex) || 0) > 0;
  useEffect(() => {
    const fromHistory = historyNavigation.current;
    historyNavigation.current = false;
    const frame = requestAnimationFrame(() => {
      const tabFocused =
        clinician &&
        location.page === "clinical" &&
        document.activeElement?.closest(".combined-clinical-tabs");
      if (!tabFocused)
        document
          .querySelector<HTMLElement>("main.workspace-main")
          ?.focus({ preventScroll: true });
      if (!fromHistory)
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [
    clinician,
    location.surface,
    location.page,
    location.section,
    location.workspace,
  ]);
  // Phones show data tables as labelled cards; on phones and tablets choosing
  // a list row brings its details (below the list) into view.
  useEffect(() => {
    if (device === "desktop" || !actor) return;
    return installTouchTables(device === "phone");
  }, [device, actor?.id]);
  // Touch screens: each new page eases in, like a screen in an app.
  useEffect(() => {
    if (device === "desktop") return;
    const main = document.querySelector<HTMLElement>("main.workspace-main");
    if (!main) return;
    main.removeAttribute("data-touch-enter");
    if (
      location.surface === "guardian" &&
      ["home", "appointments", "records"].includes(location.page) &&
      !profileOpen
    )
      return;
    void main.offsetWidth;
    main.setAttribute("data-touch-enter", "");
    const done = () => main.removeAttribute("data-touch-enter");
    main.addEventListener("animationend", done, { once: true });
    return () => main.removeEventListener("animationend", done);
  }, [
    device,
    location.surface,
    location.page,
    location.workspace,
    profileOpen,
  ]);
  useEffect(() => {
    if (!actor) return;
    if (!historyContexts.current.has(history.state?.praxisrxEntry))
      rememberContext(workflowContext);
    const canonical = workspacePath(location);
    if (window.location.pathname + window.location.search !== canonical)
      history.replaceState(history.state, "", canonical);
    if (
      view.surface !== location.surface ||
      view.page !== location.page ||
      view.section !== location.section ||
      view.workspace !== location.workspace
    )
      setView(location);
    if (location.surface === "work") operationalLocation.current = location;
  }, [
    actor?.id,
    actor?.permissions.join("|"),
    actor?.workspaceRole,
    location.surface,
    location.page,
    location.section,
    location.workspace,
  ]);
  const navigate = async (
    id: string,
    selected?: Row,
    options?: { root?: boolean },
  ) => {
    if (!actor) return;
    const [destination, query = ""] = id.split("?");
    const next = resolveWorkspaceLocation(actor, {
      surface: location.surface,
      workspace: location.workspace,
      page: destination,
      section: new URLSearchParams(query).get("section") || undefined,
    });
    if (
      next.page !== destination &&
      !(reception && receptionAliases[destination]?.page === next.page)
    )
      return;
    if (!(await confirmLeaveSettings(lang))) return;
    // Switching tabs of the combined clinical page keeps the open patient.
    const resetPatientSelection =
      ["patient-file", "patient-merge"].includes(next.page) ||
      (doctor && !clinician && destination === "clinical") ||
      (clinician && destination === "clinical" && page !== "clinical");
    const nextContext =
      selected || (resetPatientSelection ? null : workflowContext);
    const openPage = () => {
      if (selected || resetPatientSelection) {
        setWorkflowContext(nextContext);
        if (destination === "clinical") setClinicalContext(nextContext);
        if (next.page === "patient-file")
          setPatientFileReset((value) => value + 1);
      }
      setView(next);
      setMobile(false);
    };
    // Both clinic tabs are already mounted. Keep their tab bar interactive
    // while switching between them so keyboard focus can move with selection.
    const switchingClinicalTabs =
      clinician &&
      page === "clinical" &&
      next.page === "clinical" &&
      next.section !== location.section &&
      !selected;
    if (actor.portal === "guardian" || switchingClinicalTabs) openPage();
    else startPageTransition(openPage);
    pushLocation(next, nextContext, !options?.root);
  };
  /** Recovered work opens on the first page this actor can reach. */
  const openRecoveredWork = (pages: string[], selected?: Row) => {
    if (!actor) return;
    const page = pages.find((destination) => {
      const next = resolveWorkspaceLocation(actor, {
        surface: location.surface,
        workspace: location.workspace,
        page: destination,
      });
      return (
        next.page === destination ||
        (reception && receptionAliases[destination]?.page === next.page)
      );
    });
    if (page) void navigate(page, selected);
  };
  const switchWorkspace = async (target?: StaffWorkspaceRole) => {
    if (!actor || !(await confirmLeaveSettings(lang))) return;
    const administrator = staffWorkspaceRole(actor) === "admin";
    if (
      administrator &&
      target !== "admin" &&
      (!target || !administratorWorkspaces(actor).includes(target))
    )
      return;
    if (!administrator && !canUseAdministration(actor)) return;
    const next = resolveWorkspaceLocation(
      actor,
      administrator
        ? target === "admin"
          ? { surface: "admin", page: "administration" }
          : {
              surface: "work",
              page: "dashboard",
              workspace: target as WorkRole,
            }
        : administrative
          ? operationalLocation.current
          : { surface: "admin", page: "administration" },
    );
    const resetPatientSelection =
      administrator ||
      ["patient-file", "patient-merge"].includes(next.page) ||
      (["doctor", "clinician"].includes(activeWorkspaceRole(actor, next)) &&
        next.page === "clinical");
    // Workspace homes are already in the shell. Commit the role/scope change
    // immediately; defer only first application loads inside that workspace.
    if (resetPatientSelection) {
      setWorkflowContext(null);
      setClinicalContext(null);
    }
    setView(next);
    pushLocation(next, resetPatientSelection ? null : workflowContext);
    setMobile(false);
    setProfileOpen(false);
  };
  async function logout() {
    if (!(await confirmLeaveSettings(lang))) return;
    try {
      await api("/" + actor!.portal + "/auth/logout", "POST", {});
      signOutLocal();
      setRefresh((x) => x + 1);
    } catch (e) {
      notify((e as Error).message, true);
    }
  }
  // Saved display preferences belong to the account. The running workspace
  // applies them once the account has stored them.
  const applyPreferences = (value: {
    language?: Lang;
    theme?: "light" | "dark";
  }) => {
    if (value.language) setLang(value.language);
    if (value.theme) setDark(value.theme === "dark");
  };
  // The header toggles change the same account preference as the profile, so
  // a signed-in change is saved to the account instead of only this browser.
  const changeDisplayPreference = (value: {
    language?: Lang;
    theme?: "light" | "dark";
  }) => {
    applyPreferences(value);
    if (!actor || actor.mustChangePassword) return;
    const ar = (value.language ?? lang) === "ar";
    if (!online) {
      notify(
        ar
          ? "تم تغيير العرض على هذا الجهاز فقط. تعذر حفظه في الحساب بدون اتصال بالخادم."
          : "Display changed on this device only. It could not be saved to the account without the clinic server.",
        true,
      );
      return;
    }
    const path =
      (actor.portal === "guardian"
        ? "/guardian/profile"
        : "/staff/auth/profile") + "/preferences";
    preferenceSaves.current = preferenceSaves.current
      .then(() => api(path, "PUT", value))
      .then(
        () => {},
        (cause) =>
          notify(
            cause instanceof Error && cause.message
              ? cause.message
              : ar
                ? "تعذر حفظ تفضيلات العرض في الحساب."
                : "Could not save display preferences to the account.",
            true,
          ),
      );
  };
  const context = {
    lang,
    theme: dark ? ("dark" as const) : ("light" as const),
    applyPreferences,
    t,
    actor: pageActor,
    // The signed-in account before page projection; the combined clinical page
    // projects it separately for each of its tabs.
    sessionActor: actor,
    applicationScope,
    activeWorkspaceRole: pageRole,
    workspaceRole: workRole,
    // Match presentation to the committed view while a destination suspends.
    workspaceLocation: location,
    online,
    refresh,
    epochs,
    accessRevision,
    clinicalContext,
    workflowContext,
    navigate,
    updateWorkflowContext,
    drafts,
    receptionDrafts,
    receptionAccessPending,
    notify,
    changed: () => setRefresh((x) => x + 1),
  };
  const installControl = (
    <div className="preference-controls">
      <button
        type="button"
        className="preference-icon"
        data-tooltip={
          installed
            ? lang === "ar"
              ? "التطبيق مثبت"
              : "App Installed"
            : t("install")
        }
        aria-label={
          installed
            ? lang === "ar"
              ? "التطبيق مثبت"
              : "App Installed"
            : t("install")
        }
        aria-busy={installBusy}
        disabled={installed || installBusy}
        onClick={async (event) => {
          event.currentTarget.focus();
          const prompt = takePWAInstallPrompt();
          if (!prompt) {
            setInstallHelp(true);
            return;
          }
          setInstallBusy(true);
          try {
            await prompt.prompt();
            await prompt.userChoice;
          } catch {
            setInstallHelp(true);
          } finally {
            setInstallBusy(false);
          }
        }}
      >
        <Download size={20} aria-hidden="true" />
      </button>
    </div>
  );
  const controls = (
    <div className="preference-controls">
      <button
        type="button"
        className="preference-icon"
        data-tooltip={t("language")}
        aria-label={t("language")}
        aria-description={
          lang === "ar" ? "Switch to English" : "التبديل إلى العربية"
        }
        onClick={() =>
          changeDisplayPreference({ language: lang === "ar" ? "en" : "ar" })
        }
      >
        <Globe size={20} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="preference-icon"
        data-tooltip={t("theme")}
        aria-label={t("theme")}
        aria-pressed={dark}
        onClick={() =>
          changeDisplayPreference({ theme: dark ? "light" : "dark" })
        }
      >
        {dark ? (
          <Sun size={20} aria-hidden="true" />
        ) : (
          <Moon size={20} aria-hidden="true" />
        )}
      </button>
    </div>
  );
  const SurfaceIcon = administrative
    ? ShieldCheck
    : actor?.portal === "guardian"
      ? HeartPulse
      : workRole === "doctor" || clinician
        ? Stethoscope
        : UsersRound;
  const header = (
    <SystemHeader
      dark={dark}
      clinic={actor ? clinic : undefined}
      lang={lang}
      surface={actor ? location.surface : "public"}
      reception={reception}
      doctor={doctor}
      homeLabel={
        lang === "ar"
          ? administrative
            ? "رئيسية الإدارة"
            : "الصفحة الرئيسية لمساحة العمل"
          : administrative
            ? "Administration Home"
            : "Workspace Home"
      }
      onHome={
        actor
          ? () => {
              setProfileOpen(false);
              navigate(
                administrative
                  ? "administration"
                  : actor.portal === "guardian"
                    ? "home"
                    : reception
                      ? resolveWorkspaceLocation(actor, {
                          surface: "work",
                          workspace: location.workspace,
                          page: "dashboard",
                        }).page
                      : "dashboard",
                undefined,
                { root: true },
              );
            }
          : undefined
      }
      marker={
        actor && (
          <>
            <SurfaceIcon size={20} aria-hidden="true" />
            {surfaceTitle}
          </>
        )
      }
      application={
        actor && applicationInHeader ? displayedPageTitle : undefined
      }
      workspaceSwitch={
        actor && staffWorkspaceRole(actor) === "admin" ? (
          <WorkspaceSwitcher
            key={administrative ? "admin" : workRole}
            lang={lang}
            onSelect={switchWorkspace}
            options={(
              [
                "admin",
                ...administratorWorkspaces(actor),
              ] as StaffWorkspaceRole[]
            )
              .filter(
                (target) => target !== (administrative ? "admin" : workRole),
              )
              .map((target) => ({
                target,
                title: workspaceTitle(
                  actor,
                  target === "admin" ? "admin" : "work",
                  lang,
                  target,
                ),
                label:
                  lang === "ar"
                    ? "فتح " +
                      workspaceTitle(
                        actor,
                        target === "admin" ? "admin" : "work",
                        lang,
                        target,
                      )
                    : `Open ${target === "admin" ? "administration" : target === "doctor" ? "doctor" : target === "clinician" ? "clinic" : "reception"} workspace`,
              }))}
          />
        ) : (
          actor &&
          canUseAdministration(actor) &&
          staffWorkspaceRole(actor) !== "admin" && (
            <button
              className="workspace-switch"
              onClick={() => switchWorkspace()}
              data-tooltip={
                lang === "ar"
                  ? administrative
                    ? "العودة إلى مساحة عملي"
                    : "فتح مساحة الإدارة"
                  : administrative
                    ? "Return to My Workspace"
                    : "Open Administration Workspace"
              }
              aria-label={
                lang === "ar"
                  ? administrative
                    ? "العودة إلى مساحة عملي"
                    : "فتح مساحة الإدارة"
                  : administrative
                    ? "Return to My Workspace"
                    : "Open Administration Workspace"
              }
            >
              <ArrowLeftRight size={21} aria-hidden="true" />
              <span>
                {lang === "ar"
                  ? administrative
                    ? "العودة إلى مساحة العمل"
                    : "مساحة الإدارة"
                  : administrative
                    ? "Return to My Workspace"
                    : "Administration"}
              </span>
            </button>
          )
        )
      }
      menu={
        touchCanGoBack ? (
          <TouchBackButton lang={lang} />
        ) : (
          actor &&
          !profileOpen &&
          !administrative &&
          !doctor &&
          !reception && (
            <button
              className="menu-button"
              data-tooltip={lang === "ar" ? "القائمة" : "Menu"}
              aria-label={lang === "ar" ? "القائمة" : "Menu"}
              aria-expanded={mobile}
              aria-controls="workspace-navigation"
              onClick={() => setMobile(true)}
            >
              <Menu size={23} aria-hidden="true" />
            </button>
          )
        )
      }
    >
      {actor && (
        // Icon only: the full status lives in the hover/focus hint.
        <div
          className={"connection " + (!online ? "disconnected" : "")}
          role="status"
          tabIndex={0}
          aria-label={connection.label}
          aria-description={liveLabel + ". " + connection.detail}
          data-tooltip={[
            connection.label,
            liveLabel,
            connection.detail.trim(),
          ].join("\n")}
        >
          {online ? (
            <Wifi size={15} aria-hidden="true" />
          ) : (
            <WifiOff size={15} aria-hidden="true" />
          )}
          <span
            className={live ? "live-indicator" : "live-reconnecting"}
            aria-hidden="true"
          />
        </div>
      )}
      {installControl}
      {controls}
      {actor && (
        <>
          <DraftRecovery
            actor={actor}
            lang={lang}
            clinical={drafts}
            reception={receptionDrafts}
            notify={notify}
            onOpen={openRecoveredWork}
          />
          <button
            className="account-button"
            data-tooltip={lang === "ar" ? "الملف الشخصي" : "My Profile"}
            aria-label={lang === "ar" ? "الملف الشخصي" : "My Profile"}
            aria-pressed={profileOpen}
            onClick={async () => {
              if (!(await confirmLeaveSettings(lang))) return;
              setProfileOpen(!profileOpen);
              setMobile(false);
            }}
          >
            <UserRound size={20} aria-hidden="true" />
            <span className="system-account-name" dir="auto">
              {actorDisplayName(actor, lang)}
            </span>
          </button>
          {!actor.mustChangePassword &&
            (actor.portal === "staff" || policiesAcknowledged) && (
              <Notifications />
            )}
          <button
            className="system-logout"
            data-tooltip={t("logout")}
            aria-label={t("logout")}
            onClick={logout}
          >
            <LogOut size={18} aria-hidden="true" />
          </button>
        </>
      )}
    </SystemHeader>
  );
  const touchSwitchTargets: StaffWorkspaceRole[] = !actor
    ? []
    : staffWorkspaceRole(actor) === "admin"
      ? (
          ["admin", ...administratorWorkspaces(actor)] as StaffWorkspaceRole[]
        ).filter((target) => target !== (administrative ? "admin" : workRole))
      : [];
  const touchMoreActions: TouchMoreAction[][] = actor
    ? [
        [
          ...touchSwitchTargets.map((target) => ({
            id: "switch-" + target,
            label: workspaceTitle(
              actor,
              target === "admin" ? "admin" : "work",
              lang,
              target,
            ),
            description: lang === "ar" ? "تبديل المساحة" : "Switch workspace",
            icon:
              target === "admin"
                ? ShieldCheck
                : target === "doctor" || target === "clinician"
                  ? Stethoscope
                  : UsersRound,
            onSelect: () => void switchWorkspace(target),
          })),
          ...(staffWorkspaceRole(actor) !== "admin" &&
          canUseAdministration(actor)
            ? [
                {
                  id: "switch-admin",
                  label:
                    lang === "ar"
                      ? administrative
                        ? "العودة إلى مساحة العمل"
                        : "مساحة الإدارة"
                      : administrative
                        ? "Return to My Workspace"
                        : "Administration",
                  icon: ArrowLeftRight,
                  onSelect: () => void switchWorkspace(),
                },
              ]
            : []),
        ],
        [
          {
            id: "language",
            label: t("language"),
            description: lang === "ar" ? "العربية" : "English",
            icon: Globe,
            onSelect: () =>
              changeDisplayPreference({
                language: lang === "ar" ? "en" : "ar",
              }),
          },
          {
            id: "theme",
            label: lang === "ar" ? "الوضع الداكن" : "Dark Mode",
            icon: Moon,
            pressed: dark,
            onSelect: () =>
              changeDisplayPreference({ theme: dark ? "light" : "dark" }),
          },
          {
            id: "install",
            label: installed
              ? lang === "ar"
                ? "التطبيق مثبت"
                : "App Installed"
              : lang === "ar"
                ? "تثبيت على الشاشة الرئيسية"
                : "Add to Home Screen",
            icon: installed ? Check : Download,
            disabled: installed || installBusy,
            onSelect: async () => {
              const prompt = takePWAInstallPrompt();
              if (!prompt) {
                setInstallHelp(true);
                return;
              }
              setInstallBusy(true);
              try {
                await prompt.prompt();
                await prompt.userChoice;
              } catch {
                setInstallHelp(true);
              } finally {
                setInstallBusy(false);
              }
            },
          },
        ],
        [
          {
            id: "logout",
            label: t("logout"),
            icon: LogOut,
            danger: true,
            onSelect: () => void logout(),
          },
        ],
      ]
    : [];
  const touchNavigation =
    actor &&
    device !== "desktop" &&
    !actor.mustChangePassword &&
    !policyReviewRequired &&
    nav.length > 0 ? (
      <TouchNavigation
        device={device}
        lang={lang}
        items={
          location.surface === "admin"
            ? pinTouchItems(nav, adminTouchTabs)
            : menuNav
        }
        active={active}
        doctorBadges={
          location.surface === "work" && (workRole === "doctor" || clinician)
            ? {
                scoped: !!actor.applicationScopesConfigured,
                scope: clinician ? "clinic/dashboard" : "doctor/dashboard",
              }
            : undefined
        }
        moreActive={profileOpen}
        title={titleForPage}
        label={surfaceTitle}
        onNavigate={(id) => {
          setProfileOpen(false);
          void navigate(id, undefined, { root: true });
        }}
        canGoBack={touchCanGoBack}
        moreHeader={
          <button
            type="button"
            className="touch-sheet-account touch-sheet-cell"
            onClick={async () => {
              if (!(await confirmLeaveSettings(lang))) return;
              if (!profileOpen) {
                const token = crypto.randomUUID();
                historyEntry.current = token;
                historyIndex.current += 1;
                history.pushState(
                  {
                    praxisrxEntry: token,
                    praxisrxIndex: historyIndex.current,
                    praxisrxOpened: true,
                    praxisrxProfile: true,
                  },
                  "",
                  window.location.href,
                );
              }
              setProfileOpen(true);
            }}
          >
            <span className="touch-sheet-icon">
              <UserRound size={20} aria-hidden="true" />
            </span>
            <span className="touch-sheet-text">
              <strong dir="auto">{actorDisplayName(actor, lang)}</strong>
              <small>
                {surfaceTitle} · {lang === "ar" ? "الملف الشخصي" : "My Profile"}
              </small>
            </span>
          </button>
        }
        moreActions={touchMoreActions}
      />
    ) : null;
  let pwaNotice: string | undefined;
  if (pwaUpdate.phase === "waiting-for-windows")
    pwaNotice =
      lang === "ar"
        ? "تحديث التطبيق جاهز. احفظ عملك ثم أغلق جميع نوافذ التطبيق لتطبيقه عند الفتح التالي."
        : "An app update is ready. Save your work and close all app windows; it will be applied the next time the app opens.";
  else if (pwaUpdate.phase === "update-failed")
    pwaNotice =
      lang === "ar"
        ? "تعذر تجهيز تحديث التطبيق. تظل النسخة الحالية متاحة؛ راجع الاتصال ثم أعد فتح التطبيق بعد حفظ عملك."
        : "The app update could not be prepared. The current version remains available. Check connectivity and reopen after saving your work.";
  else if (pwaUpdate.phase === "install-failed")
    pwaNotice =
      lang === "ar"
        ? "تعذر تجهيز التطبيق للعمل دون اتصال. يمكنك متابعة العمل؛ راجع الاتصال ثم أعد فتح التطبيق بعد حفظ عملك."
        : "The app could not be prepared for offline use. You can continue working; check connectivity and reopen after saving your work.";
  return (
    <AppContext.Provider value={context}>
      {device === "desktop" && pwaNotice && (
        <aside className="draft-recovery-notice" role="status">
          {pwaNotice}
        </aside>
      )}
      <SystemTooltips lang={lang} />
      <UnsavedSettingsDialog />
      {bootstrapped && <DataLoadingIndicator />}
      <RegistrationSourcesProvider>
        <PaymentMethodsProvider>
          <>
            {!bootstrapped ? null : !actor ? (
              <>
                {header}
                <main className="public-main">
                  <State resource={{ loading, error, errorCode, reload: boot }}>
                    {setup ? (
                      <PageModuleBoundary resetKey="setup">
                        <Setup
                          development={development}
                          onDone={async (result) => {
                            acceptAuth(result);
                            await boot();
                          }}
                        />
                      </PageModuleBoundary>
                    ) : portal === "guardian" &&
                      clinic.guardianPortalEnabled !== true ? (
                      <GuardianPortalUnavailable />
                    ) : portal ? (
                      <Login
                        portal={portal}
                        onLogin={acceptAuth}
                        clinic={clinic}
                      />
                    ) : (
                      <Landing clinic={clinic} />
                    )}
                  </State>
                </main>
                <Attribution
                  publicPage
                  dark={dark}
                  policies={clinic.policies}
                />
              </>
            ) : (
              <>
                {header}
                {!online && (
                  <p
                    className="offline-banner system-connection-banner"
                    role="alert"
                  >
                    <AlertCircle size={18} aria-hidden="true" />
                    <span>{connection.label}</span>
                  </p>
                )}
                <div
                  className="app-shell"
                  data-application={profileOpen ? "account" : active}
                  data-workspace={location.surface}
                  data-reception={reception || undefined}
                  data-doctor={doctor || undefined}
                  data-account={profileOpen || undefined}
                >
                  {/* Guardians keep their menu on the profile page; staff profiles hide it. */}
                  {!touchNavigation &&
                    (!profileOpen || actor.portal === "guardian") &&
                    !administrative &&
                    !reception &&
                    !doctor && (
                      <>
                        <div
                          className={"mobile-overlay " + (mobile ? "show" : "")}
                          onClick={() => setMobile(false)}
                        />
                        <aside
                          id="workspace-navigation"
                          className={"sidebar " + (mobile ? "show" : "")}
                        >
                          <div className="sidebar-heading">
                            {actor.portal === "guardian" && (
                              <FamilyMenuToday lang={lang} />
                            )}
                            <ActionButton
                              action="close"
                              iconOnly
                              className="mobile-close"
                              data-tooltip={
                                lang === "ar" ? "إغلاق القائمة" : "Close Menu"
                              }
                              aria-description={
                                lang === "ar" ? "إغلاق القائمة" : "Close Menu"
                              }
                              aria-label={
                                lang === "ar" ? "إغلاق القائمة" : "Close Menu"
                              }
                              onClick={() => setMobile(false)}
                            ></ActionButton>
                          </div>
                          {actor.portal !== "guardian" && (
                            <span className="sidebar-nav-label">
                              {lang === "ar"
                                ? administrative
                                  ? "مهام الإدارة"
                                  : "مهام يومك"
                                : administrative
                                  ? "Management Tools"
                                  : "Your Daily Work"}
                            </span>
                          )}
                          <nav aria-label={surfaceTitle}>
                            {menuNav.map((n) => (
                              <button
                                key={n.id}
                                className={
                                  active === n.id && !profileOpen
                                    ? "active"
                                    : ""
                                }
                                aria-current={
                                  active === n.id && !profileOpen
                                    ? "page"
                                    : undefined
                                }
                                onClick={() => {
                                  setProfileOpen(false);
                                  void navigate(n.id);
                                }}
                              >
                                <span
                                  className="sidebar-nav-icon"
                                  aria-hidden="true"
                                >
                                  <n.icon size={20} />
                                </span>
                                <span>{titleForPage(n.id)}</span>
                                {n.id === "messages" && <MessagesNavBadge />}
                                {/* Guardians see the current page by its marker bar instead. */}
                                {active === n.id &&
                                  !profileOpen &&
                                  actor.portal !== "guardian" && (
                                    <ChevronLeft size={15} />
                                  )}
                              </button>
                            ))}
                          </nav>
                          {actor.portal === "guardian" && (
                            <FamilyMenuClinic clinic={clinic} lang={lang} />
                          )}
                        </aside>
                      </>
                    )}
                  <div className="workspace">
                    {pagePending && <PageModuleLoading />}
                    <main
                      tabIndex={-1}
                      aria-label={displayedPageTitle}
                      aria-busy={pagePending || undefined}
                      inert={pagePending || undefined}
                      className={`workspace-main${actor.portal === "guardian" ? " family-workspace" : ""}`}
                    >
                      <WorkspacePageBoundary
                        key={actor.id}
                        resetKey={`${actor.id}|${active}|${profileOpen}`}
                        guardianHome={active === "home" && !profileOpen}
                        guardianPoliciesAccepted={policiesAcknowledged}
                      >
                        <PageHeadingScope
                          title={displayedPageTitle}
                          banner={!actor.mustChangePassword}
                          collapsed={
                            applicationInHeader ||
                            // Guardians navigate from the sidebar; the page
                            // banner only repeated its label and a Home link.
                            (actor.portal === "guardian" &&
                              !actor.mustChangePassword &&
                              !policyReviewRequired)
                          }
                          home={
                            actor.portal === "guardian"
                              ? (active !== "home" || profileOpen) &&
                                !actor.mustChangePassword &&
                                !policyReviewRequired
                                ? {
                                    label:
                                      lang === "ar"
                                        ? "العودة إلى الرئيسية"
                                        : "Back to Home",
                                    rtl: lang === "ar",
                                    onClick: () => {
                                      setProfileOpen(false);
                                      navigate("home");
                                    },
                                  }
                                : undefined
                              : (reception ||
                                    doctor ||
                                    (profileOpen &&
                                      actor.portal === "staff")) &&
                                  (active !== "dashboard" || profileOpen)
                                ? {
                                    label:
                                      lang === "ar"
                                        ? "العودة إلى الرئيسية"
                                        : "Back to Home",
                                    rtl: lang === "ar",
                                    onClick: () => {
                                      setProfileOpen(false);
                                      navigate(
                                        administrative
                                          ? "administration"
                                          : "dashboard",
                                      );
                                    },
                                  }
                                : undefined
                          }
                        >
                          {!ownsPageHeading && (
                            <PageHeading
                              title={displayedPageTitle}
                              Icon={PageIcon}
                              eyebrow={
                                !actor.mustChangePassword &&
                                !policyReviewRequired &&
                                !administrative &&
                                !reception &&
                                actor.portal !== "guardian" &&
                                (device !== "phone" || active !== "home") &&
                                active !== "patients" &&
                                active !== "patient-file" &&
                                active !== "clinical" &&
                                active !== "messages"
                                  ? new Intl.DateTimeFormat(
                                      displayLocale(lang),
                                      {
                                        dateStyle: "full",
                                        timeZone: "Africa/Cairo",
                                      },
                                    ).format(new Date())
                                  : undefined
                              }
                              date={
                                (administrative ||
                                  (actor.portal === "guardian" &&
                                    active === "home" &&
                                    !profileOpen)) &&
                                !actor.mustChangePassword &&
                                !policyReviewRequired ? (
                                  <WorkspaceHeadingDate
                                    className="administration-heading-date"
                                    lang={lang}
                                    value={new Date()}
                                  />
                                ) : undefined
                              }
                              description={
                                policyReviewRequired
                                  ? lang === "ar"
                                    ? "اقرأ النسخ الحالية ووافق عليها لإتاحة الحجز والسجلات والمدفوعات."
                                    : "Read and acknowledge the current policies to access booking, records and payments."
                                  : !actor.mustChangePassword
                                    ? actor.portal === "guardian"
                                      ? guardianPageDescription(active, lang)
                                      : workspacePageDescription(active, lang)
                                    : undefined
                              }
                            />
                          )}
                          {retainClinicalWorkspace && (
                            <ApplicationScope
                              key={actor.id + "|" + accessRevision}
                              id="clinical"
                            >
                              {/* The account page temporarily covers this workspace.
                                Preserve its loaded resources, selected tab and draft. */}
                              {clinician ? (
                                <CombinedClinical
                                  clinic={clinic}
                                  hidden={profileOpen}
                                />
                              ) : (
                                <Clinical
                                  clinic={clinic}
                                  hidden={profileOpen}
                                />
                              )}
                            </ApplicationScope>
                          )}
                          {actor.mustChangePassword ? (
                            <PasswordChange
                              onDone={(result) => {
                                acceptAuth(result);
                                setProfileOpen(false);
                              }}
                            />
                          ) : profileOpen ? (
                            <AccountProfile
                              key={actor.id}
                              workspace={surfaceTitle}
                              onUpdated={(saved) =>
                                setActor((current) =>
                                  current && current.id === saved.id
                                    ? {
                                        ...current,
                                        name: saved.nameAr,
                                        nameEn: saved.nameEn || "",
                                      }
                                    : current,
                                )
                              }
                              onAuthUpdated={acceptAuth}
                            />
                          ) : retainClinicalWorkspace ? null : actor.portal ===
                              "guardian" && !policiesAcknowledged ? (
                            <PolicyAcknowledgement onDone={acceptAuth} />
                          ) : reception || (doctor && active === "patients") ? (
                            <ReceptionShell>
                              <Content
                                key={actor.id + "|" + accessRevision}
                                page={active}
                                patientFileReset={patientFileReset}
                                guardian={false}
                                clinic={clinic}
                                administrative={false}
                                section={location.section}
                              />
                            </ReceptionShell>
                          ) : (
                            <Content
                              key={actor.id + "|" + accessRevision}
                              page={active}
                              patientFileReset={patientFileReset}
                              guardian={actor.portal === "guardian"}
                              clinic={clinic}
                              administrative={administrative}
                              section={location.section}
                              onProfileUpdated={(saved) =>
                                setActor((current) =>
                                  current && current.id === saved.id
                                    ? {
                                        ...current,
                                        name: saved.nameAr,
                                        nameEn: saved.nameEn || "",
                                      }
                                    : current,
                                )
                              }
                              onAuthUpdated={acceptAuth}
                            />
                          )}
                        </PageHeadingScope>
                      </WorkspacePageBoundary>
                    </main>
                    <Attribution dark={dark} policies={clinic.policies} />
                  </div>
                </div>
                {touchNavigation}
              </>
            )}
            {installHelp && (
              <Modal
                id="app-install-dialog"
                title={t("install")}
                subtitle={
                  lang === "ar"
                    ? "خطوات تثبيت التطبيق على هذا الجهاز"
                    : "Steps to install the app on this device"
                }
                closeLabel={lang === "ar" ? "إغلاق" : "Close"}
                onClose={() => setInstallHelp(false)}
              >
                <p>
                  {lang === "ar"
                    ? "ثبّت PraxisRX للوصول إلى العيادة مباشرة من جهازك."
                    : "Install PraxisRX to open your clinic directly from your device."}
                </p>
                <p>
                  {lang === "ar"
                    ? "افتح قائمة المتصفح واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية»، إذا كان الخيار متاحاً."
                    : 'Open the browser menu and choose "Install app" or "Add to Home Screen", if available.'}
                </p>
              </Modal>
            )}
            {toast ? (
              <Toast
                message={toast.message}
                error={toast.error}
                onClose={() => setToast(null)}
              />
            ) : bootstrapped &&
              device !== "desktop" &&
              pwaNotice &&
              !pwaUpdate.dismissed ? (
              <Toast
                message={pwaNotice}
                error={pwaUpdate.phase !== "waiting-for-windows"}
                onClose={() =>
                  setPWAUpdate((current) => ({ ...current, dismissed: true }))
                }
              />
            ) : null}
          </>
        </PaymentMethodsProvider>
      </RegistrationSourcesProvider>
    </AppContext.Provider>
  );
}
const GuardianHomeResourcesContext = React.createContext<{
  childResource: ReturnType<typeof useResource<Row>>;
  appointments: ReturnType<typeof useResource<Row[]>>;
  bookingRequests: ReturnType<typeof useResource<Row[]>>;
} | null>(null);

function WorkspacePageBoundary({
  resetKey,
  guardianHome,
  guardianPoliciesAccepted,
  children,
}: {
  resetKey: string;
  guardianHome: boolean;
  guardianPoliciesAccepted: boolean;
  children: React.ReactNode;
}) {
  const { sessionActor } = useApp();
  const guardianReady =
    guardianPoliciesAccepted && !sessionActor?.mustChangePassword;
  const canReadChildren =
    guardianReady &&
    guardianFeatureAccess(sessionActor ?? null, "guardian-children");
  const canReadBookings =
    guardianReady &&
    guardianFeatureAccess(sessionActor ?? null, "guardian-appointments");
  const [openedHome, setOpenedHome] = useState(false);
  const wasHome = useRef(guardianHome);
  const loadHome = guardianHome || openedHome;
  const childResource = useResource<Row>(
    canReadChildren && loadHome
      ? "/guardian/children?limit=25"
      : null,
  );
  const appointments = useResource<Row[]>(
    canReadBookings && loadHome
      ? `/guardian/appointments?day=${day()}&bookingsOnly=true&limit=25`
      : null,
  );
  const bookingRequests = useResource<Row[]>(
    canReadBookings && loadHome
      ? "/guardian/booking-requests?status=pending&limit=25"
      : null,
  );
  useEffect(() => {
    if (guardianHome && (canReadChildren || canReadBookings)) {
      if (!openedHome) setOpenedHome(true);
      else if (!wasHome.current) {
        if (canReadChildren) childResource.reload();
        if (canReadBookings) {
          appointments.reload();
          bookingRequests.reload();
        }
      }
    }
    wasHome.current = guardianHome;
  }, [
    guardianHome,
    canReadChildren,
    canReadBookings,
    openedHome,
    childResource.reload,
    appointments.reload,
    bookingRequests.reload,
  ]);
  return (
    <GuardianHomeResourcesContext.Provider
      value={{ childResource, appointments, bookingRequests }}
    >
      <PageModuleBoundary resetKey={resetKey}>{children}</PageModuleBoundary>
    </GuardianHomeResourcesContext.Provider>
  );
}

function GuardianPatientsPage() {
  const patients = useResource<Row>("/guardian/children?limit=25");
  return (
    <React.Suspense fallback={<PageModuleLoading />}>
      <GuardianChildren patients={patients} />
    </React.Suspense>
  );
}

function GuardianVisitsPage({ clinic }: { clinic: Row }) {
  const { workflowContext } = useApp();
  const homePatients = React.useContext(
    GuardianHomeResourcesContext,
  )?.childResource;
  const patients = useResource<Row>("/guardian/children?limit=25");
  // A known link lets the list start while the page and fresh links load.
  // GuardianVisits still verifies the fresh links before displaying the list.
  const firstPatient = linkedChildren(patients.data ?? homePatients?.data)[0];
  const listPatientId =
    workflowContext?.visitId || patients.error
      ? ""
      : workflowContext?.patientId || firstPatient?.id || "";
  const visits = useResource<Row[]>(
    listPatientId
      ? `/guardian/visits?limit=10&patientId=${encodeURIComponent(listPatientId)}`
      : null,
    "page",
  );
  const previousListPatient = useRef(listPatientId);
  useLayoutEffect(() => {
    if (previousListPatient.current === listPatientId) return;
    previousListPatient.current = listPatientId;
    if (visits.page !== 1) visits.resetPage();
  }, [listPatientId, visits.page, visits.resetPage]);

  return (
    <React.Suspense fallback={<PageModuleLoading />}>
      <GuardianVisits clinic={clinic} patients={patients} visits={visits} />
    </React.Suspense>
  );
}

function GuardianRecordsPage({ clinic }: { clinic: Row }) {
  const { actor, navigate, workflowContext } = useApp();
  const patientId = workflowContext?.patientId;
  const showSelection =
    !patientId && !!navigate && guardianPageAccess(actor, "children");
  const patients = useResource<Row>(
    showSelection ? null : "/guardian/children",
  );
  const visits = useResource<Row[]>(
    patientId
      ? `/guardian/visits?patientId=${encodeURIComponent(patientId)}&limit=25`
      : null,
  );

  if (showSelection)
    return (
      <div className="clinical-workspace guardian-records">
        <GuardianSelectionEmpty fromPatientsPage />
      </div>
    );

  return (
    <React.Suspense fallback={<PageModuleLoading />}>
      <Clinical
        guardian
        clinic={clinic}
        guardianPatients={patients}
        guardianVisitHistory={patientId ? { patientId, visits } : undefined}
      />
    </React.Suspense>
  );
}

function Content({
  page,
  patientFileReset = 0,
  guardian,
  clinic,
  administrative,
  section,
  onProfileUpdated,
  onAuthUpdated,
}: {
  page: string;
  patientFileReset?: number;
  guardian: boolean;
  clinic: Row;
  administrative: boolean;
  section?: string;
  onProfileUpdated?: (profile: Row) => void;
  onAuthUpdated?: (result: Row) => void;
}) {
  const { actor, lang } = useApp();
  const role = useActiveWorkspaceRole();
  const guardianHomeResources = React.useContext(GuardianHomeResourcesContext);
  if (administrative && page !== "administration")
    return (
      <AdministrationApplication id={page} section={section} clinic={clinic} />
    );
  switch (page) {
    case "reception":
      return (
        <ReceptionDesk
          clinic={clinic}
          section={section as "intake" | "results" | undefined}
        />
      );
    case "patient-file":
      return <PatientFile key={patientFileReset} clinic={clinic} />;
    case "patient-merge":
      return (
        <ApplicationBoundary id="patients">
          <PatientMerge />
        </ApplicationBoundary>
      );
    case "dashboard":
      return role === "assistant" ? (
        <ReceptionHome clinic={clinic} />
      ) : (
        <StaffHome clinic={clinic} />
      );
    case "administration":
      return <AdministrationHome />;
    case "home":
      return guardianHomeResources ? (
        <GuardianHome clinic={clinic} {...guardianHomeResources} />
      ) : null;
    case "patients":
      return (
        <ApplicationBoundary id="patients">
          <Patients clinic={clinic} />
        </ApplicationBoundary>
      );
    case "appointments":
      return (
        <ApplicationBoundary id="appointments">
          {guardian ? (
            <GuardianBookingRequests clinic={clinic} />
          ) : (
            <Appointments clinic={clinic} />
          )}
        </ApplicationBoundary>
      );
    case "booking-requests":
      return (
        <ApplicationBoundary id="appointments">
          <ReceptionBookingRequests clinic={clinic} />
        </ApplicationBoundary>
      );
    case "messages":
      return <Messages />;
    case "guardian-portal":
      return (
        <ApplicationBoundary id="guardians">
          <ReceptionGuardianPortal clinic={clinic} />
        </ApplicationBoundary>
      );
    case "queue":
      return (
        <ApplicationBoundary id="visits">
          <Queue clinic={clinic} />
        </ApplicationBoundary>
      );
    case "clinical":
    case "records":
      return guardian ? (
        <GuardianRecordsPage clinic={clinic} />
      ) : (
        <ApplicationScope id="clinical">
          <Clinical clinic={clinic} />
        </ApplicationScope>
      );
    case "results":
      return (
        <ApplicationBoundary id="results">
          <Results />
        </ApplicationBoundary>
      );
    case "documents":
      return guardian ? (
        <ApplicationBoundary id="documents">
          <GuardianDocuments />
        </ApplicationBoundary>
      ) : null;
    case "finance":
      return <Finance guardian={guardian} administrative={administrative} />;
    case "reports":
      return <Reports />;
    case "settings":
      return <Settings initialSection={section} />;
    case "visits":
      return guardian ? (
        <ApplicationBoundary id="visits">
          <GuardianVisitsPage clinic={clinic} />
        </ApplicationBoundary>
      ) : null;
    case "children":
      return (
        <ApplicationBoundary id="guardians">
          <GuardianPatientsPage />
        </ApplicationBoundary>
      );
    case "profile":
      return (
        <ApplicationBoundary id="profile">
          <Profile
            workspace={workspaceTitle(actor, "guardian", lang)}
            onUpdated={onProfileUpdated}
            onAuthUpdated={onAuthUpdated}
          />
        </ApplicationBoundary>
      );
    default:
      return null;
  }
}
function Attribution({
  publicPage = false,
  dark,
  policies: publishedPolicies,
}: {
  publicPage?: boolean;
  dark: boolean;
  policies?: Row[];
}) {
  const { lang, t, actor } = React.useContext(AppContext);
  const staffWorkspace = actor?.portal === "staff";
  const [selected, setSelected] = useState<string | null>(null);
  const footerSystem = React.useRef<HTMLDivElement>(null);
  useLineSeparators(footerSystem, lang);
  const policies = useResource<Row[]>(
    !staffWorkspace && selected ? "/public/policies" : null,
  );
  const policy =
    policies.data?.find(
      (entry) => entry.kind === selected && entry.language === lang,
    ) || policies.data?.find((entry) => entry.kind === selected);
  const labels: Record<string, string> = {
    terms: t("terms"),
    privacy: t("privacy"),
    refund: t("refund"),
  };
  // Before setup the clinic details are not loaded, so the footer reads the
  // published policies itself to name its links.
  const listedPolicies = useResource<Row[]>(
    !staffWorkspace && !publishedPolicies ? "/public/policies" : null,
  );
  const footerPolicies = publishedPolicies || listedPolicies.data;
  // The policy shown for a kind is the one in the interface language, else its
  // translation. Its link reads as the clinic's own title, and the clinic can
  // keep it out of the footer; an unpublished kind keeps its generic name.
  const footerLinks = Object.keys(labels)
    .map((kind) => {
      const shown =
        footerPolicies?.find(
          (entry) => entry.kind === kind && entry.language === lang,
        ) || footerPolicies?.find((entry) => entry.kind === kind);
      return {
        kind,
        label: String(shown?.title || "").trim() || labels[kind],
        language: shown && shown.language !== lang ? shown.language : undefined,
        visible: shown?.footer !== false,
      };
    })
    .filter((link) => link.visible);
  const footerLabel = (kind: string) =>
    footerLinks.find((link) => link.kind === kind)?.label || labels[kind];
  return (
    <footer
      className={"attribution " + (publicPage ? "public-attribution" : "")}
      data-staff={staffWorkspace || undefined}
    >
      <div className="footer-overview">
        <div className="footer-system" ref={footerSystem}>
          <div className="brand footer-brand" dir="ltr">
            <SystemBrand dark={dark} />
          </div>
          <p>
            {lang === "ar"
              ? "رعاية منظّمة، وسجل آمن."
              : "Organized care, a secure record."}
          </p>
          <div className="footer-metadata" data-line-separator="">
            <bdi className="footer-release" dir={lang === "ar" ? "rtl" : "ltr"}>
              {lang === "ar" ? "إصدار" : "Version"}{" "}
              <bdi dir="ltr">{systemVersion}</bdi>
            </bdi>
            <span data-line-separator="">
              {lang === "ar"
                ? "توقيت القاهرة · الجنيه المصري"
                : "Cairo Time · EGP"}
            </span>
          </div>
        </div>
        <p className="footer-copyright">
          {lang === "ar"
            ? "تم تطوير نظام PraxisRX بواسطة "
            : "PraxisRX is developed and owned by "}
          <a
            href="https://misktech.vercel.app/"
            target="_blank"
            rel="noopener noreferrer"
          >
            {lang === "ar" ? "مسك التقنية" : "MiskTech"}
          </a>
          {lang === "ar"
            ? "، وهي المالكة لحقوقه. جميع حقوق النظام محفوظة."
            : ". All rights to the system are reserved."}
        </p>
        {!staffWorkspace && footerLinks.length > 0 && (
          <nav
            className="footer-policy-links"
            aria-label={lang === "ar" ? "سياسات العيادة" : "Clinic Policies"}
          >
            {footerLinks.map(({ kind, label, language }) => (
              <button
                type="button"
                key={kind}
                lang={language}
                dir={language ? (language === "ar" ? "rtl" : "ltr") : undefined}
                aria-haspopup="dialog"
                aria-expanded={selected === kind}
                aria-controls="clinic-footer-policy"
                onClick={(event) => {
                  event.currentTarget.focus();
                  setSelected(kind);
                }}
              >
                {label}
              </button>
            ))}
          </nav>
        )}
      </div>
      {!staffWorkspace && selected && (
        <Modal
          id="clinic-footer-policy"
          title={policy?.title || footerLabel(selected)}
          titleAccessory={
            !policies.loading && !policies.error && policy ? (
              <span className="footer-policy-version">
                {t("version")} <bdi>{policy.version}</bdi>
              </span>
            ) : undefined
          }
          subtitle={
            lang === "ar"
              ? "سياسة العيادة المعتمدة"
              : "The clinic's published policy"
          }
          closeLabel={lang === "ar" ? "إغلاق السياسة" : "Close Policy"}
          onClose={() => setSelected(null)}
        >
          <div className="footer-policy-content">
            {policies.loading ? (
              <State resource={policies}>{null}</State>
            ) : policies.error ? (
              <div role="alert">
                <p>{policies.error}</p>
                <button type="button" onClick={policies.reload}>
                  {t("retry")}
                </button>
              </div>
            ) : policy ? (
              <p
                className="policy-text"
                lang={policy.language}
                dir={policy.language === "ar" ? "rtl" : "ltr"}
              >
                {policy.content}
              </p>
            ) : (
              <p>
                {lang === "ar"
                  ? "ستتاح هذه السياسة بعد أن تنشرها العيادة."
                  : "This policy will be available after the clinic publishes it."}
              </p>
            )}
          </div>
        </Modal>
      )}
    </footer>
  );
}
const stopPlaceholderAlignment = observePlaceholderAlignment();
if (import.meta.hot) import.meta.hot.dispose(stopPlaceholderAlignment);
createRoot(document.getElementById("root")!).render(<App />);
