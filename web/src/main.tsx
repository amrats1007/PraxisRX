import React, { useEffect, useState, useRef } from "react";
import { useLive, Notifications } from "./live";
import { createRoot } from "react-dom/client";
import {
  Activity,
  CalendarDays,
  Check,
  ChevronLeft,
  ClipboardList,
  Download,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Moon,
  Settings as SettingsIcon,
  ShieldCheck,
  Stethoscope,
  Sun,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  Package,
  FileBarChart,
  X,
  Globe,
} from "lucide-react";
import "@fontsource/noto-sans-arabic/arabic-400.css";
import "@fontsource/noto-sans-arabic/arabic-500.css";
import "@fontsource/noto-sans-arabic/arabic-600.css";
import "@fontsource/noto-sans-arabic/arabic-700.css";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import {
  api,
  setCSRF,
  setLanguage,
  field,
  portalURL,
  type Actor,
  type Row,
} from "./api";
import { dictionary, type Lang } from "./i18n";
import { AppContext, Card, State, day, useResource } from "./ui";
import { Login, PasswordChange, Setup, PolicyAcknowledgement } from "./auth";
import { Appointments, Dashboard, Patients, Queue } from "./operations";
import { Clinical, Tasks, Results } from "./clinical";
import { Finance, Stock } from "./finance";
import { Chat, GuardianChildren, Profile, Reports } from "./communication";
import { Settings } from "./settings";
import { SystemBrand } from "./system-brand";
import Modal from "./modal";
import { version as systemVersion } from "../package.json";
import {
  ClinicContactDetails,
  ClinicSpecialty,
  ClinicWeeklyHours,
} from "./clinic-presentation";
import "./style.css";
type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};
const staffNav = [
  { id: "dashboard", icon: LayoutDashboard, permission: "patients.read" },
  { id: "patients", icon: Users, permission: "patients.read" },
  { id: "appointments", icon: CalendarDays, permission: "appointments.manage" },
  { id: "queue", icon: ClipboardList, permission: "visits.manage" },
  { id: "clinical", icon: Stethoscope, permission: "clinical.read" },
  { id: "results", icon: ClipboardList, permission: "results.capture" },
  { id: "tasks", icon: Activity, permission: "tasks.manage" },
  { id: "finance", icon: Wallet, permission: "payments.record" },
  { id: "stock", icon: Package, permission: "stock.manage" },
  { id: "chat", icon: MessageCircle, permission: "chat.use" },
  { id: "reports", icon: FileBarChart, permission: "reports.read" },
  { id: "settings", icon: SettingsIcon, permission: "settings.manage" },
];
const guardianNav = [
  { id: "children", icon: Users },
  { id: "appointments", icon: CalendarDays },
  { id: "records", icon: Stethoscope },
  { id: "finance", icon: Wallet },
  { id: "chat", icon: MessageCircle },
  { id: "profile", icon: SettingsIcon },
];
function App() {
  const [lang, setLang] = useState<Lang>(() =>
    localStorage.getItem("praxisrx-language") === "en" ? "en" : "ar",
  );
  const [dark, setDark] = useState(
    () => localStorage.getItem("praxisrx-theme") === "dark",
  );
  const [actor, setActor] = useState<Actor | null>(null);
  const [policiesAcknowledged, setPoliciesAcknowledged] = useState(true);
  const [clinic, setClinic] = useState<Row>({});
  const [setup, setSetup] = useState(false);
  const [development, setDevelopment] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [online, setOnline] = useState(navigator.onLine);
  const [refresh, setRefresh] = useState(0);
  const [accessRevision, setAccessRevision] = useState(0);
  const [epochs, setEpochs] = useState<Record<string, number>>({});
  const [clinicalContext, setClinicalContext] = useState<Row | null>(null);
  const drafts = useRef<Record<string, import("./ui").ClinicalDraft>>({});
  useEffect(() => {
    const protectDrafts = (event: BeforeUnloadEvent) => {
      const dirty = Object.values(drafts.current).some(
        (draft) =>
          draft.task ||
          Object.values(draft.fields).some((value) => value.trim() !== "") ||
          draft.medicines.some((medicine) =>
            Object.values(medicine).some(
              (value) => String(value || "").trim() !== "",
            ),
          ),
      );
      if (dirty) {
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
  const [install, setInstall] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(
    () =>
      window.matchMedia("(display-mode: standalone)").matches ||
      !!(navigator as Navigator & { standalone?: boolean }).standalone,
  );
  const [installBusy, setInstallBusy] = useState(false);
  const [installHelp, setInstallHelp] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [password, setPassword] = useState(false);
  const path = window.location.pathname.split("/").filter(Boolean);
  const portal =
    path[0] === "staff" ? "staff" : path[0] === "guardian" ? "guardian" : null;
  const [page, setPage] = useState(
    path[1] || (portal === "guardian" ? "children" : "dashboard"),
  );
  const t = (key: string) => (dictionary[lang] as Row)[key] || key;
  const notify = (message: string, isError = false) =>
    setToast({ message, error: isError });
  const acceptAuth = (result: any) => {
    setCSRF(result.csrf);
    setActor(result.actor);
    setPoliciesAcknowledged(result.policiesAcknowledged ?? true);
    setSetup(false);
  };
  const signOutLocal = () => {
    setActor(null);
    setCSRF("");
    setClinicalContext(null);
    drafts.current = {};
  };
  const live = useLive(
    actor?.portal === "guardian" && !policiesAcknowledged ? null : actor,
    online,
    (scopes) =>
      setEpochs((previous) => {
        const next = { ...previous };
        for (const scope of scopes) next[scope] = (next[scope] || 0) + 1;
        return next;
      }),
    (context) => {
      setClinicalContext(context);
      if (context.newEntry || page === "clinical" || page === "dashboard") {
        setPage("clinical");
        history.replaceState(null, "", "/staff/clinical");
      }
    },
    signOutLocal,
    acceptAuth,
    () => {
      setAccessRevision((value) => value + 1);
      drafts.current = {};
      setClinicalContext(null);
    },
  );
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
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    const host = (e: Event) =>
      setOnline((e as CustomEvent).detail && navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    window.addEventListener("praxisrx-connection", host);
    const reconnect = setInterval(() => api("/setup").catch(() => {}), 15000);
    const before = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallEvent);
    };
    window.addEventListener("beforeinstallprompt", before);
    const appInstalled = () => {
      setInstalled(true);
      setInstall(null);
      setInstallHelp(false);
    };
    window.addEventListener("appinstalled", appInstalled);
    if ("serviceWorker" in navigator && import.meta.env.PROD)
      navigator.serviceWorker.register("/sw.js");
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.removeEventListener("praxisrx-connection", host);
      window.removeEventListener("beforeinstallprompt", before);
      window.removeEventListener("appinstalled", appInstalled);
      clearInterval(reconnect);
    };
  }, []);
  async function boot() {
    setLoading(true);
    setError("");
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
          paymentChannels: data.paymentChannels,
          refundPolicy: data.refundPolicy,
          staffOrigin: data.staffOrigin,
          guardianOrigin: data.guardianOrigin,
          policies: data.policies,
        });
        if (portal) {
          try {
            acceptAuth(await api("/" + portal + "/auth/me"));
          } catch (e) {
            if (!["unauthorized", "unauthenticated"].includes((e as any).code))
              throw e;
          }
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    boot();
    const pop = () =>
      setPage(
        window.location.pathname.split("/")[2] ||
          (portal === "guardian" ? "children" : "dashboard"),
      );
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  const nav =
    actor?.portal === "staff"
      ? staffNav.filter(
          (n) =>
            actor.permissions.includes("*") ||
            actor.permissions.includes(n.permission) ||
            (n.id === "finance" &&
              [
                "payments.verify",
                "refunds.request",
                "refunds.approve",
                "refunds.execute",
              ].some((permission) => actor.permissions.includes(permission))) ||
            (n.id === "settings" &&
              [
                "users.manage",
                "printing.manage",
                "growth.manage",
                "backup.manage",
              ].some((p) => actor.permissions.includes(p))),
        )
      : guardianNav;
  const active = nav.find((n) => n.id === page)?.id || nav[0]?.id || "profile";
  const navigate = (id: string) => {
    setPage(id);
    history.pushState(null, "", "/" + actor?.portal + "/" + id);
    setMobile(false);
  };
  async function logout() {
    try {
      await api("/" + actor!.portal + "/auth/logout", "POST", {});
      signOutLocal();
      setRefresh((x) => x + 1);
    } catch (e) {
      notify((e as Error).message, true);
    }
  }
  const context = {
    lang,
    t,
    actor,
    online,
    refresh,
    epochs,
    accessRevision,
    clinicalContext,
    drafts,
    notify,
    changed: () => setRefresh((x) => x + 1),
  };
  const controls = (
    <div className="preference-controls">
      <button
        type="button"
        className="preference-icon"
        title={
          installed
            ? lang === "ar"
              ? "التطبيق مثبت"
              : "App installed"
            : t("install")
        }
        aria-label={
          installed
            ? lang === "ar"
              ? "التطبيق مثبت"
              : "App installed"
            : t("install")
        }
        aria-busy={installBusy}
        disabled={installed || installBusy}
        onClick={async (event) => {
          event.currentTarget.focus();
          if (!install) {
            setInstallHelp(true);
            return;
          }
          const prompt = install;
          setInstall(null);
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
      <button
        type="button"
        className="preference-icon"
        title={t("language")}
        aria-label={t("language")}
        aria-description={
          lang === "ar" ? "Switch to English" : "التبديل إلى العربية"
        }
        onClick={() => setLang(lang === "ar" ? "en" : "ar")}
      >
        <Globe size={20} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="preference-icon"
        title={t("theme")}
        aria-label={t("theme")}
        aria-pressed={dark}
        onClick={() => setDark(!dark)}
      >
        {dark ? (
          <Sun size={20} aria-hidden="true" />
        ) : (
          <Moon size={20} aria-hidden="true" />
        )}
      </button>
    </div>
  );
  return (
    <AppContext.Provider value={context}>
      {!actor ? (
        <>
          <header className="public-header">
            <a className="brand" href="/">
              <SystemBrand lang={lang} dark={dark} />
            </a>
            {controls}
          </header>
          <main className="public-main">
            {development && (
              <p className="development-banner">
                {lang === "ar"
                  ? "وضع التطوير — بيانات اختبار معزولة، غير مخصص للمرضى الحقيقيين"
                  : "Development mode — isolated test data; do not use real patient information"}
              </p>
            )}
            <State resource={{ loading, error, reload: boot }}>
              {setup ? (
                <Setup
                  development={development}
                  onDone={async (result) => {
                    acceptAuth(result);
                    await boot();
                  }}
                />
              ) : portal ? (
                <Login portal={portal} onLogin={acceptAuth} clinic={clinic} />
              ) : (
                <Landing clinic={clinic} />
              )}
            </State>
          </main>
          <Attribution publicPage />
        </>
      ) : (
        <div className="app-shell">
          <div
            className={"mobile-overlay " + (mobile ? "show" : "")}
            onClick={() => setMobile(false)}
          />
          <aside className={"sidebar " + (mobile ? "show" : "")}>
            <a className="brand" href="/">
              <SystemBrand lang={lang} dark={dark} />
              <button
                className="mobile-close"
                onClick={(e) => {
                  e.preventDefault();
                  setMobile(false);
                }}
              >
                <X size={18} />
              </button>
            </a>
            <div className="clinic-label">
              <strong>
                {field(clinic, lang === "ar" ? "nameAr" : "nameEn") ||
                  t("systemName")}
              </strong>
              <small>{t(actor.portal)}</small>
            </div>
            <nav>
              {nav.map((n) => (
                <button
                  key={n.id}
                  className={active === n.id ? "active" : ""}
                  onClick={() => navigate(n.id)}
                >
                  <n.icon size={20} />
                  <span>{t(n.id)}</span>
                  {active === n.id && <ChevronLeft size={15} />}
                </button>
              ))}
            </nav>
            <div className="sidebar-footer">
              <div className="avatar">{actor.name?.slice(0, 1)}</div>
              <div>
                <strong>{actor.name}</strong>
                <small>
                  {actor.portal === "staff"
                    ? lang === "ar"
                      ? "فريق العيادة"
                      : "Clinic staff"
                    : t("guardian")}
                </small>
              </div>
              <button title={t("logout")} onClick={logout}>
                <LogOut size={18} />
              </button>
            </div>
          </aside>
          <div className="workspace">
            <header className="topbar">
              <button
                className="menu-button"
                title="Menu"
                onClick={() => setMobile(true)}
              >
                <Menu size={23} />
              </button>
              <div className="breadcrumb">
                <span>{t(actor.portal)}</span>
                <ChevronLeft size={14} />
                <strong>{t(active)}</strong>
              </div>
              <div className={"connection " + (!online ? "disconnected" : "")}>
                {online ? <Wifi size={15} /> : <WifiOff size={15} />}
                <span
                  className={live ? "live-indicator" : "live-reconnecting"}
                  title={
                    lang === "ar"
                      ? live
                        ? "التحديث المباشر متصل"
                        : "إعادة اتصال التحديث المباشر"
                      : live
                        ? "Live updates connected"
                        : "Reconnecting live updates"
                  }
                />
                <span>{t(online ? "online" : "offline")}</span>
              </div>
              {controls}
              {!actor.mustChangePassword &&
                (actor.portal === "staff" || policiesAcknowledged) && (
                  <Notifications />
                )}
            </header>
            <main className="workspace-main">
              {development && (
                <p className="development-banner">
                  {lang === "ar"
                    ? "وضع التطوير — بيانات اختبار معزولة، غير مخصص للمرضى الحقيقيين"
                    : "Development mode — isolated test data; do not use real patient information"}
                </p>
              )}
              <div className="page-heading">
                <div>
                  <p>
                    {new Intl.DateTimeFormat(
                      lang === "ar" ? "ar-EG" : "en-GB",
                      { dateStyle: "full", timeZone: "Africa/Cairo" },
                    ).format(new Date())}
                  </p>
                  <h1>{t(active)}</h1>
                </div>
                <div className="heading-actions">
                  <button onClick={() => setRefresh((x) => x + 1)}>
                    {t("refresh")}
                  </button>
                  <button onClick={() => setPassword(!password)}>
                    {t("changePassword")}
                  </button>
                </div>
              </div>
              {!online && (
                <p className="offline-banner" role="alert">
                  {t("offline")}
                </p>
              )}
              {actor.mustChangePassword || password ? (
                <PasswordChange
                  onDone={(result) => {
                    acceptAuth(result);
                    setPassword(false);
                  }}
                />
              ) : actor.portal === "guardian" && !policiesAcknowledged ? (
                <PolicyAcknowledgement onDone={acceptAuth} />
              ) : (
                <Content
                  key={actor.id + "|" + accessRevision}
                  page={active}
                  guardian={actor.portal === "guardian"}
                  clinic={clinic}
                />
              )}
            </main>
            <Attribution />
          </div>
        </div>
      )}
      {installHelp && (
        <Modal
          id="app-install-dialog"
          title={t("install")}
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
      {toast && (
        <div
          className={"toast " + (toast.error ? "error" : "")}
          role={toast.error ? "alert" : "status"}
        >
          {toast.error ? <ShieldCheck size={20} /> : <Check size={20} />}
          <span>{toast.message}</span>
          <button onClick={() => setToast(null)} aria-label="Close">
            <X size={16} />
          </button>
        </div>
      )}
    </AppContext.Provider>
  );
}
function Content({
  page,
  guardian,
  clinic,
}: {
  page: string;
  guardian: boolean;
  clinic: Row;
}) {
  switch (page) {
    case "dashboard":
      return <Dashboard />;
    case "patients":
      return <Patients />;
    case "appointments":
      return <Appointments guardian={guardian} clinic={clinic} />;
    case "queue":
      return <Queue clinic={clinic} />;
    case "clinical":
    case "records":
      return <Clinical guardian={guardian} />;
    case "tasks":
      return <Tasks />;
    case "results":
      return <Results />;
    case "finance":
      return <Finance guardian={guardian} clinic={clinic} />;
    case "stock":
      return <Stock />;
    case "chat":
      return <Chat guardian={guardian} />;
    case "reports":
      return <Reports />;
    case "settings":
      return <Settings />;
    case "children":
      return <GuardianChildren />;
    case "profile":
      return <Profile />;
    default:
      return null;
  }
}
function Attribution({ publicPage = false }: { publicPage?: boolean }) {
  const { lang, t } = React.useContext(AppContext);
  const [selected, setSelected] = useState<string | null>(null);
  const policies = useResource<Row[]>(selected ? "/public/policies" : null);
  const policy =
    policies.data?.find(
      (entry) => entry.kind === selected && entry.language === lang,
    ) || policies.data?.find((entry) => entry.kind === selected);
  const labels: Record<string, string> = {
    terms: t("terms"),
    privacy: t("privacy"),
    refund: lang === "ar" ? "الاسترداد" : "Refund",
  };
  return (
    <footer
      className={"attribution " + (publicPage ? "public-attribution" : "")}
    >
      <div className="footer-overview">
        <div className="footer-system">
          <strong>{t("systemName")}</strong>
          <p>
            {lang === "ar"
              ? "رعاية منظّمة، وسجل آمن."
              : "Organized care, a secure record."}
          </p>
          <div className="footer-metadata">
            <span>
              {t("version")} <bdi dir="ltr">{systemVersion}</bdi>
            </span>
            <span>
              {lang === "ar"
                ? "توقيت القاهرة · الجنيه المصري"
                : "Cairo time · EGP"}
            </span>
          </div>
        </div>
        <nav
          className="footer-policy-links"
          aria-label={lang === "ar" ? "سياسات العيادة" : "Clinic policies"}
        >
          {Object.entries(labels).map(([kind, label]) => (
            <button
              type="button"
              key={kind}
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
      </div>
      {selected && (
        <Modal
          id="clinic-footer-policy"
          title={policy?.title || labels[selected]}
          closeLabel={lang === "ar" ? "إغلاق السياسة" : "Close policy"}
          onClose={() => setSelected(null)}
        >
          <div className="footer-policy-content">
            {policies.loading ? (
              <p role="status">{t("loading")}</p>
            ) : policies.error ? (
              <div role="alert">
                <p>{policies.error}</p>
                <button type="button" onClick={policies.reload}>
                  {t("retry")}
                </button>
              </div>
            ) : policy ? (
              <>
                <span className="footer-policy-version">
                  {t("version")} <bdi>{policy.version}</bdi>
                </span>
                <p
                  className="policy-text"
                  lang={policy.language}
                  dir={policy.language === "ar" ? "rtl" : "ltr"}
                >
                  {policy.content}
                </p>
              </>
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
      <p className="footer-copyright">
        {lang === "ar"
          ? "تم تطوير نظام براكسيس أر إكس بواسطة "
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
    </footer>
  );
}
function Landing({ clinic }: { clinic: Row }) {
  const { lang, t } = React.useContext(AppContext);
  return (
    <div className="landing">
      <div className="hero">
        <div>
          {clinic.logo && (
            <img
              className="clinic-logo"
              src={clinic.logo}
              alt={field(clinic, lang === "ar" ? "nameAr" : "nameEn")}
            />
          )}
          <span className="eyebrow">
            <HeartPulse size={18} />
            {field(clinic, lang === "ar" ? "specialtyAr" : "specialtyEn") ? (
              <ClinicSpecialty clinic={clinic} lang={lang} />
            ) : (
              t("clinic")
            )}
          </span>
          <h1>
            {field(clinic, lang === "ar" ? "nameAr" : "nameEn") ||
              t("systemName")}
          </h1>
          {field(
            clinic,
            lang === "ar" ? "physicianNameAr" : "physicianNameEn",
          ) && (
            <p>
              {field(
                clinic,
                lang === "ar" ? "physicianNameAr" : "physicianNameEn",
              )}
            </p>
          )}
          <p>
            {lang === "ar"
              ? "كل ما يخص رعاية طفلك، في مكان واحد. تابع المواعيد والسجلات الطبية وتواصل مع فريق العيادة بأمان."
              : "Your child’s care, in one place. Manage appointments, view medical records and securely contact the clinic team."}
          </p>
          <div className="hero-actions">
            <a className="primary button" href={portalURL(clinic, "guardian")}>
              {t("guardian")}
              <ChevronLeft size={18} />
            </a>
            <a className="button" href={portalURL(clinic, "staff")}>
              {t("staff")}
            </a>
          </div>
          <ClinicContactDetails clinic={clinic} lang={lang} />
          <ClinicWeeklyHours clinic={clinic} lang={lang} />
        </div>
        <div className="hero-art">
          <div className="care-symbol">
            <HeartPulse size={78} />
          </div>
          <div className="orbit orbit-one">
            <Stethoscope />
          </div>
          <div className="orbit orbit-two">
            <ShieldCheck />
          </div>
          <div className="orbit orbit-three">
            <CalendarDays />
          </div>
          <p>
            {lang === "ar"
              ? "رعاية تبدأ بالاهتمام"
              : "Care begins with attention"}
          </p>
        </div>
      </div>
      <div className="landing-features">
        {[
          {
            icon: CalendarDays,
            title: lang === "ar" ? "مواعيد واضحة" : "Clear appointments",
            body:
              lang === "ar"
                ? "اختر من المواعيد المتاحة للعيادة."
                : "Choose from the clinic’s available time slots.",
          },
          {
            icon: Stethoscope,
            title: lang === "ar" ? "سجل طبي موثق" : "Documented care",
            body:
              lang === "ar"
                ? "اطّلع على السجلات الموقعة والنتائج المراجعة."
                : "View signed records and reviewed results.",
          },
          {
            icon: MessageCircle,
            title: lang === "ar" ? "تواصل آمن" : "Secure communication",
            body:
              lang === "ar"
                ? "تواصل مع الفريق من خلال حسابك المتحقق."
                : "Contact the team through your verified account.",
          },
        ].map((f) => (
          <Card key={f.title}>
            <f.icon size={24} />
            <h2>{f.title}</h2>
            <p>{f.body}</p>
          </Card>
        ))}
      </div>
      <Card title={t("policies")}>
        {(clinic.services || []).some((s: Row) => s.enabled) && (
          <div className="clinic-services">
            <h2>{lang === "ar" ? "خدمات العيادة" : "Clinic services"}</h2>
            {(clinic.services || [])
              .filter((s: Row) => s.enabled)
              .map((s: Row, i: number) => (
                <span className="badge" key={i}>
                  {field(s, lang === "ar" ? "nameAr" : "nameEn")}
                </span>
              ))}
          </div>
        )}
        {(clinic.policies || [])
          .filter((p: Row) => p.language === lang)
          .map((p: Row) => (
            <details key={p.id}>
              <summary>
                {p.title} · {t("version")} {p.version}
              </summary>
              <p className="policy-text">{p.content}</p>
            </details>
          ))}
      </Card>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
