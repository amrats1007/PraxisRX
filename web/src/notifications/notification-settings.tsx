import {
  NumericDateInput,
  NumericDateTimeInput,
} from "../shared/numeric-date-input";
import { useOperationFeedback } from "../shared/operation-feedback";
import { ActionButton } from "../shared/action-button";
import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { toggleStateText } from "../shared/toggle-state-text";
import { ResourceLoadingText } from "../shared/resource-loading-boundary";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, Eye, History, Settings2, Users, Volume2 } from "lucide-react";
import { api, ApiError } from "../shared/api";
import {
  administrationApplication,
  administrationApplicationAllowed,
} from "../administration/administration-model";
import { useApplicationOperation } from "../access/application-access";
import { emptyDataText, loadingDataText } from "../shared/i18n";
import { previewNotificationSound } from "./notification-presentation";
import {
  Card,
  CommandForm,
  date,
  State,
  timestamp,
  useApp,
  useResource,
} from "../shared/ui";
import {
  allEventsEveryone,
  cairoNotificationInput,
  effectiveNotificationBaseline,
  inheritedNotificationValues,
  notificationBaselineOverrides,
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
} from "../administration/administration-design";

type Tab = "general" | "events" | "recipients" | "preview" | "history";
const tabs = [
  {
    id: "general",
    ar: "الإعدادات العامة",
    en: "General Settings",
    Icon: Settings2,
  },
  { id: "events", ar: "أنواع الإشعارات", en: "Event Rules", Icon: Bell },
  {
    id: "recipients",
    ar: "المستلمون والاستثناءات",
    en: "Recipients & Exceptions",
    Icon: Users,
  },
  {
    id: "preview",
    ar: "المعاينة والاختبار",
    en: "Preview & Testing",
    Icon: Eye,
  },
  {
    id: "history",
    ar: "سجل الإشعارات",
    en: "Notification History",
    Icon: History,
  },
] as const;
const fieldLabels: Record<NotificationOverrideField, [string, string]> = {
  enabled: ["تفعيل النوع", "Event Enabled"],
  bell: ["مركز الإشعارات", "Notification Center"],
  popup: ["تنبيه على الشاشة", "On-Screen Alert"],
  sound: ["الصوت", "Sound"],
  includeOwn: ["عمليات المستلم نفسه", "Recipient's Own Actions"],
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
          {fieldLabels[key][ar ? 0 : 1]}: {toggleStateText(ar, !!channels[key])}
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
  const [{ tab, panelMinHeight }, setTabLayout] = useState<{
    tab: Tab;
    panelMinHeight?: number;
  }>({ tab: "general" });
  const panelRef = useRef<HTMLDivElement>(null);
  const [editEpoch, setEditEpoch] = useState(0);
  const [conflict, setConflict] = useState(false);
  const [soundBusy, setSoundBusy] = useState(false);
  const [localPreview, setLocalPreview] = useState(false);
  const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const dirty = JSON.stringify(draft) !== JSON.stringify(snapshot.policy);
  const baseline = effectiveNotificationBaseline(draft);
  const mayEdit = useApplicationOperation("settings.manage", "notifications");
  const stale = conflict || incoming.version > snapshot.version;
  const blocked = !mayEdit || refreshing || !!readError || stale;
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
  function selectTab(nextTab: Tab) {
    if (nextTab === tab) return;
    const page = document.scrollingElement;
    const panel = panelRef.current;
    if (!page?.scrollTop || !panel) {
      setTabLayout({ tab: nextTab });
      return;
    }
    // Keep enough document height for the current scroll offset when the new
    // panel is shorter, including while the history request is pending.
    const spaceBelowViewport =
      page.scrollHeight - page.scrollTop - page.clientHeight;
    const minHeight = panel.getBoundingClientRect().height - spaceBelowViewport;
    setTabLayout({
      tab: nextTab,
      panelMinHeight: Math.max(0, Math.ceil(minHeight)),
    });
  }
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
    if (draft.presentation.volume <= 0) {
      notify(
        ar
          ? "مستوى الصوت 0%؛ ارفعه لسماع المعاينة."
          : "Volume is 0%. Raise it to hear the preview.",
        true,
      );
      return;
    }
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
          <AdministrationStatus tone={baseline.enabled ? "success" : "warning"}>
            {!draft.enabled
              ? ar
                ? "الإشعارات التلقائية متوقفة"
                : "Automatic Notifications Disabled"
              : baseline.enabled
                ? ar
                  ? "الإشعارات التلقائية فعّالة"
                  : "Automatic Notifications Enabled"
                : ar
                  ? "متوقفة لجميع الأنواع إلا ما تفعّله الاستثناءات"
                  : "Off for All Event Types Except Enabled Exceptions"}
          </AdministrationStatus>
          <span>
            {ar ? "الإصدار المحفوظ" : "Saved Version"}{" "}
            <strong>{snapshot.version}</strong>
          </span>
          <AdministrationStatus tone={dirty ? "warning" : "success"}>
            {dirty
              ? ar
                ? "تغييرات غير محفوظة"
                : "Unsaved Changes"
              : ar
                ? "الإعدادات محفوظة"
                : "Settings Saved"}
          </AdministrationStatus>
          <small className="muted">
            {ar
              ? "تسري التغييرات المحفوظة على الأحداث التالية. تبقى صلاحية مشاهدة الحدث شرطًا لكل مستلم."
              : "Saved changes apply to future events. Every recipient must already be entitled to see the event."}
          </small>
          <ChannelSummary
            channels={
              baseline.enabled
                ? baseline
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
            {ar ? "تحميل أحدث نسخة" : "Load Latest Version"}
          </button>
        </div>
      )}
      <nav
        className="notification-settings-tabs"
        role="tablist"
        aria-label={ar ? "أقسام الإشعارات" : "Notification Sections"}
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
            onClick={() => selectTab(id)}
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
              document
                .getElementById(`notification-tab-${tabs[next].id}`)
                ?.focus();
              selectTab(tabs[next].id);
            }}
          >
            <Icon size={17} aria-hidden="true" />
            {item[ar ? "ar" : "en"]}
          </button>
        ))}
      </nav>
      <div
        ref={panelRef}
        role="tabpanel"
        id={`notification-panel-${tab}`}
        aria-labelledby={`notification-tab-${tab}`}
        className="notification-settings-panel"
        style={{ minHeight: panelMinHeight }}
      >
        <CommandForm
          editFirst={snapshot.version > 0}
          reset={false}
          editKey={`notifications:${snapshot.version}:${accessRevision}:${editEpoch}`}
          disabled={blocked}
          onCancel={() => {
            setDraft(structuredClone(snapshot.policy));
            setEditEpoch((value) => value + 1);
          }}
          onSubmit={async () => {
            if (blocked) return;
            const invalid =
              draft.quiet.enabled && draft.quiet.start === draft.quiet.end
                ? ar
                  ? "يجب أن تختلف بداية فترة الهدوء عن نهايتها."
                  : "Quiet hours must start and end at different times."
                : !Number.isInteger(draft.presentation.durationSeconds) ||
                    draft.presentation.durationSeconds < 3 ||
                    draft.presentation.durationSeconds > 30
                  ? ar
                    ? "اختر مدة تنبيه من 3 إلى 30 ثانية."
                    : "Choose an alert duration from 3 to 30 seconds."
                  : "";
            if (invalid) {
              selectTab("general");
              throw new Error(invalid);
            }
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
                : "Preview Sound on This Device"}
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
            {ar ? "معاينة محلية للإشعار" : "Local Notification Preview"}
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
            {ar ? "إغلاق المعاينة" : "Dismiss Preview"}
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
  const overridden = notificationBaselineOverrides(draft);
  return (
    <>
      {overridden.length > 0 && (
        <div className="callout notification-settings-baseline-override">
          <p>
            {ar
              ? `قاعدة «جميع أنواع الإشعارات» في تبويب أنواع الإشعارات تتجاوز هذه الإعدادات العامة في: ${overridden.map((key) => fieldLabels[key][0]).join("، ")}.`
              : `The "All Event Types" rule in Event Rules overrides these general settings for: ${overridden.map((key) => fieldLabels[key][1]).join(", ")}.`}
          </p>
          <button
            type="button"
            data-action="delete"
            onClick={() =>
              setDraft(
                updateNotificationRule(
                  draft,
                  allEventsEveryone,
                  Object.fromEntries(
                    notificationOverrideFields.map((key) => [key, undefined]),
                  ),
                ),
              )
            }
          >
            {ar
              ? "إزالة تخصيص جميع الأنواع"
              : "Remove All Event Types Override"}
          </button>
        </div>
      )}
      <div className="notification-settings-block">
        <h3>{ar ? "تشغيل الإشعارات" : "Notification Delivery"}</h3>
        <div className="notification-settings-toggles">
          <Toggle
            label={ar ? "الإشعارات التلقائية" : "Automatic Notifications"}
            checked={draft.enabled}
            onChange={(enabled) => setDraft({ ...draft, enabled })}
          />
          <Toggle
            label={ar ? "بوابة فريق العيادة" : "Staff Portal"}
            checked={draft.portals.staff}
            onChange={(staff) =>
              setDraft({ ...draft, portals: { ...draft.portals, staff } })
            }
          />
          <Toggle
            label={ar ? "بوابة ولي الأمر" : "Guardian Portal"}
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
          <h3>{ar ? "القنوات الافتراضية" : "Default Channels"}</h3>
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
            {ar ? "فترة الهدوء — توقيت القاهرة" : "Quiet Hours — Cairo Time"}
          </h3>
          <Toggle
            label={ar ? "تفعيل فترة الهدوء" : "Enable Quiet Hours"}
            checked={draft.quiet.enabled}
            onChange={(enabled) =>
              setDraft({ ...draft, quiet: { ...draft.quiet, enabled } })
            }
          />
          <div className="notification-settings-fields">
            <Control
              label={ar ? "بداية الهدوء" : "Quiet Hours Start"}
              required={draft.quiet.enabled}
            >
              <input
                aria-label={ar ? "بداية الهدوء" : "Quiet Hours Start"}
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
              label={ar ? "نهاية الهدوء" : "Quiet Hours End"}
              required={draft.quiet.enabled}
            >
              <input
                aria-label={ar ? "نهاية الهدوء" : "Quiet Hours End"}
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
              : "Suppresses on-screen alerts and sound, retaining notification center entries. The interval may cross midnight."}
          </p>
        </section>
        <section className="notification-settings-block">
          <h3>
            {ar
              ? "الكتم المؤقت — توقيت القاهرة"
              : "Temporary Mute — Cairo Time"}
          </h3>
          <Control label={ar ? "الكتم حتى" : "Mute Until"}>
            <NumericDateTimeInput
              aria-label={ar ? "الكتم حتى" : "Mute Until"}
              value={cairoNotificationInput(draft.mute.until)}
              onValue={(value) =>
                setDraft({
                  ...draft,
                  mute: {
                    ...draft.mute,
                    until: value ? timestamp(value) : "",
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
                  : "Mute All Channels Including Notification Center"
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
              {ar ? "إلغاء الكتم" : "Clear Mute"}
            </button>
          </div>
          <p className="muted">
            {ar
              ? "بدون اختيار جميع القنوات، يُكتم التنبيه والصوت فقط. انتهاء الكتم يستأنف الأحداث الجديدة دون إعادة التنبيهات السابقة."
              : "Otherwise only on-screen alerts and sound are muted. Expiry resumes future events without replaying past alerts."}
          </p>
          <small>
            {ar ? "وقت الخادم بالقاهرة: " : "Server Time in Cairo: "}
            {date(serverNow, ar ? "ar" : "en")}
          </small>
        </section>
        <section className="notification-settings-block">
          <h3>{ar ? "طريقة العرض والصوت" : "Presentation & Sound"}</h3>
          <Control
            label={ar ? "مدة التنبيه بالثواني" : "Alert Duration in Seconds"}
            required
          >
            <input
              placeholder={fieldPlaceholder(
                ar ? "مدة التنبيه بالثواني" : "Alert duration in seconds",
                "number",
              )}
              aria-label={
                ar ? "مدة التنبيه بالثواني" : "Alert Duration in Seconds"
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
              { id: "bell", ar: "مركز الإشعارات فقط", en: "Bell Only" },
              { id: "off", ar: "إيقاف الكل", en: "All Off" },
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
              : `${selector.recipient === "accessRole" ? (ar ? "الأساس الموروث" : "Common inherited base") : ar ? "الموروث" : "Inherited"}: ${toggleStateText(ar, !!inherited[key])}`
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
            {ar ? "إزالة التخصيص" : "Remove Override"}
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
      <Control label={ar ? "البحث في أنواع الإشعارات" : "Search Event Types"}>
        <input
          placeholder={fieldPlaceholder(
            ar ? "البحث في أنواع الإشعارات" : "Search event types",
            "search",
          )}
          type="search"
          aria-label={ar ? "البحث في أنواع الإشعارات" : "Search Event Types"}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </Control>
      <RuleEditor
        label={ar ? "جميع أنواع الإشعارات" : "All Event Types"}
        selector={{ scope: "all", recipient: "everyone" }}
        draft={draft}
        setDraft={setDraft}
        data={data}
        ar={ar}
      />
      <section className="notification-settings-bulk">
        <strong>
          {ar ? "تعديل جماعي للأنواع المحددة" : "Bulk Edit Selected Events"} (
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
            {ar ? "تحديد نتائج البحث" : "Select Search Results"}
          </button>
          <button type="button" onClick={() => setSelected([])}>
            {ar ? "إلغاء التحديد" : "Clear Selection"}
          </button>
        </div>
        <div className="notification-settings-fields">
          <Control label={ar ? "الحقل الجماعي" : "Bulk Field"}>
            <select
              aria-label={ar ? "الحقل الجماعي" : "Bulk Field"}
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
          <Control label={ar ? "القيمة الجماعية" : "Bulk Value"}>
            <select
              aria-label={ar ? "القيمة الجماعية" : "Bulk Value"}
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
            {ar ? "تطبيق على المحدد" : "Apply to Selected"}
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
              label={`${ar ? "قاعدة المجموعة" : "Category Rule"}: ${categoryLabel}`}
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
        <Control label={ar ? "البحث عن حساب" : "Search Accounts"}>
          <input
            placeholder={fieldPlaceholder(
              ar ? "البحث عن حساب" : "Search accounts",
              "search",
            )}
            type="search"
            aria-label={ar ? "البحث عن حساب" : "Search Accounts"}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setOffset(0);
            }}
          />
        </Control>
        <Control label={ar ? "اختيار الحساب" : "Select Account"}>
          <select
            aria-label={ar ? "اختيار الحساب" : "Select Account"}
            value={value?.id || ""}
            onChange={(event) =>
              onChange(choices.find((item) => item.id === event.target.value))
            }
          >
            <option value="" data-field-placeholder="true">
              {ar ? "اختر حسابًا" : "Choose an Account"}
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
      <Control label={ar ? "نطاق الاستثناء" : "Exception Scope"}>
        <select
          aria-label={ar ? "نطاق الاستثناء" : "Exception Scope"}
          value={scope}
          onChange={(event) => {
            onScope(event.target.value as NotificationRule["scope"]);
            onTarget("");
          }}
        >
          <option value="all">{ar ? "جميع الأنواع" : "All Events"}</option>
          <option value="category">{ar ? "مجموعة" : "Category"}</option>
          <option value="event">{ar ? "نوع محدد" : "Exact Event"}</option>
        </select>
      </Control>
      {scope !== "all" && (
        <Control label={ar ? "النوع أو المجموعة" : "Event or Category"}>
          <select
            aria-label={ar ? "النوع أو المجموعة" : "Event or Category"}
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
            : "Unavailable Account";
    }
    if (rule.recipient === "accessRole") {
      const item = data.roles.find((item) => item.id === rule.recipientId);
      return item
        ? ar
          ? item.nameAr
          : item.nameEn || item.nameAr
        : ar
          ? "دور غير متاح"
          : "Unavailable Role";
    }
    const item = workspaceRoles.find((item) => item.id === rule.recipientId);
    return item ? item[ar ? "ar" : "en"] : ar ? "غير متاح" : "Unavailable";
  };
  const targetFor = (rule: NotificationRuleSelector) =>
    rule.scope === "all"
      ? ar
        ? "جميع الأنواع"
        : "All Events"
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
              : "Unavailable Event";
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
        <h3>{ar ? "تخصيص المستلمين" : "Customize Recipients"}</h3>
        <Control label={ar ? "نوع المستلم" : "Recipient Type"}>
          <select
            aria-label={ar ? "نوع المستلم" : "Recipient Type"}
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
              {ar ? "دور مساحة العمل" : "Workspace Role"}
            </option>
            <option value="accessRole">
              {ar ? "دور الصلاحيات" : "Access Role"}
            </option>
            <option value="account">
              {ar ? "حساب محدد" : "Individual Account"}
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
                    {ar ? "اختر الدور" : "Choose a Role"}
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
        {ar ? "الاستثناءات الحالية في المسودة" : "Current Draft Exceptions"}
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
              {ar ? "التخصيص مفتوح أعلاه" : "Editing Above"}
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
      <h3>{ar ? "معاينة المسودة" : "Draft Preview"}</h3>
      <p className="callout">
        {ar
          ? "إذا كان هذا الحساب مخوّلًا بمشاهدة الحدث، توضح المعاينة قنوات السياسة فقط. لا تثبت أهلية حدث حقيقي، ولا تعرض محتوى سجلات أو ترسل إشعارات."
          : "If this account is entitled to see the event, this preview shows policy channels only. It does not establish eligibility for a real event, reveal record contents or send notifications."}
      </p>
      <Control label={ar ? "نوع الحدث للمعاينة" : "Preview Event"}>
        <select
          aria-label={ar ? "نوع الحدث للمعاينة" : "Preview Event"}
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
        {ar ? "تقييم المسودة" : "Evaluate Draft"}
      </button>
      {busy && <ResourceLoadingText>{loadingDataText(ar)}</ResourceLoadingText>}
      {inlineError && <p role="alert">{inlineError}</p>}
      {result && evaluated === key && (
        <div className="notification-settings-rule" aria-live="polite">
          <ChannelSummary channels={result.delivery} ar={ar} />
          <p>{ar ? result.reasonAr : result.reasonEn}</p>
          <small>
            {ar ? "وقت التقييم بالقاهرة: " : "Evaluation Time in Cairo: "}
            {date(result.serverNow, ar ? "ar" : "en")}
          </small>
        </div>
      )}
      <div className="notification-settings-presets">
        <button type="button" onClick={showLocalPreview}>
          {ar ? "معاينة على هذه الشاشة" : "Preview on This Screen"}
        </button>
        <button
          type="button"
          onClick={() => void previewSound()}
          disabled={soundBusy}
        >
          <Volume2 size={17} aria-hidden="true" />
          {ar ? "معاينة الصوت على هذا الجهاز" : "Preview Sound on This Device"}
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
  bell?: boolean;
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
          <Control label={ar ? "نوع الحدث في السجل" : "History Event"}>
            <select
              aria-label={ar ? "نوع الحدث في السجل" : "History Event"}
              value={action}
              onChange={(event) => {
                setAction(event.target.value);
                resetPage();
              }}
            >
              <option value="">{ar ? "جميع الأنواع" : "All Events"}</option>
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
              <option value="">{ar ? "جميع القرارات" : "All Decisions"}</option>
              <option value="delivered">
                {ar ? "تم التسليم" : "Delivered"}
              </option>
              <option value="suppressed">
                {ar ? "لم يتم التسليم" : "Suppressed"}
              </option>
            </select>
          </Control>
          <Control label={ar ? "من تاريخ — القاهرة" : "From Date — Cairo"}>
            <NumericDateInput
              aria-label={ar ? "من تاريخ — القاهرة" : "From Date — Cairo"}
              value={from}
              onValue={(value) => {
                setFrom(value);
                resetPage();
              }}
            />
          </Control>
          <Control label={ar ? "حالة القراءة" : "Read Status"}>
            <select
              aria-label={ar ? "حالة القراءة" : "Read Status"}
              value={read}
              onChange={(event) => {
                setRead(event.target.value);
                resetPage();
              }}
            >
              <option value="">{ar ? "جميع الحالات" : "All Statuses"}</option>
              <option value="read">{ar ? "مقروء" : "Read"}</option>
              <option value="unread">{ar ? "غير مقروء" : "Unread"}</option>
            </select>
          </Control>
          <Control label={ar ? "حالة العرض" : "Presentation Status"}>
            <select
              aria-label={ar ? "حالة العرض" : "Presentation Status"}
              value={presentation}
              onChange={(event) => {
                setPresentation(event.target.value);
                resetPage();
              }}
            >
              <option value="">
                {ar ? "كل الحالات" : "All Presentation Statuses"}
              </option>
              <option value="quiet">
                {ar ? "فترة الهدوء" : "Quiet Hours"}
              </option>
              <option value="muted">
                {ar ? "كتم مؤقت" : "Temporary Mute"}
              </option>
            </select>
          </Control>
          <Control label={ar ? "إلى تاريخ — القاهرة" : "To Date — Cairo"}>
            <NumericDateInput
              aria-label={ar ? "إلى تاريخ — القاهرة" : "To Date — Cairo"}
              value={to}
              onValue={(value) => {
                setTo(value);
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
          {ar ? "تحديث السجل" : "Refresh History"}
        </button>
        <p className="muted">
          {ar
            ? "يُعرض سبب الهدوء أو الكتم وحالة القراءة لكل قرار. تُدار قراءة الإشعارات من مركز إشعارات صاحب الحساب، وفق صلاحية مشاهدة الحدث."
            : "Each decision shows quiet/mute explanations and read status. Acknowledgments belong to the account's own notification center and require current event access."}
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
                  : "Quiet Hours"
                : ar
                  ? "كتم مؤقت"
                  : "Temporary Mute"}
            </p>
          )}
          <small>
            {date(item.createdAt, ar ? "ar" : "en")} ·{" "}
            {ar ? "إصدار السياسة" : "Policy Version"} {item.policyVersion} ·{" "}
            {item.bell === false
              ? ar
                ? "لم يدخل مركز الإشعارات"
                : "Not in Notification Center"
              : item.read
                ? ar
                  ? "مقروء"
                  : "Read"
                : ar
                  ? "غير مقروء"
                  : "Unread"}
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
