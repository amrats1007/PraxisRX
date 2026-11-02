import { useOperationFeedback } from "./operation-feedback";
import { ActionButton } from "./action-button";
import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { ResourceLoadingText } from "./resource-loading-boundary";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, Eye, History, Settings2, Users, Volume2 } from "lucide-react";
import { api, ApiError } from "./api";
import {
  administrationApplication,
  administrationApplicationAllowed,
} from "./administration-model";
import { useApplicationOperation } from "./application-access";
import { DataLockControl, useDataLock } from "./data-lock";
import { emptyDataText, loadingDataText } from "./i18n";
import { previewNotificationSound } from "./notification-presentation";
import {
  Card,
  CommandForm,
  date,
  State,
  timestamp,
  useApp,
  useResource,
} from "./ui";
import {
  cairoNotificationInput,
  inheritedNotificationValues,
  notificationOverrideFields,
  notificationPreset,
  sameNotificationSelector,
  updateNotificationRule,
  type NotificationChannels,
  type NotificationOverrideField,
  type NotificationPolicy,
  type NotificationRecipient,
  type NotificationRule,
  type NotificationRuleSelector,
  type NotificationSettingsData,
} from "./notification-settings-model";
import "./notification-settings.css";
import { loadNotificationRecipientLabels } from "./notification-settings-recipients";
import {
  AdministrationStatus,
  AdministrationSummary,
} from "./administration-design";

type Tab = "general" | "events" | "recipients" | "preview" | "history";
const tabs = [
  {
    id: "general",
    ar: "الإعدادات العامة",
    en: "General settings",
    Icon: Settings2,
  },
  { id: "events", ar: "أنواع الإشعارات", en: "Event rules", Icon: Bell },
  {
    id: "recipients",
    ar: "المستلمون والاستثناءات",
    en: "Recipients & exceptions",
    Icon: Users,
  },
  {
    id: "preview",
    ar: "المعاينة والاختبار",
    en: "Preview & testing",
    Icon: Eye,
  },
  {
    id: "history",
    ar: "سجل الإشعارات",
    en: "Notification history",
    Icon: History,
  },
] as const;
const fieldLabels: Record<NotificationOverrideField, [string, string]> = {
  enabled: ["تفعيل النوع", "Event enabled"],
  bell: ["مركز الإشعارات", "Notification centre"],
  popup: ["تنبيه على الشاشة", "On-screen alert"],
  sound: ["الصوت", "Sound"],
  includeOwn: ["عمليات المستلم نفسه", "Recipient's own actions"],
};
const workspaceRoles = [
  { id: "admin", ar: "الإدارة", en: "Administration" },
  { id: "doctor", ar: "الطبيب", en: "Doctor" },
  { id: "assistant", ar: "الاستقبال", en: "Reception" },
  { id: "guardian", ar: "ولي الأمر", en: "Guardian" },
];

function Toggle({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="system-toggle notification-settings-toggle">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}
function Control({
  label,
  children,
  help,
  required = false,
}: {
  label: string;
  children: ReactNode;
  help?: string;
  required?: boolean;
}) {
  return (
    <label className="field">
      <span>
        {label}
        <RequiredMark required={required} />
      </span>
      {children}
      {help && <small>{help}</small>}
    </label>
  );
}
function ChannelSummary({
  channels,
  ar,
}: {
  channels: NotificationChannels;
  ar: boolean;
}) {
  return (
    <div className="notification-settings-channel-list">
      {(["bell", "popup", "sound"] as const).map((key) => (
        <span key={key} data-active={channels[key]}>
          {fieldLabels[key][ar ? 0 : 1]}:{" "}
          {channels[key] ? (ar ? "مفعّل" : "On") : ar ? "متوقف" : "Off"}
        </span>
      ))}
    </div>
  );
}

export function NotificationSettings() {
  const { actor } = useApp();
  const allowed = administrationApplicationAllowed(
    actor,
    administrationApplication("notifications")!,
  );
  const resource = useResource<NotificationSettingsData>(
    allowed ? "/staff/notification-settings" : null,
  );
  if (!allowed) return null;
  if (!resource.data) return <State resource={resource}>{null}</State>;
  return (
    <NotificationSettingsEditor
      key={actor?.id}
      incoming={resource.data}
      refreshing={resource.fetching}
      readError={resource.error}
      reload={resource.reload}
    />
  );
}

function NotificationSettingsEditor({
  incoming,
  refreshing,
  readError,
  reload,
}: {
  incoming: NotificationSettingsData;
  refreshing: boolean;
  readError: string;
  reload: () => void;
}) {
  const { lang, online, notify, accessRevision } = useApp(),
    ar = lang === "ar";
  const [snapshot, setSnapshot] = useState(incoming);
  const [draft, setDraft] = useState<NotificationPolicy>(() =>
    structuredClone(incoming.policy),
  );
  const [tab, setTab] = useState<Tab>("general");
  const [editEpoch, setEditEpoch] = useState(0);
  const [conflict, setConflict] = useState(false);
  const [soundBusy, setSoundBusy] = useState(false);
  const [localPreview, setLocalPreview] = useState(false);
  const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const dirty = JSON.stringify(draft) !== JSON.stringify(snapshot.policy);
  const mayEdit = useApplicationOperation("settings.manage", "notifications");
  const lock = useDataLock(
    snapshot.version > 0
      ? {
          applicationId: "notifications",
          resourceType: "setting",
          resourceId: "notifications",
        }
      : null,
  );
  const stale = conflict || incoming.version > snapshot.version;
  const blocked =
    !mayEdit || !lock.writable || refreshing || !!readError || stale;
  useEffect(() => {
    if (incoming.version <= snapshot.version) return;
    if (!dirty && !conflict) {
      setSnapshot(incoming);
      setDraft(structuredClone(incoming.policy));
    }
  }, [incoming, snapshot.version, dirty, conflict]);
  useEffect(
    () => () => {
      clearTimeout(previewTimer.current);
    },
    [],
  );
  // Permission changes end edit mode through CommandForm, while preserving the draft.
  const loadLatest = async () => {
    try {
      const latest = await api<NotificationSettingsData>(
        "/staff/notification-settings",
      );
      setSnapshot(latest);
      setDraft(structuredClone(latest.policy));
      setConflict(false);
      reload();
    } catch (error) {
      notify((error as Error).message, true);
    }
  };
  const previewSound = async () => {
    if (soundBusy) return;
    setSoundBusy(true);
    try {
      const played = await previewNotificationSound(draft.presentation.volume);
      notify(
        played
          ? ar
            ? "تم تشغيل الصوت على هذا الجهاز فقط."
            : "Sound played on this device only."
          : ar
            ? "لم يسمح المتصفح بتشغيل الصوت. فعّل الصوت في المتصفح ثم أعد المحاولة."
            : "The browser did not allow sound. Enable browser audio and try again.",
        !played,
      );
    } catch {
      notify(
        ar
          ? "تعذر تشغيل الصوت في هذا المتصفح."
          : "Sound could not be played in this browser.",
        true,
      );
    } finally {
      setSoundBusy(false);
    }
  };
  const showLocalPreview = () => {
    clearTimeout(previewTimer.current);
    setLocalPreview(true);
    previewTimer.current = setTimeout(
      () => setLocalPreview(false),
      draft.presentation.durationSeconds * 1000,
    );
  };
  return (
    <Card className="notification-settings">
      <div aria-live="polite">
        <AdministrationSummary className="notification-settings-summary">
          <AdministrationStatus tone={draft.enabled ? "success" : "warning"}>
            {draft.enabled
              ? ar
                ? "الإشعارات التلقائية مفعّلة"
                : "Automatic notifications enabled"
              : ar
                ? "الإشعارات التلقائية متوقفة"
                : "Automatic notifications disabled"}
          </AdministrationStatus>
          <span>
            {ar ? "الإصدار المحفوظ" : "Saved version"}{" "}
            <strong>{snapshot.version}</strong>
          </span>
          <AdministrationStatus tone={dirty ? "warning" : "success"}>
            {dirty
              ? ar
                ? "تغييرات غير محفوظة"
                : "Unsaved changes"
              : ar
                ? "الإعدادات محفوظة"
                : "Settings saved"}
          </AdministrationStatus>
          <small className="muted">
            {ar
              ? "تسري التغييرات المحفوظة على الأحداث التالية. تبقى صلاحية مشاهدة الحدث شرطًا لكل مستلم."
              : "Saved changes apply to future events. Every recipient must already be entitled to see the event."}
          </small>
          <ChannelSummary
            channels={
              draft.enabled
                ? draft.defaults
                : { bell: false, popup: false, sound: false }
            }
            ar={ar}
          />
        </AdministrationSummary>
      </div>
      {readError && (
        <p className="callout" role="alert">
          {readError}{" "}
          <button type="button" onClick={reload}>
            {ar ? "إعادة المحاولة" : "Retry"}
          </button>
        </p>
      )}
      {stale && (
        <div className="callout" role="alert">
          <p>
            {ar
              ? "توجد نسخة أحدث. مسودتك محفوظة هنا؛ تحميل النسخة الأحدث يستبدلها قبل التعديل والحفظ."
              : "A newer version is available. Your draft is retained here; loading the latest version replaces it before editing and saving."}
          </p>
          <button
            type="button"
            onClick={() => void loadLatest()}
            disabled={!online || refreshing}
          >
            {ar ? "تحميل أحدث نسخة" : "Load latest version"}
          </button>
        </div>
      )}
      {lock.state?.closed && (
        <p className="callout" role="status">
          {ar
            ? "بيانات الإشعارات مغلقة للكتابة."
            : "Notification settings are closed for editing."}
        </p>
      )}
      <nav
        className="notification-settings-tabs"
        role="tablist"
        aria-label={ar ? "أقسام الإشعارات" : "Notification sections"}
      >
        {tabs.map(({ id, Icon, ...item }, index) => (
          <button
            key={id}
            type="button"
            id={`notification-tab-${id}`}
            role="tab"
            aria-selected={tab === id}
            aria-controls={`notification-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={(event) => {
              const direction =
                event.key === "ArrowRight"
                  ? ar
                    ? -1
                    : 1
                  : event.key === "ArrowLeft"
                    ? ar
                      ? 1
                      : -1
                    : 0;
              if (!direction && event.key !== "Home" && event.key !== "End")
                return;
              event.preventDefault();
              const next =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? tabs.length - 1
                    : (index + direction + tabs.length) % tabs.length;
              setTab(tabs[next].id);
              document
                .getElementById(`notification-tab-${tabs[next].id}`)
                ?.focus();
            }}
          >
            <Icon size={17} aria-hidden="true" />
            {item[ar ? "ar" : "en"]}
          </button>
        ))}
      </nav>
      <div
        role="tabpanel"
        id={`notification-panel-${tab}`}
        aria-labelledby={`notification-tab-${tab}`}
        className="notification-settings-panel"
      >
        <CommandForm
          editFirst={snapshot.version > 0}
          recordClosed={lock.state?.closed}
          reset={false}
          editKey={`notifications:${snapshot.version}:${accessRevision}:${editEpoch}`}
          actionControls={
            snapshot.version > 0 && <DataLockControl lock={lock} />
          }
          disabled={blocked}
          onCancel={() => {
            setDraft(structuredClone(snapshot.policy));
            setEditEpoch((value) => value + 1);
          }}
          onSubmit={async () => {
            if (blocked) return;
            try {
              const saved = await api<NotificationSettingsData>(
                "/staff/notification-settings",
                "PUT",
                { version: snapshot.version, policy: draft },
              );
              setSnapshot(saved);
              setDraft(structuredClone(saved.policy));
              setConflict(false);
              reload();
            } catch (error) {
              if (error instanceof ApiError && error.httpStatus === 409) {
                setConflict(true);
                reload();
              }
              throw error;
            }
          }}
        >
          {tab === "general" && (
            <GeneralSettings
              draft={draft}
              setDraft={setDraft}
              serverNow={incoming.serverNow}
              ar={ar}
            />
          )}
          {tab === "events" && (
            <EventRules
              draft={draft}
              setDraft={setDraft}
              data={incoming}
              ar={ar}
            />
          )}
          {tab === "recipients" && (
            <RecipientRules
              draft={draft}
              setDraft={setDraft}
              data={incoming}
              ar={ar}
            />
          )}
          {(tab === "preview" || tab === "history") && (
            <p className="muted">
              {dirty
                ? ar
                  ? "المسودة غير محفوظة. الحفظ يطبّق إعداداتها على الأحداث التالية."
                  : "The draft is unsaved. Saving applies it to future events."
                : ar
                  ? "الإعدادات الحالية محفوظة."
                  : "The current settings are saved."}
            </p>
          )}
        </CommandForm>
        {tab === "general" && (
          <div className="notification-settings-presets">
            <button
              type="button"
              onClick={() => void previewSound()}
              disabled={soundBusy}
            >
              <Volume2 size={17} aria-hidden="true" />
              {ar
                ? "معاينة الصوت على هذا الجهاز"
                : "Preview sound on this device"}
            </button>
          </div>
        )}
        {tab === "preview" && (
          <PolicyPreview
            draft={draft}
            data={incoming}
            ar={ar}
            previewSound={previewSound}
            soundBusy={soundBusy}
            showLocalPreview={showLocalPreview}
          />
        )}
        {tab === "history" && <DecisionHistory data={incoming} ar={ar} />}
      </div>
      {localPreview && (
        <aside role="status" className="notification-settings-local-preview">
          <strong>
            <Bell size={20} aria-hidden="true" />
            {ar ? "معاينة محلية للإشعار" : "Local notification preview"}
          </strong>
          <p>
            {ar
              ? "محتوى تجريبي اصطناعي يظهر لك فقط؛ لم يُرسل إشعار لأي حساب."
              : "Synthetic sample content shown only to you. No account received a notification."}
          </p>
          <ActionButton
            action="close"
            type="button"
            onClick={() => setLocalPreview(false)}
          >
            {ar ? "إغلاق المعاينة" : "Dismiss preview"}
          </ActionButton>
        </aside>
      )}
    </Card>
  );
}

function GeneralSettings({
  draft,
  setDraft,
  serverNow,
  ar,
}: {
  draft: NotificationPolicy;
  setDraft: (value: NotificationPolicy) => void;
  serverNow: string;
  ar: boolean;
}) {
  const setDefault = (
    field: keyof NotificationPolicy["defaults"],
    value: boolean,
  ) => setDraft({ ...draft, defaults: { ...draft.defaults, [field]: value } });
  return (
    <>
      <div className="notification-settings-block">
        <h3>{ar ? "تشغيل الإشعارات" : "Notification delivery"}</h3>
        <div className="notification-settings-toggles">
          <Toggle
            label={ar ? "الإشعارات التلقائية" : "Automatic notifications"}
            checked={draft.enabled}
            onChange={(enabled) => setDraft({ ...draft, enabled })}
          />
          <Toggle
            label={ar ? "بوابة فريق العيادة" : "Staff portal"}
            checked={draft.portals.staff}
            onChange={(staff) =>
              setDraft({ ...draft, portals: { ...draft.portals, staff } })
            }
          />
          <Toggle
            label={ar ? "بوابة ولي الأمر" : "Guardian portal"}
            checked={draft.portals.guardian}
            onChange={(guardian) =>
              setDraft({ ...draft, portals: { ...draft.portals, guardian } })
            }
          />
        </div>
        <p className="muted">
          {ar
            ? "إيقاف النظام أو البوابة حد نهائي لا تتجاوزه استثناءات الأحداث والمستلمين."
            : "The system and portal switches are hard limits for all event and recipient exceptions."}
        </p>
      </div>
      <div className="notification-settings-grid">
        <section className="notification-settings-block">
          <h3>{ar ? "القنوات الافتراضية" : "Default channels"}</h3>
          <div className="notification-settings-toggles">
            {(["bell", "popup", "sound", "includeOwn"] as const).map((key) => (
              <Toggle
                key={key}
                label={fieldLabels[key][ar ? 0 : 1]}
                checked={draft.defaults[key]}
                onChange={(value) => setDefault(key, value)}
              />
            ))}
          </div>
          <p className="muted">
            {ar
              ? "القنوات مستقلة. تعمل التنبيهات والصوت أثناء فتح PraxisRX، ويحتاج الصوت إلى سماح المتصفح."
              : "Channels are independent. Alerts and sound work while PraxisRX is open; audio needs browser permission."}
          </p>
        </section>
        <section className="notification-settings-block">
          <h3>
            {ar ? "فترة الهدوء — توقيت القاهرة" : "Quiet hours — Cairo time"}
          </h3>
          <Toggle
            label={ar ? "تفعيل فترة الهدوء" : "Enable quiet hours"}
            checked={draft.quiet.enabled}
            onChange={(enabled) =>
              setDraft({ ...draft, quiet: { ...draft.quiet, enabled } })
            }
          />
          <div className="notification-settings-fields">
            <Control
              label={ar ? "بداية الهدوء" : "Quiet hours start"}
              required={draft.quiet.enabled}
            >
              <input
                aria-label={ar ? "بداية الهدوء" : "Quiet hours start"}
                type="time"
                lang="en"
                value={draft.quiet.start}
                required
                disabled={!draft.quiet.enabled}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    quiet: { ...draft.quiet, start: event.target.value },
                  })
                }
              />
            </Control>
            <Control
              label={ar ? "نهاية الهدوء" : "Quiet hours end"}
              required={draft.quiet.enabled}
            >
              <input
                aria-label={ar ? "نهاية الهدوء" : "Quiet hours end"}
                type="time"
                lang="en"
                value={draft.quiet.end}
                required
                disabled={!draft.quiet.enabled}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    quiet: { ...draft.quiet, end: event.target.value },
                  })
                }
              />
            </Control>
          </div>
          <p className="muted">
            {ar
              ? "توقف التنبيه على الشاشة والصوت، وتُبقي مركز الإشعارات. يمكن أن تمتد الفترة إلى اليوم التالي."
              : "Suppresses on-screen alerts and sound, retaining notification centre entries. The interval may cross midnight."}
          </p>
        </section>
        <section className="notification-settings-block">
          <h3>
            {ar
              ? "الكتم المؤقت — توقيت القاهرة"
              : "Temporary mute — Cairo time"}
          </h3>
          <Control label={ar ? "الكتم حتى" : "Mute until"}>
            <input
              aria-label={ar ? "الكتم حتى" : "Mute until"}
              type="datetime-local"
              lang="en"
              value={cairoNotificationInput(draft.mute.until)}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  mute: {
                    ...draft.mute,
                    until: event.target.value
                      ? timestamp(event.target.value)
                      : "",
                  },
                })
              }
            />
          </Control>
          <div className="notification-settings-toggles">
            <Toggle
              label={
                ar
                  ? "كتم جميع القنوات بما فيها مركز الإشعارات"
                  : "Mute all channels including notification centre"
              }
              checked={draft.mute.allChannels}
              onChange={(allChannels) =>
                setDraft({ ...draft, mute: { ...draft.mute, allChannels } })
              }
            />
            <button
              type="button"
              onClick={() =>
                setDraft({ ...draft, mute: { ...draft.mute, until: "" } })
              }
            >
              {ar ? "إلغاء الكتم" : "Clear mute"}
            </button>
          </div>
          <p className="muted">
            {ar
              ? "بدون اختيار جميع القنوات، يُكتم التنبيه والصوت فقط. انتهاء الكتم يستأنف الأحداث الجديدة دون إعادة التنبيهات السابقة."
              : "Otherwise only on-screen alerts and sound are muted. Expiry resumes future events without replaying past alerts."}
          </p>
          <small>
            {ar ? "وقت الخادم بالقاهرة: " : "Server time in Cairo: "}
            {date(serverNow, ar ? "ar" : "en")}
          </small>
        </section>
        <section className="notification-settings-block">
          <h3>{ar ? "طريقة العرض والصوت" : "Presentation & sound"}</h3>
          <Control
            label={ar ? "مدة التنبيه بالثواني" : "Alert duration in seconds"}
            required
          >
            <input
              placeholder={fieldPlaceholder(
                ar ? "مدة التنبيه بالثواني" : "Alert duration in seconds",
                "number",
              )}
              aria-label={
                ar ? "مدة التنبيه بالثواني" : "Alert duration in seconds"
              }
              type="number"
              lang="en"
              min={3}
              max={30}
              step={1}
              value={draft.presentation.durationSeconds}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  presentation: {
                    ...draft.presentation,
                    durationSeconds: Number(event.target.value),
                  },
                })
              }
              required
            />
          </Control>
          <Control label={ar ? "مستوى الصوت (%)" : "Volume (%)"}>
            <input
              aria-label={ar ? "مستوى الصوت (%)" : "Volume (%)"}
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(draft.presentation.volume * 100)}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  presentation: {
                    ...draft.presentation,
                    volume: Number(event.target.value) / 100,
                  },
                })
              }
            />
            <output>{Math.round(draft.presentation.volume * 100)}%</output>
          </Control>
          <p className="muted">
            {ar
              ? "صوت محلي واحد. زر المعاينة يشغله على جهازك فقط."
              : "One local sound. The preview button plays it only on your device."}
          </p>
        </section>
      </div>
      <section className="notification-settings-block">
        <h3>{ar ? "إعدادات جاهزة" : "Presets"}</h3>
        <p>
          {ar
            ? "تستبدل القنوات والقواعد والاستثناءات في المسودة، وتلغي الهدوء والكتم. يلزم الحفظ لتطبيقها."
            : "Replaces draft channels, rules and exceptions, and clears quiet hours and mute. Save to apply."}
        </p>
        <div className="notification-settings-presets">
          {(
            [
              { id: "current", ar: "السلوك الحالي", en: "Current behaviour" },
              { id: "bell", ar: "مركز الإشعارات فقط", en: "Bell only" },
              { id: "off", ar: "إيقاف الكل", en: "All off" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setDraft(notificationPreset(draft, item.id))}
            >
              {item[ar ? "ar" : "en"]}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

function RuleFields({
  draft,
  selector,
  data,
  setDraft,
  ar,
  recipient,
  label,
}: {
  draft: NotificationPolicy;
  selector: NotificationRuleSelector;
  data: NotificationSettingsData;
  setDraft: (value: NotificationPolicy) => void;
  ar: boolean;
  recipient?: NotificationRecipient;
  label: string;
}) {
  const rule = draft.rules.find((item) =>
    sameNotificationSelector(item, selector),
  );
  const inherited = inheritedNotificationValues(
    draft,
    selector,
    data.catalog,
    recipient,
  );
  return (
    <div className="notification-settings-rule-fields">
      {notificationOverrideFields.map((key) => (
        <Control
          key={key}
          label={fieldLabels[key][ar ? 0 : 1]}
          help={
            selector.recipient === "account" && !recipient
              ? ar
                ? "الموروث: يلزم حساب متاح لحسابه"
                : "Inherited: requires an available account"
              : `${selector.recipient === "accessRole" ? (ar ? "الأساس الموروث" : "Common inherited base") : ar ? "الموروث" : "Inherited"}: ${inherited[key] ? (ar ? "مفعّل" : "On") : ar ? "متوقف" : "Off"}`
          }
        >
          <select
            aria-label={`${label} — ${fieldLabels[key][ar ? 0 : 1]}`}
            value={
              rule?.[key] === undefined ? "inherit" : rule[key] ? "on" : "off"
            }
            onChange={(event) =>
              setDraft(
                updateNotificationRule(draft, selector, {
                  [key]:
                    event.target.value === "inherit"
                      ? undefined
                      : event.target.value === "on",
                }),
              )
            }
          >
            <option value="inherit">{ar ? "وراثة" : "Inherit"}</option>
            <option value="on">{ar ? "تفعيل" : "On"}</option>
            <option value="off">{ar ? "إيقاف" : "Off"}</option>
          </select>
        </Control>
      ))}
    </div>
  );
}
function RuleEditor({
  label,
  description,
  selector,
  draft,
  setDraft,
  data,
  ar,
  recipient,
  category = false,
}: {
  label: string;
  description?: string;
  selector: NotificationRuleSelector;
  draft: NotificationPolicy;
  setDraft: (value: NotificationPolicy) => void;
  data: NotificationSettingsData;
  ar: boolean;
  recipient?: NotificationRecipient;
  category?: boolean;
}) {
  const rule = draft.rules.find((item) =>
    sameNotificationSelector(item, selector),
  );
  return (
    <div
      className={`notification-settings-rule ${category ? "notification-settings-category-rule" : ""}`}
      data-disabled={rule?.enabled === false}
    >
      <div className="notification-settings-rule-heading">
        <div>
          <strong>{label}</strong>
          {description && <p className="muted">{description}</p>}
        </div>
        {rule && (
          <button
            data-action="delete"
            type="button"
            onClick={() =>
              setDraft({
                ...draft,
                rules: draft.rules.filter(
                  (item) => !sameNotificationSelector(item, selector),
                ),
              })
            }
          >
            {ar ? "إزالة التخصيص" : "Remove override"}
          </button>
        )}
      </div>
      <RuleFields
        draft={draft}
        selector={selector}
        data={data}
        setDraft={setDraft}
        ar={ar}
        recipient={recipient}
        label={label}
      />
    </div>
  );
}

function EventRules({
  draft,
  setDraft,
  data,
  ar,
}: {
  draft: NotificationPolicy;
  setDraft: (value: NotificationPolicy) => void;
  data: NotificationSettingsData;
  ar: boolean;
}) {
  const [search, setSearch] = useState(""),
    [selected, setSelected] = useState<string[]>([]);
  const [bulkField, setBulkField] =
      useState<NotificationOverrideField>("enabled"),
    [bulkValue, setBulkValue] = useState("inherit");
  const visible = data.catalog.filter((item) =>
    `${item.titleAr} ${item.titleEn} ${item.descriptionAr || ""} ${item.descriptionEn || ""}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <>
      <p className="muted">
        {ar
          ? "هذه الأنواع من كتالوج الخادم الفعلي. قواعد الجميع: الكل ثم المجموعة ثم النوع. استثناءات المستلمين لا تمنح صلاحية مشاهدة الحدث."
          : "These are actual server catalog events. Everyone rules apply from all events to category to exact event. Recipient exceptions never grant access to an event."}
      </p>
      <Control label={ar ? "البحث في أنواع الإشعارات" : "Search event types"}>
        <input
          placeholder={fieldPlaceholder(
            ar ? "البحث في أنواع الإشعارات" : "Search event types",
            "search",
          )}
          type="search"
          aria-label={ar ? "البحث في أنواع الإشعارات" : "Search event types"}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </Control>
      <RuleEditor
        label={ar ? "جميع أنواع الإشعارات" : "All event types"}
        selector={{ scope: "all", recipient: "everyone" }}
        draft={draft}
        setDraft={setDraft}
        data={data}
        ar={ar}
      />
      <section className="notification-settings-bulk">
        <strong>
          {ar ? "تعديل جماعي للأنواع المحددة" : "Bulk edit selected events"} (
          {selected.length})
        </strong>
        <div className="notification-settings-presets">
          <button
            type="button"
            onClick={() =>
              setSelected([
                ...new Set([...selected, ...visible.map((item) => item.id)]),
              ])
            }
          >
            {ar ? "تحديد نتائج البحث" : "Select search results"}
          </button>
          <button type="button" onClick={() => setSelected([])}>
            {ar ? "إلغاء التحديد" : "Clear selection"}
          </button>
        </div>
        <div className="notification-settings-fields">
          <Control label={ar ? "الحقل الجماعي" : "Bulk field"}>
            <select
              aria-label={ar ? "الحقل الجماعي" : "Bulk field"}
              value={bulkField}
              onChange={(event) =>
                setBulkField(event.target.value as NotificationOverrideField)
              }
            >
              {notificationOverrideFields.map((key) => (
                <option key={key} value={key}>
                  {fieldLabels[key][ar ? 0 : 1]}
                </option>
              ))}
            </select>
          </Control>
          <Control label={ar ? "القيمة الجماعية" : "Bulk value"}>
            <select
              aria-label={ar ? "القيمة الجماعية" : "Bulk value"}
              value={bulkValue}
              onChange={(event) => setBulkValue(event.target.value)}
            >
              <option value="inherit">{ar ? "وراثة" : "Inherit"}</option>
              <option value="on">{ar ? "تفعيل" : "On"}</option>
              <option value="off">{ar ? "إيقاف" : "Off"}</option>
            </select>
          </Control>
          <button
            type="button"
            disabled={!selected.length}
            onClick={() => {
              let next = draft;
              for (const id of selected)
                next = updateNotificationRule(
                  next,
                  { scope: "event", target: id, recipient: "everyone" },
                  {
                    [bulkField]:
                      bulkValue === "inherit" ? undefined : bulkValue === "on",
                  },
                );
              setDraft(next);
            }}
          >
            {ar ? "تطبيق على المحدد" : "Apply to selected"}
          </button>
        </div>
      </section>
      {!visible.length && (
        <p data-empty-state="true">
          {emptyDataText(
            ar,
            search ? "notificationEventTypeSearch" : "notificationEventTypes",
          )}
        </p>
      )}
      {data.categories.map((category) => {
        const events = visible.filter(
          (event) => event.category === category.id,
        );
        if (!events.length) return null;
        const categoryLabel = ar ? category.titleAr : category.titleEn;
        return (
          <details key={category.id} className="notification-settings-category">
            <summary>
              {categoryLabel} ({events.length})
            </summary>
            <RuleEditor
              label={`${ar ? "قاعدة المجموعة" : "Category rule"}: ${categoryLabel}`}
              category
              selector={{
                scope: "category",
                target: category.id,
                recipient: "everyone",
              }}
              draft={draft}
              setDraft={setDraft}
              data={data}
              ar={ar}
            />
            {events.map((event) => {
              const title = ar ? event.titleAr : event.titleEn;
              return (
                <div className="notification-settings-event" key={event.id}>
                  <Toggle
                    label={`${ar ? "تحديد" : "Select"}: ${title}`}
                    checked={selected.includes(event.id)}
                    onChange={(checked) =>
                      setSelected(
                        checked
                          ? [...selected, event.id]
                          : selected.filter((id) => id !== event.id),
                      )
                    }
                  />
                  <RuleEditor
                    label={title}
                    description={ar ? event.descriptionAr : event.descriptionEn}
                    selector={{
                      scope: "event",
                      target: event.id,
                      recipient: "everyone",
                    }}
                    draft={draft}
                    setDraft={setDraft}
                    data={data}
                    ar={ar}
                  />
                </div>
              );
            })}
          </details>
        );
      })}
    </>
  );
}

function AccountPicker({
  value,
  onChange,
  ar,
}: {
  value: NotificationRecipient | undefined;
  onChange: (value: NotificationRecipient | undefined) => void;
  ar: boolean;
}) {
  const [search, setSearch] = useState(""),
    [offset, setOffset] = useState(0);
  const params = new URLSearchParams({
    search,
    offset: String(offset),
    limit: "30",
  });
  const resource = useResource<{
    items: NotificationRecipient[];
    hasMore: boolean;
  }>(`/staff/notification-settings/recipients?${params}`);
  const items = resource.data?.items || [];
  const choices =
    value && !items.some((item) => item.id === value.id)
      ? [value, ...items]
      : items;
  return (
    <div className="notification-settings-account">
      <div className="notification-settings-fields">
        <Control label={ar ? "البحث عن حساب" : "Search accounts"}>
          <input
            placeholder={fieldPlaceholder(
              ar ? "البحث عن حساب" : "Search accounts",
              "search",
            )}
            type="search"
            aria-label={ar ? "البحث عن حساب" : "Search accounts"}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setOffset(0);
            }}
          />
        </Control>
        <Control label={ar ? "اختيار الحساب" : "Select account"}>
          <select
            aria-label={ar ? "اختيار الحساب" : "Select account"}
            value={value?.id || ""}
            onChange={(event) =>
              onChange(choices.find((item) => item.id === event.target.value))
            }
          >
            <option value="" data-field-placeholder="true">
              {ar ? "اختر حسابًا" : "Choose an account"}
            </option>
            {choices.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {item.username}
              </option>
            ))}
          </select>
        </Control>
      </div>
      {resource.loading && (
        <ResourceLoadingText>{loadingDataText(ar)}</ResourceLoadingText>
      )}
      {resource.error && (
        <p role="alert">
          {resource.error}{" "}
          <button type="button" onClick={resource.reload}>
            {ar ? "إعادة المحاولة" : "Retry"}
          </button>
        </p>
      )}
      <div className="notification-settings-presets">
        <button
          type="button"
          disabled={!offset || resource.fetching}
          onClick={() => setOffset(Math.max(0, offset - 30))}
        >
          {ar ? "السابق" : "Previous"}
        </button>
        <button
          type="button"
          disabled={!resource.data?.hasMore || resource.fetching}
          onClick={() => setOffset(offset + 30)}
        >
          {ar ? "التالي" : "Next"}
        </button>
      </div>
    </div>
  );
}

function ScopeFields({
  scope,
  target,
  onScope,
  onTarget,
  data,
  ar,
}: {
  scope: NotificationRule["scope"];
  target: string;
  onScope: (scope: NotificationRule["scope"]) => void;
  onTarget: (value: string) => void;
  data: NotificationSettingsData;
  ar: boolean;
}) {
  return (
    <div className="notification-settings-fields">
      <Control label={ar ? "نطاق الاستثناء" : "Exception scope"}>
        <select
          aria-label={ar ? "نطاق الاستثناء" : "Exception scope"}
          value={scope}
          onChange={(event) => {
            onScope(event.target.value as NotificationRule["scope"]);
            onTarget("");
          }}
        >
          <option value="all">{ar ? "جميع الأنواع" : "All events"}</option>
          <option value="category">{ar ? "مجموعة" : "Category"}</option>
          <option value="event">{ar ? "نوع محدد" : "Exact event"}</option>
        </select>
      </Control>
      {scope !== "all" && (
        <Control label={ar ? "النوع أو المجموعة" : "Event or category"}>
          <select
            aria-label={ar ? "النوع أو المجموعة" : "Event or category"}
            value={target}
            onChange={(event) => onTarget(event.target.value)}
          >
            <option value="" data-field-placeholder="true">
              {ar ? "اختر" : "Choose"}
            </option>
            {(scope === "event" ? data.catalog : data.categories).map(
              (item) => (
                <option key={item.id} value={item.id}>
                  {ar ? item.titleAr : item.titleEn}
                </option>
              ),
            )}
          </select>
        </Control>
      )}
    </div>
  );
}

function RecipientRules({
  draft,
  setDraft,
  data,
  ar,
}: {
  draft: NotificationPolicy;
  setDraft: (value: NotificationPolicy) => void;
  data: NotificationSettingsData;
  ar: boolean;
}) {
  const { actor, accessRevision, refresh, epochs } = useApp();
  const [kind, setKind] = useState<"workspaceRole" | "accessRole" | "account">(
    "workspaceRole",
  );
  const [recipientId, setRecipientId] = useState("admin");
  const accountScope = JSON.stringify([actor?.id, accessRevision]);
  const [accountSelection, setAccountSelection] = useState<{
    scope: string;
    account?: NotificationRecipient;
  }>({ scope: accountScope });
  const account =
    accountSelection.scope === accountScope
      ? accountSelection.account
      : undefined;
  const setAccount = (value: NotificationRecipient | undefined) =>
    setAccountSelection({ scope: accountScope, account: value });
  const [scope, setScope] = useState<NotificationRule["scope"]>("all"),
    [target, setTarget] = useState("");
  const accountIds = [
    ...new Set(
      draft.rules
        .filter((rule) => rule.recipient === "account")
        .map((rule) => rule.recipientId)
        .filter(Boolean),
    ),
  ] as string[];
  const accountKey = JSON.stringify(accountIds.slice().sort());
  const lookupKey = JSON.stringify([
    actor?.id,
    accessRevision,
    refresh,
    epochs["notification-settings"] || 0,
    accountKey,
  ]);
  const [lookup, setLookup] = useState<{
    key: string;
    items: NotificationRecipient[];
    error: string;
    loading: boolean;
  }>({ key: "", items: [], error: "", loading: false });
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLookup({
      key: lookupKey,
      items: [],
      error: "",
      loading: accountIds.length > 0,
    });
    if (actor && accountIds.length) {
      void loadNotificationRecipientLabels(
        accountIds,
        (path) =>
          api(path, "GET", undefined, undefined, undefined, {
            signal: controller.signal,
          }),
        controller.signal,
      )
        .then((items) => {
          if (active && !controller.signal.aborted)
            setLookup({ key: lookupKey, items, error: "", loading: false });
        })
        .catch((error) => {
          if (active && !controller.signal.aborted) {
            setLookup({
              key: lookupKey,
              items: [],
              error: (error as Error).message,
              loading: false,
            });
            controller.abort();
          }
        });
    }
    return () => {
      active = false;
      controller.abort();
    };
  }, [lookupKey]);
  const currentLookup = lookup.key === lookupKey;
  const recipients = [
    ...(currentLookup ? lookup.items : []),
    ...(account ? [account] : []),
  ];
  const id = kind === "account" ? account?.id : recipientId;
  const labelFor = (rule: NotificationRuleSelector) => {
    if (rule.recipient === "account") {
      const item = recipients.find((item) => item.id === rule.recipientId);
      return item
        ? `${item.name} · ${item.username}`
        : !currentLookup || lookup.loading
          ? "—"
          : ar
            ? "حساب غير متاح"
            : "Unavailable account";
    }
    if (rule.recipient === "accessRole") {
      const item = data.roles.find((item) => item.id === rule.recipientId);
      return item
        ? ar
          ? item.nameAr
          : item.nameEn || item.nameAr
        : ar
          ? "دور غير متاح"
          : "Unavailable role";
    }
    const item = workspaceRoles.find((item) => item.id === rule.recipientId);
    return item ? item[ar ? "ar" : "en"] : ar ? "غير متاح" : "Unavailable";
  };
  const targetFor = (rule: NotificationRuleSelector) =>
    rule.scope === "all"
      ? ar
        ? "جميع الأنواع"
        : "All events"
      : (() => {
          const item = (
            rule.scope === "event" ? data.catalog : data.categories
          ).find((item) => item.id === rule.target);
          return item
            ? ar
              ? item.titleAr
              : item.titleEn
            : ar
              ? "نوع غير متاح"
              : "Unavailable event";
        })();
  const selector: NotificationRuleSelector = {
    scope,
    ...(scope !== "all" ? { target } : {}),
    recipient: kind,
    recipientId: id,
  };
  const valid = !!id && (scope === "all" || !!target);
  return (
    <>
      <p className="callout">
        {ar
          ? "تظل خصوصية الحدث وصلاحية الحساب شرطًا أساسيًا. الأولوية لطبقة المستلم: الجميع ثم دور مساحة العمل ثم دور الصلاحيات ثم الحساب. داخل كل طبقة: جميع الأنواع ثم المجموعة ثم النوع المحدد."
          : "Event privacy and account access always apply. Recipient layers take precedence: everyone, workspace role, assigned access role, then account. Within each layer: all events, category, then exact event."}
      </p>
      <section className="notification-settings-block">
        <h3>{ar ? "تخصيص المستلمين" : "Customize recipients"}</h3>
        <Control label={ar ? "نوع المستلم" : "Recipient type"}>
          <select
            aria-label={ar ? "نوع المستلم" : "Recipient type"}
            value={kind}
            onChange={(event) => {
              const next = event.target.value as typeof kind;
              setKind(next);
              setRecipientId(
                next === "workspaceRole" ? "admin" : data.roles[0]?.id || "",
              );
            }}
          >
            <option value="workspaceRole">
              {ar ? "دور مساحة العمل" : "Workspace role"}
            </option>
            <option value="accessRole">
              {ar ? "دور الصلاحيات" : "Access role"}
            </option>
            <option value="account">
              {ar ? "حساب محدد" : "Individual account"}
            </option>
          </select>
        </Control>
        {kind === "account" ? (
          <AccountPicker value={account} onChange={setAccount} ar={ar} />
        ) : (
          <Control label={ar ? "الدور" : "Role"}>
            <select
              aria-label={ar ? "الدور" : "Role"}
              value={recipientId}
              onChange={(event) => setRecipientId(event.target.value)}
            >
              {kind === "workspaceRole" ? (
                workspaceRoles.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item[ar ? "ar" : "en"]}
                  </option>
                ))
              ) : (
                <>
                  <option value="" data-field-placeholder="true">
                    {ar ? "اختر الدور" : "Choose a role"}
                  </option>
                  {data.roles.map((item) => (
                    <option key={item.id} value={item.id}>
                      {ar ? item.nameAr : item.nameEn || item.nameAr}
                    </option>
                  ))}
                </>
              )}
            </select>
          </Control>
        )}
        <ScopeFields
          scope={scope}
          target={target}
          onScope={setScope}
          onTarget={setTarget}
          data={data}
          ar={ar}
        />
        {kind === "accessRole" && (
          <p className="muted">
            {ar
              ? "الأساس الموروث المعروض يتبع قواعد الجميع ودور الصلاحيات. قد يختلف حسب دور مساحة العمل للحساب؛ استخدم معاينة حساب لحساب الوراثة كاملة."
              : "The displayed common base uses everyone and access-role rules. An account's workspace role may change it; preview an account to resolve all inheritance layers."}
          </p>
        )}
        {valid && (
          <RuleEditor
            label={`${labelFor(selector)} · ${targetFor(selector)}`}
            selector={selector}
            draft={draft}
            setDraft={setDraft}
            data={data}
            ar={ar}
            recipient={account}
          />
        )}
      </section>
      <h3>
        {ar ? "الاستثناءات الحالية في المسودة" : "Current draft exceptions"}
      </h3>
      {(!currentLookup || lookup.loading) && accountIds.length > 0 && (
        <ResourceLoadingText>{loadingDataText(ar)}</ResourceLoadingText>
      )}
      {currentLookup && lookup.error && <p role="alert">{lookup.error}</p>}
      {!draft.rules.some((rule) => rule.recipient !== "everyone") && (
        <p data-empty-state="true">
          {emptyDataText(ar, "notificationRecipientExceptions")}
        </p>
      )}
      {draft.rules
        .filter((rule) => rule.recipient !== "everyone")
        .map((rule) =>
          valid && sameNotificationSelector(rule, selector) ? (
            <p key={rule.id} className="notification-settings-rule">
              {labelFor(rule)} · {targetFor(rule)} ·{" "}
              {ar ? "التخصيص مفتوح أعلاه" : "Editing above"}
            </p>
          ) : (
            <RuleEditor
              key={rule.id}
              label={`${labelFor(rule)} · ${targetFor(rule)}`}
              selector={rule}
              draft={draft}
              setDraft={setDraft}
              data={data}
              ar={ar}
              recipient={recipients.find(
                (item) => item.id === rule.recipientId,
              )}
            />
          ),
        )}
    </>
  );
}

function PolicyPreview({
  draft,
  data,
  ar,
  previewSound,
  soundBusy,
  showLocalPreview,
}: {
  draft: NotificationPolicy;
  data: NotificationSettingsData;
  ar: boolean;
  previewSound: () => Promise<void>;
  soundBusy: boolean;
  showLocalPreview: () => void;
}) {
  const { online } = useApp();
  const [action, setAction] = useState(data.catalog[0]?.id || ""),
    [recipient, setRecipient] = useState<NotificationRecipient>();
  const [result, setResult] = useState<{
    delivery: NotificationChannels;
    reasonAr: string;
    reasonEn: string;
    serverNow: string;
  }>();
  const [evaluated, setEvaluated] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback();
  const key = JSON.stringify([draft, action, recipient?.id]);
  return (
    <section className="notification-settings-block">
      <h3>{ar ? "معاينة المسودة" : "Draft preview"}</h3>
      <p className="callout">
        {ar
          ? "إذا كان هذا الحساب مخوّلًا بمشاهدة الحدث، توضح المعاينة قنوات السياسة فقط. لا تثبت أهلية حدث حقيقي، ولا تعرض محتوى سجلات أو ترسل إشعارات."
          : "If this account is entitled to see the event, this preview shows policy channels only. It does not establish eligibility for a real event, reveal record contents or send notifications."}
      </p>
      <Control label={ar ? "نوع الحدث للمعاينة" : "Preview event"}>
        <select
          aria-label={ar ? "نوع الحدث للمعاينة" : "Preview event"}
          value={action}
          onChange={(event) => setAction(event.target.value)}
        >
          {data.catalog.map((item) => (
            <option key={item.id} value={item.id}>
              {ar ? item.titleAr : item.titleEn}
            </option>
          ))}
        </select>
      </Control>
      <AccountPicker value={recipient} onChange={setRecipient} ar={ar} />
      <button
        type="button"
        disabled={!online || !action || !recipient || busy}
        onClick={async () => {
          if (!recipient) return;
          setBusy(true);
          setError("");
          try {
            const response = await api<typeof result>(
              "/staff/notification-settings/preview",
              "POST",
              { policy: draft, action, recipientId: recipient.id },
            );
            setResult(response);
            setEvaluated(key);
          } catch (error) {
            reportError(error);
          } finally {
            setBusy(false);
          }
        }}
      >
        {ar ? "تقييم المسودة" : "Evaluate draft"}
      </button>
      {busy && <ResourceLoadingText>{loadingDataText(ar)}</ResourceLoadingText>}
      {inlineError && <p role="alert">{inlineError}</p>}
      {result && evaluated === key && (
        <div className="notification-settings-rule" aria-live="polite">
          <ChannelSummary channels={result.delivery} ar={ar} />
          <p>{ar ? result.reasonAr : result.reasonEn}</p>
          <small>
            {ar ? "وقت التقييم بالقاهرة: " : "Evaluation time in Cairo: "}
            {date(result.serverNow, ar ? "ar" : "en")}
          </small>
        </div>
      )}
      <div className="notification-settings-presets">
        <button type="button" onClick={showLocalPreview}>
          {ar ? "معاينة على هذه الشاشة" : "Preview on this screen"}
        </button>
        <button
          type="button"
          onClick={() => void previewSound()}
          disabled={soundBusy}
        >
          <Volume2 size={17} aria-hidden="true" />
          {ar ? "معاينة الصوت على هذا الجهاز" : "Preview sound on this device"}
        </button>
      </div>
    </section>
  );
}

type Decision = {
  id: string;
  eventId: string;
  action: string;
  titleAr: string;
  titleEn: string;
  recipientName: string;
  createdAt: string;
  decision: string;
  reasonAr: string;
  reasonEn: string;
  read: boolean;
  policyVersion: number;
  presentationStatus?: "normal" | "quiet" | "muted";
};
type DecisionPage = {
  items: Decision[];
  hasMore: boolean;
  nextBefore?: string;
};
function DecisionHistory({
  data,
  ar,
}: {
  data: NotificationSettingsData;
  ar: boolean;
}) {
  const [action, setAction] = useState(""),
    [recipient, setRecipient] = useState<NotificationRecipient>(),
    [decision, setDecision] = useState(""),
    [read, setRead] = useState(""),
    [presentation, setPresentation] = useState("");
  const [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [before, setBefore] = useState("");
  const [previous, setPrevious] = useState<string[]>([]);
  const params = new URLSearchParams({ limit: "30" });
  if (action) params.set("action", action);
  if (recipient) params.set("recipientId", recipient.id);
  if (decision) params.set("decision", decision);
  if (read) params.set("read", read);
  if (presentation) params.set("presentation", presentation);
  // The server expands date-only bounds using Africa/Cairo, including all of to.
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (before) params.set("before", before);
  const resource = useResource<DecisionPage>(
    `/staff/notification-settings/history?${params}`,
  );
  const resetPage = () => {
    setBefore("");
    setPrevious([]);
  };
  return (
    <section className="notification-settings-history">
      <div className="notification-settings-block">
        <div className="notification-settings-fields">
          <Control label={ar ? "نوع الحدث في السجل" : "History event"}>
            <select
              aria-label={ar ? "نوع الحدث في السجل" : "History event"}
              value={action}
              onChange={(event) => {
                setAction(event.target.value);
                resetPage();
              }}
            >
              <option value="">{ar ? "جميع الأنواع" : "All events"}</option>
              {data.catalog.map((item) => (
                <option key={item.id} value={item.id}>
                  {ar ? item.titleAr : item.titleEn}
                </option>
              ))}
            </select>
          </Control>
          <Control label={ar ? "القرار" : "Decision"}>
            <select
              aria-label={ar ? "القرار" : "Decision"}
              value={decision}
              onChange={(event) => {
                setDecision(event.target.value);
                resetPage();
              }}
            >
              <option value="">{ar ? "جميع القرارات" : "All decisions"}</option>
              <option value="delivered">
                {ar ? "تم التسليم" : "Delivered"}
              </option>
              <option value="suppressed">
                {ar ? "لم يتم التسليم" : "Suppressed"}
              </option>
            </select>
          </Control>
          <Control label={ar ? "من تاريخ — القاهرة" : "From date — Cairo"}>
            <input
              type="date"
              lang="en"
              aria-label={ar ? "من تاريخ — القاهرة" : "From date — Cairo"}
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
                resetPage();
              }}
            />
          </Control>
          <Control label={ar ? "حالة القراءة" : "Read status"}>
            <select
              aria-label={ar ? "حالة القراءة" : "Read status"}
              value={read}
              onChange={(event) => {
                setRead(event.target.value);
                resetPage();
              }}
            >
              <option value="">{ar ? "جميع الحالات" : "All statuses"}</option>
              <option value="read">{ar ? "مقروء" : "Read"}</option>
              <option value="unread">{ar ? "غير مقروء" : "Unread"}</option>
            </select>
          </Control>
          <Control label={ar ? "حالة العرض" : "Presentation status"}>
            <select
              aria-label={ar ? "حالة العرض" : "Presentation status"}
              value={presentation}
              onChange={(event) => {
                setPresentation(event.target.value);
                resetPage();
              }}
            >
              <option value="">
                {ar ? "كل الحالات" : "All presentation statuses"}
              </option>
              <option value="quiet">
                {ar ? "فترة الهدوء" : "Quiet hours"}
              </option>
              <option value="muted">
                {ar ? "كتم مؤقت" : "Temporary mute"}
              </option>
            </select>
          </Control>
          <Control label={ar ? "إلى تاريخ — القاهرة" : "To date — Cairo"}>
            <input
              type="date"
              lang="en"
              aria-label={ar ? "إلى تاريخ — القاهرة" : "To date — Cairo"}
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
                resetPage();
              }}
            />
          </Control>
        </div>
        <AccountPicker
          value={recipient}
          onChange={(value) => {
            setRecipient(value);
            resetPage();
          }}
          ar={ar}
        />
        <button
          type="button"
          onClick={resource.reload}
          disabled={resource.fetching}
        >
          {ar ? "تحديث السجل" : "Refresh history"}
        </button>
        <p className="muted">
          {ar
            ? "يُعرض سبب الهدوء أو الكتم وحالة القراءة لكل قرار. تُدار قراءة الإشعارات من مركز إشعارات صاحب الحساب، وفق صلاحية مشاهدة الحدث."
            : "Each decision shows quiet/mute explanations and read status. Acknowledgements belong to the account's own notification centre and require current event access."}
        </p>
      </div>
      {resource.error && (
        <p className="callout" role="alert">
          {resource.error}
        </p>
      )}
      {resource.loading && (
        <ResourceLoadingText>{loadingDataText(ar)}</ResourceLoadingText>
      )}
      {resource.data && !resource.data.items.length && (
        <p data-empty-state="true">
          {emptyDataText(
            ar,
            action ||
              recipient ||
              decision ||
              read ||
              presentation ||
              from ||
              to ||
              before
              ? "notificationDecisionMatches"
              : "notificationDecisions",
          )}
        </p>
      )}
      {resource.data?.items.map((item) => (
        <article key={item.id} className="notification-settings-decision">
          <header>
            <strong>{ar ? item.titleAr : item.titleEn}</strong>
            <span>
              {item.decision === "delivered"
                ? ar
                  ? "تم التسليم"
                  : "Delivered"
                : ar
                  ? "لم يتم التسليم"
                  : "Suppressed"}
            </span>
          </header>
          <p>{item.recipientName}</p>
          <p>{ar ? item.reasonAr : item.reasonEn}</p>
          {item.presentationStatus && item.presentationStatus !== "normal" && (
            <p>
              {item.presentationStatus === "quiet"
                ? ar
                  ? "فترة الهدوء"
                  : "Quiet hours"
                : ar
                  ? "كتم مؤقت"
                  : "Temporary mute"}
            </p>
          )}
          <small>
            {date(item.createdAt, ar ? "ar" : "en")} ·{" "}
            {ar ? "إصدار السياسة" : "Policy version"} {item.policyVersion} ·{" "}
            {item.read ? (ar ? "مقروء" : "Read") : ar ? "غير مقروء" : "Unread"}
          </small>
        </article>
      ))}
      <div className="notification-settings-presets">
        <button
          type="button"
          disabled={!previous.length || resource.fetching}
          onClick={() => {
            setBefore(previous[previous.length - 1]);
            setPrevious(previous.slice(0, -1));
          }}
        >
          {ar ? "السابق" : "Previous"}
        </button>
        <button
          type="button"
          disabled={
            !resource.data?.hasMore ||
            !resource.data?.nextBefore ||
            resource.fetching
          }
          onClick={() => {
            if (!resource.data?.nextBefore) return;
            setPrevious([...previous, before]);
            setBefore(resource.data.nextBefore);
          }}
        >
          {ar ? "التالي" : "Next"}
        </button>
      </div>
    </section>
  );
}
