import { useEffect, useId, useState } from "react";
import {
  Activity,
  AlertCircle,
  ChevronDown,
  CircleCheck,
  Cloud,
  Copy,
  Globe,
  LockKeyhole,
  Network,
  Settings2,
  UserRound,
  UsersRound,
} from "lucide-react";
import { ActionButton } from "../shared/action-button";
import {
  AdministrationSection,
  AdministrationStatus,
} from "./administration-design";
import { api, ApiError } from "../shared/api";
import Modal from "../shared/modal";
import { State, useApp, useResource } from "../shared/ui";
import {
  addressesChanged,
  advancedProblems,
  awaitingConnection,
  cloudflareRoutes,
  extractTunnelToken,
  normalizeAddress,
  normalizeSettings,
  payloadSettings,
  portalLinks,
  settingsProblem,
  type InternetAccessSettings,
  type InternetAccessView,
  type ProbeResult,
} from "./internet-access-model";
import "./internet-access.css";

type Text = [string, string];
type AddressField = "address" | "staffAddress" | "guardianAddress";

const problemText: Record<string, Text> = {
  address_required: [
    "أدخل عنوانًا لكل بوابة مفعّلة.",
    "Enter an address for each enabled portal.",
  ],
  address_invalid: [
    "العنوان غير صالح. اكتب اسم النطاق فقط، مثل clinic.example.com.",
    "The address is not valid. Enter the domain name only, such as clinic.example.com.",
  ],
  addresses_identical: [
    "يجب أن يختلف العنوانان.",
    "The two addresses must be different.",
  ],
  port_invalid: [
    "المنفذ المحلي يجب أن يكون بين 1024 و65535.",
    "The local port must be between 1024 and 65535.",
  ],
  access_incomplete: [
    "أدخل مُصدِر Cloudflare Access ورمز التطبيق معًا، أو اترك الخانتين فارغتين.",
    "Enter both the Cloudflare Access issuer and the application audience, or leave both empty.",
  ],
  access_issuer_invalid: [
    "مُصدِر Access يجب أن يكون بالشكل https://team.cloudflareaccess.com.",
    "The Access issuer must look like https://team.cloudflareaccess.com.",
  ],
  access_audience_invalid: [
    "رمز تطبيق Access غير صالح. انسخه كما هو من تطبيق Access في Cloudflare.",
    "The Access application audience is not valid. Copy it exactly from the Access application in Cloudflare.",
  ],
};

// How often the page re-reads the connector state while it is connecting.
const statusRefreshMs = 4_000;

const errorTexts: Record<string, Text> = {
  invalid_credentials: ["كلمة المرور غير صحيحة.", "The password is incorrect."],
  invalid_tunnel_token: [
    "رمز النفق غير صالح. انسخه من صفحة النفق في Cloudflare.",
    "The tunnel token is not valid. Copy it from the tunnel page in Cloudflare.",
  ],
  invalid_configuration: [
    "راجع العناوين والمنفذ المحلي وإعدادات Cloudflare Access.",
    "Check the addresses, the local port and the Cloudflare Access settings.",
  ],
  internet_access_unavailable: [
    "الوصول عبر الإنترنت غير متاح في وضع التطوير.",
    "Internet access is unavailable in development mode.",
  ],
  internet_access_local_only: [
    "يمكن تغيير هذه الإعدادات من داخل شبكة العيادة فقط.",
    "These settings can be changed only from inside the clinic network.",
  ],
  conflict: [
    "غيّر شخص آخر هذه الإعدادات. حدّث الصفحة وأعد المحاولة.",
    "Someone else changed these settings. Refresh and try again.",
  ],
  rate_limited: [
    "محاولات كثيرة. انتظر بضع دقائق ثم أعد المحاولة.",
    "Too many attempts. Wait a few minutes and try again.",
  ],
  tunnel_token_write_failed: [
    "حُفظت الإعدادات لكن تعذّر حفظ رمز النفق على هذا الجهاز. أعد إدخاله.",
    "Settings were saved but the tunnel token could not be stored on this computer. Enter it again.",
  ],
};

const portalOptions = [
  {
    key: "staff",
    enabled: "staffEnabled",
    icon: UserRound,
    label: ["بوابة الفريق", "Staff Portal"],
    copyLabel: ["نسخ رابط بوابة الفريق", "Copy staff portal link"],
  },
  {
    key: "guardian",
    enabled: "guardianEnabled",
    icon: UsersRound,
    label: ["بوابة ولي الأمر", "Guardian Portal"],
    copyLabel: ["نسخ رابط بوابة ولي الأمر", "Copy guardian portal link"],
  },
] as const;

function connectionState(view: InternetAccessView): {
  label: Text;
  detail?: Text;
  tone?: "success" | "warning" | "danger";
} {
  const { status, value } = view;
  if (status.invalidConfiguration)
    return {
      label: ["الإعدادات بحاجة إلى مراجعة", "Settings Need Attention"],
      detail: [
        "الإعدادات المحفوظة تالفة، والوصول متوقف. راجعها واحفظها من جديد.",
        "The saved settings are damaged, so access is off. Review them and save again.",
      ],
      tone: "danger",
    };
  if (!status.available) return { label: ["غير متاح", "Unavailable"] };
  if (!value.staffEnabled && !value.guardianEnabled)
    return {
      label: ["متوقف", "Off"],
      detail: ["كلتا البوابتين متوقفتان.", "Both portals are turned off."],
    };
  if (status.listener === "port_unavailable")
    return {
      label: ["المنفذ غير متاح", "Port Unavailable"],
      detail: [
        "المنفذ المحلي مستخدم من برنامج آخر.",
        "The local port is used by another program.",
      ],
      tone: "danger",
    };
  if (!status.token.configured)
    return {
      label: ["يتطلب رمز النفق", "Tunnel Token Required"],
      detail: [
        "أضف رمز النفق لبدء الاتصال.",
        "Add the tunnel token to connect.",
      ],
      tone: "warning",
    };
  if (status.connectorError)
    return {
      label: ["أداة الاتصال غير متاحة", "Connector Unavailable"],
      detail: [
        "أداة الاتصال غير متاحة في هذا الإصدار.",
        "The connector is not available in this build.",
      ],
      tone: "danger",
    };
  if (status.tunnel.state === "connected")
    return {
      label: [
        `متصل (${status.tunnel.connections} اتصالات)`,
        `Connected (${status.tunnel.connections} connections)`,
      ],
      tone: "success",
    };
  if (status.tunnel.state === "failed")
    return { label: ["فشل الاتصال", "Connection Failed"], tone: "danger" };
  return { label: ["جارٍ الاتصال…", "Connecting…"], tone: "warning" };
}

export function InternetAccess() {
  const { lang, notify, online } = useApp();
  const ar = lang === "ar";
  const t = (value: readonly [string, string]) => value[ar ? 0 : 1];
  const confirmFormId = useId();
  const testHintId = useId();
  const resource = useResource<InternetAccessView>(
    "/staff/settings/internet-access",
  );
  const view = resource.data;
  const [draft, setDraft] = useState<InternetAccessSettings | null>(null);
  const [token, setToken] = useState("");
  const [removeToken, setRemoveToken] = useState(false);
  const [confirming, setConfirming] = useState<null | "save" | "off">(null);
  const [password, setPassword] = useState("");
  const [operation, setOperation] = useState<"save" | "test" | null>(null);
  const [probe, setProbe] = useState<{
    version: number;
    results: ProbeResult[];
  } | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const busy = operation !== null;
  useEffect(() => {
    if (view) setDraft(view.value);
  }, [view?.version]);
  // While the connector is starting or recovering, keep the status current
  // without touching the form (the draft only resets on a new version).
  const waiting = !!view && awaitingConnection(view);
  useEffect(() => {
    if (!waiting || !online || resource.fetching) return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") resource.reload();
    }, statusRefreshMs);
    return () => window.clearTimeout(timer);
  }, [waiting, online, resource.fetching, resource.data]);
  // Inputs keep the raw text (so "clinic." can be typed); everything derived
  // from the form uses the normalized host names.
  const normalized = draft ? normalizeSettings(draft) : null;
  const problem = normalized ? settingsProblem(normalized) : null;
  const locked = !view?.canChange;
  const changedAddresses =
    !!view && !!normalized && addressesChanged(view.value, normalized);
  const set = (patch: Partial<InternetAccessSettings>) =>
    setDraft((d) => (d ? { ...d, ...patch } : d));
  const tidy = (field: AddressField, value: string) =>
    set({ [field]: normalizeAddress(value) });
  const advancedProblem = !!problem && advancedProblems.includes(problem);
  useEffect(() => {
    if (advancedProblem) setAdvancedOpen(true);
  }, [advancedProblem]);
  const errorText = (code: string, fallback: Text) =>
    t(errorTexts[code] || fallback);
  const saveFailed: Text = ["تعذر الحفظ.", "Could not save."];
  const testFailed: Text = [
    "تعذر اختبار الاتصال. أعد المحاولة بعد قليل.",
    "Could not test the connection. Try again shortly.",
  ];

  async function submit(kind: "save" | "off") {
    if (!normalized || !view || busy || !password) return;
    setOperation("save");
    try {
      const value =
        kind === "off"
          ? { ...view.value, staffEnabled: false, guardianEnabled: false }
          : normalized;
      await api("/staff/settings/internet-access", "PUT", {
        version: view.version,
        currentPassword: password,
        value: payloadSettings(value),
        ...(kind === "save" && token
          ? { token: extractTunnelToken(token) }
          : {}),
        ...(kind === "save" && removeToken ? { removeToken: true } : {}),
      });
      setConfirming(null);
      setPassword("");
      setToken("");
      setRemoveToken(false);
      setProbe(null);
      notify(
        t([
          "تم حفظ إعدادات الوصول عبر الإنترنت.",
          "Internet access settings saved.",
        ]),
      );
      resource.reload();
    } catch (error) {
      notify(
        errorText(error instanceof ApiError ? error.code : "", saveFailed),
        true,
      );
    } finally {
      setOperation(null);
    }
  }

  async function runConnectionTest() {
    if (!view || busy) return;
    setOperation("test");
    setProbe(null);
    try {
      const result = await api<{ results: ProbeResult[] }>(
        "/staff/settings/internet-access/test",
        "POST",
        {},
      );
      setProbe({ version: view.version, results: result.results });
    } catch (error) {
      notify(
        errorText(error instanceof ApiError ? error.code : "", testFailed),
        true,
      );
    } finally {
      setOperation(null);
    }
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      notify(t(["تم نسخ الرابط.", "Link copied."]));
    } catch {
      notify(
        t([
          "تعذر النسخ. يمكنك تحديد الرابط ونسخه يدويًا.",
          "Could not copy. Select the link and copy it manually.",
        ]),
        true,
      );
    }
  }

  const probeText = (r: ProbeResult) =>
    ({
      ok: t([
        `${r.host} يصل إلى هذه العيادة.`,
        `${r.host} reaches this clinic.`,
      ]),
      access_protected: t([
        `${r.host} محمي بـ Cloudflare Access، ولا يمكن التحقق من وجهته تلقائيًا.`,
        `${r.host} is protected by Cloudflare Access, so its destination cannot be checked automatically.`,
      ]),
      tunnel_not_connected: t([
        `${r.host} مسجّل في Cloudflare لكن النفق غير متصل.`,
        `${r.host} is set up in Cloudflare but the tunnel is not connected.`,
      ]),
      wrong_destination: t([
        `${r.host} يصل إلى خادم آخر. راجع عنوان الخدمة في Cloudflare.`,
        `${r.host} reaches a different server. Check the service address in Cloudflare.`,
      ]),
      unreachable: t([
        `تعذر الوصول إلى ${r.host}. راجع إعداد DNS في Cloudflare.`,
        `${r.host} could not be reached. Check its DNS setup in Cloudflare.`,
      ]),
    })[r.result];

  // Keep the shared loading and retry states while the settings are fetched.
  if (!view || !draft || !normalized)
    return (
      <State resource={resource}>
        <></>
      </State>
    );

  const connection = connectionState(view);
  const links = portalLinks(normalized);
  const savedLinks = portalLinks(view.value);
  const routes = cloudflareRoutes(normalized);
  const canTest =
    view.status.available && !!(savedLinks.staff || savedLinks.guardian);
  const results = probe?.version === view.version ? probe.results : null;
  const hasPreviewLinks = portalOptions.some(
    ({ key }) => links[key] && links[key] !== savedLinks[key],
  );
  const localOnly = view.blockedCode === "internet_access_local_only";
  const canTurnOff =
    locked &&
    localOnly &&
    (view.value.staffEnabled || view.value.guardianEnabled);
  const unavailable = view.blockedCode === "internet_access_unavailable";
  const tokenStatus = view.status.token;

  const addressInput = (
    field: AddressField,
    label: Text,
    placeholder: string,
  ) => (
    <label className="field">
      <span>{t(label)}</span>
      <input
        dir="ltr"
        value={draft[field] || ""}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        disabled={locked}
        onChange={(e) => set({ [field]: e.target.value })}
        onBlur={(e) => tidy(field, e.target.value)}
      />
    </label>
  );

  return (
    <div className="internet-access" dir={ar ? "rtl" : "ltr"}>
      <section className="internet-access-card internet-access-status">
        <div className="internet-access-status-header">
          <div className="internet-access-status-main">
            <span
              className="internet-access-icon internet-access-status-icon"
              aria-hidden="true"
            >
              <Globe size={25} />
            </span>
            <div>
              <h3>{t(["حالة الاتصال", "Connection Status"])}</h3>
              <div className="internet-access-state" role="status">
                <AdministrationStatus tone={connection.tone}>
                  {t(connection.label)}
                </AdministrationStatus>
                {connection.detail && <p>{t(connection.detail)}</p>}
              </div>
            </div>
          </div>
          <div className="internet-access-test">
            <ActionButton
              action="confirm"
              type="button"
              icon={<Activity size={17} aria-hidden="true" />}
              busy={operation === "test"}
              disabled={!online || busy || !canTest}
              aria-describedby={
                canTest || view.canChange ? testHintId : undefined
              }
              onClick={runConnectionTest}
            >
              {t(["اختبار الاتصال", "Test Connection"])}
            </ActionButton>
            {(canTest || view.canChange) && (
              <p id={testHintId}>
                {canTest
                  ? t([
                      "يفحص عناوين البوابات المحفوظة.",
                      "Tests the saved portal addresses.",
                    ])
                  : t([
                      "احفظ عنوان بوابة مفعّلة لإجراء الاختبار.",
                      "Save an enabled portal with a public address to run the test.",
                    ])}
              </p>
            )}
          </div>
        </div>

        {view.status.tunnel.lastError &&
          view.status.tunnel.state !== "connected" && (
            <p className="internet-access-error internet-access-tunnel-error">
              <AlertCircle size={17} aria-hidden="true" />
              <bdi>{view.status.tunnel.lastError}</bdi>
            </p>
          )}
        <div className="internet-access-test-results" aria-live="polite">
          {results?.length ? (
            <ul className="internet-access-probe">
              {results.map((result) => (
                <li key={result.host} data-result={result.result}>
                  {result.result === "ok" ? (
                    <CircleCheck size={17} aria-hidden="true" />
                  ) : (
                    <AlertCircle size={17} aria-hidden="true" />
                  )}
                  <span>{probeText(result)}</span>
                </li>
              ))}
            </ul>
          ) : (
            results && (
              <p className="internet-access-empty">
                {t([
                  "لا توجد عناوين محفوظة للاختبار.",
                  "There are no saved addresses to test.",
                ])}
              </p>
            )
          )}
        </div>
      </section>

      {(localOnly || unavailable) && (
        <div className="internet-access-notice" role="status">
          <LockKeyhole size={18} aria-hidden="true" />
          <p>
            {unavailable
              ? t([
                  "هذه الميزة غير متاحة في وضع التطوير.",
                  "This feature is unavailable in development mode.",
                ])
              : canTurnOff
                ? t([
                    "يمكن تغيير هذه الإعدادات من داخل شبكة العيادة فقط. يمكنك إيقاف الوصول من هنا.",
                    "These settings can be changed only from inside the clinic network. You can turn access off from here.",
                  ])
                : t([
                    "يمكن تغيير هذه الإعدادات من داخل شبكة العيادة فقط.",
                    "These settings can be changed only from inside the clinic network.",
                  ])}
          </p>
        </div>
      )}

      <div className="internet-access-settings">
        <AdministrationSection
          className="internet-access-card"
          title={
            <>
              <span className="internet-access-icon" aria-hidden="true">
                <Network size={19} />
              </span>
              {t(["العناوين والبوابات", "Addresses and Portals"])}
            </>
          }
        >
          <fieldset className="internet-access-modes" disabled={locked}>
            <legend>{t(["نمط العنوان", "Address Mode"])}</legend>
            <div className="internet-access-mode-options">
              <label>
                <input
                  type="radio"
                  name="internet-mode"
                  checked={draft.mode === "single"}
                  onChange={() => set({ mode: "single" })}
                />
                <span>
                  <strong>{t(["عنوان واحد", "One Address"])}</strong>
                  <small>
                    {t([
                      "نطاق مشترك للبوابتين",
                      "A shared domain for both portals",
                    ])}
                  </small>
                </span>
              </label>
              <label>
                <input
                  type="radio"
                  name="internet-mode"
                  checked={draft.mode === "split"}
                  onChange={() => set({ mode: "split" })}
                />
                <span>
                  <strong>{t(["نطاقان فرعيان", "Two Subdomains"])}</strong>
                  <small>
                    {t(["نطاق فرعي لكل بوابة", "A subdomain for each portal"])}
                  </small>
                </span>
              </label>
            </div>
          </fieldset>
          <div className="internet-access-addresses">
            {draft.mode === "single" ? (
              addressInput(
                "address",
                ["العنوان العام", "Public Address"],
                "clinic.example.com",
              )
            ) : (
              <>
                {addressInput(
                  "staffAddress",
                  ["عنوان الفريق", "Staff Address"],
                  "staff.example.com",
                )}
                {addressInput(
                  "guardianAddress",
                  ["عنوان أولياء الأمور", "Guardian Address"],
                  "parents.example.com",
                )}
              </>
            )}
            {problem && !advancedProblem && (
              <p className="internet-access-error" role="alert">
                {t(problemText[problem])}
              </p>
            )}
          </div>
          <div className="internet-access-portals">
            <h4>
              {t(["البوابات المتاحة عبر الإنترنت", "Portals Available Online"])}
            </h4>
            {hasPreviewLinks && (
              <p className="internet-access-help">
                {t([
                  "احفظ الإعدادات لتطبيق هذه الروابط.",
                  "Save settings to apply these links.",
                ])}
              </p>
            )}
            {portalOptions.map(
              ({ key, enabled, icon: Icon, label, copyLabel }) => {
                const url = links[key];
                return (
                  <div className="internet-access-portal" key={key}>
                    <label className="system-toggle">
                      <Icon size={18} aria-hidden="true" />
                      <span>{t(label)}</span>
                      <input
                        type="checkbox"
                        role="switch"
                        checked={draft[enabled]}
                        disabled={locked}
                        onChange={(e) => set({ [enabled]: e.target.checked })}
                      />
                    </label>
                    {url && (
                      <div className="internet-access-portal-link">
                        <bdi dir="ltr">{url}</bdi>
                        <button
                          type="button"
                          aria-label={t(copyLabel)}
                          onClick={() => copyLink(url)}
                        >
                          <Copy size={16} aria-hidden="true" />
                          <span>{t(["نسخ", "Copy"])}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              },
            )}
          </div>
        </AdministrationSection>

        <div className="internet-access-connector">
          <AdministrationSection
            className="internet-access-card"
            title={
              <>
                <span className="internet-access-icon" aria-hidden="true">
                  <Cloud size={19} />
                </span>
                {t(["إعداد Cloudflare", "Cloudflare Setup"])}
              </>
            }
          >
            <div className="internet-access-token">
              <label className="field">
                <span>{t(["رمز النفق", "Tunnel Token"])}</span>
                <input
                  type="password"
                  autoComplete="off"
                  placeholder={t([
                    "الصق رمز النفق أو أمر التثبيت",
                    "Paste the tunnel token or install command",
                  ])}
                  value={token}
                  disabled={locked}
                  onChange={(e) => {
                    setToken(e.target.value);
                    setRemoveToken(false);
                  }}
                />
              </label>
              <p className="internet-access-token-status">
                <AdministrationStatus
                  tone={tokenStatus.configured ? "success" : "neutral"}
                >
                  {tokenStatus.configured
                    ? t(["الرمز محفوظ", "Token Saved"])
                    : t(["الرمز غير محفوظ", "Token Not Set"])}
                </AdministrationStatus>
                {tokenStatus.configured && tokenStatus.tunnelId && (
                  <bdi dir="ltr">{tokenStatus.tunnelId}</bdi>
                )}
              </p>
              {tokenStatus.configured && (
                <label className="check internet-access-token-removal">
                  <input
                    type="checkbox"
                    checked={removeToken}
                    disabled={locked}
                    onChange={(e) => {
                      setRemoveToken(e.target.checked);
                      setToken("");
                    }}
                  />
                  <span>
                    {t([
                      "إزالة الرمز من هذا الجهاز",
                      "Remove the Token From This Computer",
                    ])}
                  </span>
                </label>
              )}
            </div>
            <div className="internet-access-cloud-routes">
              <h4>{t(["عناوين النفق العامة", "Tunnel Public Hostnames"])}</h4>
              {routes.length ? (
                <>
                  <p className="internet-access-help">
                    {t([
                      "أضف هذه العناوين والخدمات في صفحة النفق داخل Cloudflare.",
                      "Add these hostnames and services on the tunnel page in Cloudflare.",
                    ])}
                  </p>
                  <table className="internet-access-routes">
                    <thead>
                      <tr>
                        <th scope="col">
                          {t(["العنوان العام", "Public Hostname"])}
                        </th>
                        <th scope="col">{t(["الخدمة", "Service"])}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {routes.map((route) => (
                        <tr key={route.host}>
                          <td>
                            <bdi dir="ltr">{route.host}</bdi>
                          </td>
                          <td>
                            <bdi dir="ltr">{route.service}</bdi>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : (
                <p className="internet-access-empty">
                  {t([
                    "فعّل بوابة وأدخل عنوانها العام لعرض قيم Cloudflare هنا.",
                    "Enable a portal and enter its public address to see the Cloudflare values here.",
                  ])}
                </p>
              )}
            </div>
          </AdministrationSection>
          <details
            className="internet-access-card internet-access-advanced"
            open={advancedOpen}
            onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
          >
            <summary>
              <span className="internet-access-icon" aria-hidden="true">
                <Settings2 size={19} />
              </span>
              <span className="internet-access-advanced-title">
                <strong>{t(["إعدادات متقدمة", "Advanced Settings"])}</strong>
                <small>
                  {t([
                    "المنفذ المحلي وإعدادات Cloudflare Access",
                    "Local port and Cloudflare Access",
                  ])}
                </small>
              </span>
              <ChevronDown size={18} aria-hidden="true" />
            </summary>
            <div className="internet-access-advanced-fields">
              {problem && advancedProblem && (
                <p className="internet-access-error" role="alert">
                  {t(problemText[problem])}
                </p>
              )}
              <label className="field">
                <span>{t(["المنفذ المحلي", "Local Port"])}</span>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  placeholder="9081"
                  value={draft.localPort}
                  disabled={locked}
                  onChange={(e) => set({ localPort: Number(e.target.value) })}
                />
              </label>
              <label className="field">
                <span>
                  {t([
                    "مُصدِر Cloudflare Access (اختياري)",
                    "Cloudflare Access Issuer (Optional)",
                  ])}
                </span>
                <input
                  dir="ltr"
                  value={draft.access?.issuer || ""}
                  placeholder="https://team.cloudflareaccess.com"
                  spellCheck={false}
                  disabled={locked}
                  onChange={(e) =>
                    set({
                      access: {
                        issuer: e.target.value.trim(),
                        audience: draft.access?.audience || "",
                      },
                    })
                  }
                />
              </label>
              <label className="field">
                <span>
                  {t([
                    "رمز تطبيق Access ‏(AUD)",
                    "Access Application Audience (AUD)",
                  ])}
                </span>
                <input
                  dir="ltr"
                  value={draft.access?.audience || ""}
                  placeholder={t([
                    "انسخه من تطبيق Access في Cloudflare",
                    "Copy it from the Access application in Cloudflare",
                  ])}
                  spellCheck={false}
                  disabled={locked}
                  onChange={(e) =>
                    set({
                      access: {
                        issuer: draft.access?.issuer || "",
                        audience: e.target.value.trim(),
                      },
                    })
                  }
                />
              </label>
            </div>
          </details>
        </div>
      </div>

      {(view.canChange || canTurnOff) && (
        <div className="internet-access-actions">
          {view.canChange ? (
            <ActionButton
              action="save"
              type="button"
              disabled={!online || busy || !!problem}
              onClick={() => setConfirming("save")}
            >
              {t(["حفظ", "Save"])}
            </ActionButton>
          ) : (
            <ActionButton
              action="lock"
              type="button"
              disabled={!online || busy}
              onClick={() => setConfirming("off")}
            >
              {t(["إيقاف الوصول عبر الإنترنت", "Turn Off Internet Access"])}
            </ActionButton>
          )}
        </div>
      )}

      {confirming && (
        <Modal
          title={t(["تأكيد التغيير", "Confirm Change"])}
          subtitle={t([
            "أدخل كلمة المرور لتأكيد تغيير إعدادات الوصول",
            "Enter your password to confirm the access change",
          ])}
          onClose={() => {
            setConfirming(null);
            setPassword("");
          }}
          closeLabel={t(["إغلاق", "Close"])}
          footer={
            <div className="internet-access-confirm-actions">
              <ActionButton
                action="confirm"
                type="submit"
                form={confirmFormId}
                primary
                busy={operation === "save"}
                disabled={!online || !password || busy}
              >
                {t(["تأكيد", "Confirm"])}
              </ActionButton>
            </div>
          }
        >
          {confirming === "save" && changedAddresses && (
            <div className="internet-access-warning" role="alert">
              <p>
                {t([
                  "كل من سجّل الدخول عبر العنوان القديم سيحتاج إلى تسجيل الدخول مجددًا.",
                  "Everyone signed in will need to sign in again.",
                ])}
              </p>
              <p>
                {t([
                  "التطبيق المثبّت على الهواتف يجب إعادة تثبيته من العنوان الجديد.",
                  "The installed app must be reinstalled from the new address.",
                ])}
              </p>
              <p>
                {t([
                  "الروابط المطبوعة أو المرسلة ستتغير. سيُحوَّل العنوان القديم للجديد ما دام يشير إلى العيادة في Cloudflare.",
                  "Printed or shared links change. The old address redirects to the new one while it still points to the clinic in Cloudflare.",
                ])}
              </p>
            </div>
          )}
          {confirming === "off" && (
            <p>
              {t([
                "سيتوقف الوصول عبر الإنترنت فورًا، وقد ينقطع اتصالك الحالي.",
                "Internet access stops immediately, and your current connection may drop.",
              ])}
            </p>
          )}
          <form
            id={confirmFormId}
            onSubmit={(e) => {
              e.preventDefault();
              if (online) void submit(confirming);
            }}
          >
            <label className="field">
              <span>{t(["كلمة المرور الحالية", "Current Password"])}</span>
              <input
                type="password"
                autoComplete="current-password"
                placeholder={t(["أدخل كلمة مرورك", "Enter your password"])}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          </form>
        </Modal>
      )}
    </div>
  );
}
