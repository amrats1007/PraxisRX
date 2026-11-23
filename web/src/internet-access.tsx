import { useEffect, useMemo, useState } from "react";
import { Activity } from "lucide-react";
import { ActionButton } from "./action-button";
import { AdministrationSection } from "./administration-design";
import { api, ApiError } from "./api";
import Modal from "./modal";
import { State, useApp, useResource } from "./ui";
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
    "محاولات كثيرة. انتظر دقيقة ثم أعد المحاولة.",
    "Too many attempts. Wait a minute and try again.",
  ],
  tunnel_token_write_failed: [
    "حُفظت الإعدادات لكن تعذّر حفظ رمز النفق على هذا الجهاز. أعد إدخاله.",
    "Settings were saved but the tunnel token could not be stored on this computer. Enter it again.",
  ],
};

export function InternetAccess() {
  const { lang, notify, online } = useApp();
  const ar = lang === "ar";
  const t = (value: Text) => value[ar ? 0 : 1];
  const resource = useResource<InternetAccessView>(
    "/staff/settings/internet-access",
  );
  const view = resource.data;
  const [draft, setDraft] = useState<InternetAccessSettings | null>(null);
  const [token, setToken] = useState("");
  const [removeToken, setRemoveToken] = useState(false);
  const [confirming, setConfirming] = useState<null | "save" | "off">(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState<ProbeResult[] | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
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
  const links = normalized ? portalLinks(normalized) : {};
  const routes = normalized ? cloudflareRoutes(normalized) : [];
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
    if (!normalized || !view) return;
    setBusy(true);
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
      setBusy(false);
    }
  }

  async function runConnectionTest() {
    setBusy(true);
    try {
      const result = await api<{ results: ProbeResult[] }>(
        "/staff/settings/internet-access/test",
        "POST",
        {},
      );
      setProbe(result.results);
    } catch (error) {
      notify(
        errorText(error instanceof ApiError ? error.code : "", testFailed),
        true,
      );
    } finally {
      setBusy(false);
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

  const stateText = useMemo(() => {
    const s = view?.status;
    if (s?.invalidConfiguration)
      return t([
        "الإعدادات المحفوظة تالفة، والوصول متوقف. راجعها واحفظها من جديد.",
        "The saved settings are damaged, so access is off. Review them and save again.",
      ]);
    if (!s || (!view?.value.staffEnabled && !view?.value.guardianEnabled))
      return t(["متوقف", "Off"]);
    if (s.listener === "port_unavailable")
      return t([
        "المنفذ المحلي مستخدم من برنامج آخر.",
        "The local port is used by another program.",
      ]);
    if (!s.token.configured)
      return t([
        "أضف رمز النفق لبدء الاتصال.",
        "Add the tunnel token to connect.",
      ]);
    if (s.connectorError)
      return t([
        "أداة الاتصال غير متاحة في هذا الإصدار.",
        "The connector is not available in this build.",
      ]);
    if (s.tunnel.state === "connected")
      return t([
        `متصل (${s.tunnel.connections} اتصالات)`,
        `Connected (${s.tunnel.connections} connections)`,
      ]);
    if (s.tunnel.state === "failed")
      return t(["فشل الاتصال", "Connection Failed"]);
    return t(["جارٍ الاتصال…", "Connecting…"]);
  }, [view, lang]);

  // Loading and failed loads use the shared state panel (spinner, or the
  // error with Retry) instead of an empty page.
  if (!view || !draft)
    return (
      <State resource={resource}>
        <></>
      </State>
    );
  const addressInput = (
    field: AddressField,
    label: Text,
    placeholder: string,
  ) => (
    <label>
      {t(label)}
      <input
        value={draft[field] || ""}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => set({ [field]: e.target.value })}
        onBlur={(e) => tidy(field, e.target.value)}
      />
    </label>
  );
  return (
    <div className="internet-access" dir={ar ? "rtl" : "ltr"}>
      {view.blockedCode === "internet_access_local_only" && (
        <p className="internet-access-notice" role="status">
          {t([
            "يمكن تغيير هذه الإعدادات من داخل شبكة العيادة فقط. يمكنك إيقاف الوصول من هنا.",
            "These settings can be changed only from inside the clinic network. You can turn access off from here.",
          ])}
        </p>
      )}
      {view.blockedCode === "internet_access_unavailable" && (
        <p className="internet-access-notice" role="status">
          {t([
            "هذه الميزة غير متاحة في وضع التطوير.",
            "This feature is unavailable in development mode.",
          ])}
        </p>
      )}
      <AdministrationSection
        title={t(["الحالة", "Status"])}
        description={stateText}
        actions={
          <ActionButton
            action="confirm"
            icon={<Activity size={17} aria-hidden="true" />}
            disabled={!online || busy || routes.length === 0}
            onClick={runConnectionTest}
          >
            {t(["اختبار الاتصال", "Test Connection"])}
          </ActionButton>
        }
      >
        {view.status.tunnel.lastError &&
          view.status.tunnel.state !== "connected" && (
            <p className="internet-access-error">
              <bdi>{view.status.tunnel.lastError}</bdi>
            </p>
          )}
        {probe && (
          <ul className="internet-access-probe">
            {probe.map((r) => (
              <li key={r.host} data-result={r.result}>
                {probeText(r)}
              </li>
            ))}
          </ul>
        )}
      </AdministrationSection>

      <fieldset disabled={locked} className="internet-access-form">
        <AdministrationSection
          title={t(["نمط العنوان", "Address Mode"])}
          description={t([
            "عنوان واحد للبوابتين، أو نطاق فرعي لكل بوابة.",
            "One address for both portals, or a subdomain for each portal.",
          ])}
        >
          <label>
            <input
              type="radio"
              name="internet-mode"
              checked={draft.mode === "single"}
              onChange={() => set({ mode: "single" })}
            />
            {t(["عنوان واحد", "One Address"])}
          </label>
          <label>
            <input
              type="radio"
              name="internet-mode"
              checked={draft.mode === "split"}
              onChange={() => set({ mode: "split" })}
            />
            {t(["نطاقان فرعيان", "Two Subdomains"])}
          </label>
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
        </AdministrationSection>

        <AdministrationSection title={t(["البوابات", "Portals"])}>
          <label>
            <input
              type="checkbox"
              checked={draft.staffEnabled}
              onChange={(e) => set({ staffEnabled: e.target.checked })}
            />
            {t(["بوابة الفريق", "Staff Portal"])}
          </label>
          <label>
            <input
              type="checkbox"
              checked={draft.guardianEnabled}
              onChange={(e) => set({ guardianEnabled: e.target.checked })}
            />
            {t(["بوابة ولي الأمر", "Guardian Portal"])}
          </label>
          {(links.staff || links.guardian) && (
            <ul className="internet-access-links">
              {links.staff && (
                <li>
                  {t(["رابط الفريق:", "Staff link:"])} <bdi>{links.staff}</bdi>
                </li>
              )}
              {links.guardian && (
                <li>
                  {t(["رابط أولياء الأمور:", "Guardian link:"])}{" "}
                  <bdi>{links.guardian}</bdi>
                </li>
              )}
            </ul>
          )}
        </AdministrationSection>

        <AdministrationSection
          title={t(["رمز النفق", "Tunnel Token"])}
          description={
            view.status.token.configured
              ? t([
                  `مضبوط للنفق ${view.status.token.tunnelId}`,
                  `Set for tunnel ${view.status.token.tunnelId}`,
                ])
              : t(["غير مضبوط", "Not set"])
          }
        >
          <label>
            {t(["رمز النفق", "Tunnel Token"])}
            <input
              type="password"
              autoComplete="off"
              placeholder={t([
                "الصق رمز النفق أو أمر التثبيت",
                "Paste the tunnel token or install command",
              ])}
              value={token}
              onChange={(e) => {
                setToken(e.target.value);
                setRemoveToken(false);
              }}
            />
          </label>
          {view.status.token.configured && (
            <label>
              <input
                type="checkbox"
                checked={removeToken}
                onChange={(e) => {
                  setRemoveToken(e.target.checked);
                  setToken("");
                }}
              />
              {t([
                "إزالة الرمز من هذا الجهاز",
                "Remove the Token From This Computer",
              ])}
            </label>
          )}
        </AdministrationSection>

        <AdministrationSection
          title={t(["إعداد Cloudflare", "Cloudflare Setup"])}
          description={t([
            "في صفحة النفق داخل Cloudflare أضف هذه العناوين العامة بنفس القيم.",
            "In the tunnel page in Cloudflare, add these public hostnames with the same values.",
          ])}
        >
          <table className="internet-access-routes">
            <thead>
              <tr>
                <th>{t(["العنوان العام", "Public Hostname"])}</th>
                <th>{t(["الخدمة", "Service"])}</th>
              </tr>
            </thead>
            <tbody>
              {routes.map((route) => (
                <tr key={route.host}>
                  <td>
                    <bdi>{route.host}</bdi>
                  </td>
                  <td>
                    <bdi>{route.service}</bdi>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </AdministrationSection>

        <details
          className="internet-access-advanced"
          open={advancedOpen}
          onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
        >
          <summary>{t(["إعدادات متقدمة", "Advanced Settings"])}</summary>
          {problem && advancedProblem && (
            <p className="internet-access-error" role="alert">
              {t(problemText[problem])}
            </p>
          )}
          <label>
            {t(["المنفذ المحلي", "Local Port"])}
            <input
              type="number"
              min={1024}
              max={65535}
              placeholder="9081"
              value={draft.localPort}
              onChange={(e) => set({ localPort: Number(e.target.value) })}
            />
          </label>
          <label>
            {t([
              "مُصدِر Cloudflare Access (اختياري)",
              "Cloudflare Access Issuer (Optional)",
            ])}
            <input
              value={draft.access?.issuer || ""}
              placeholder="https://team.cloudflareaccess.com"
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
          <label>
            {t([
              "رمز تطبيق Access ‏(AUD)",
              "Access Application Audience (AUD)",
            ])}
            <input
              value={draft.access?.audience || ""}
              placeholder={t([
                "انسخه من تطبيق Access في Cloudflare",
                "Copy it from the Access application in Cloudflare",
              ])}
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
        </details>
      </fieldset>

      <div className="internet-access-actions">
        {view.canChange && (
          <ActionButton
            action="save"
            disabled={!online || busy || !!problem}
            onClick={() => setConfirming("save")}
          >
            {t(["حفظ", "Save"])}
          </ActionButton>
        )}
        {!view.canChange &&
          view.blockedCode === "internet_access_local_only" &&
          (view.value.staffEnabled || view.value.guardianEnabled) && (
            <ActionButton
              action="lock"
              disabled={!online || busy}
              onClick={() => setConfirming("off")}
            >
              {t(["إيقاف الوصول عبر الإنترنت", "Turn Off Internet Access"])}
            </ActionButton>
          )}
      </div>

      {confirming && (
        <Modal
          title={t(["تأكيد التغيير", "Confirm Change"])}
          onClose={() => setConfirming(null)}
          closeLabel={t(["إغلاق", "Close"])}
          footer={
            <ActionButton
              action="confirm"
              busy={busy}
              disabled={!password || busy}
              onClick={() => submit(confirming)}
            >
              {t(["تأكيد", "Confirm"])}
            </ActionButton>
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
          <label>
            {t(["كلمة المرور الحالية", "Current Password"])}
            <input
              type="password"
              autoComplete="current-password"
              placeholder={t(["أدخل كلمة مرورك", "Enter your password"])}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        </Modal>
      )}
    </div>
  );
}
