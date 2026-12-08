import { useEffect, useState } from "react";
import { Volume2 } from "lucide-react";
import { api, ApiError } from "../shared/api";
import { RequiredMark } from "../shared/required-mark";
import { ToggleState } from "../shared/toggle-state";
import {
  administrationApplication,
  administrationApplicationAllowed,
} from "../administration/administration-model";
import { AdministrationSection } from "../administration/administration-design";
import { useApplicationOperation } from "../access/application-access";
import { Card, CommandForm, State, useApp, useResource } from "../shared/ui";
import { previewNotificationSound } from "./notification-presentation";
import { NotificationHistory } from "./notification-history";
import "./notification-settings.css";

export type NotificationPortal = "staff" | "guardian";
export type NotificationKind = {
  id: string;
  portal: NotificationPortal;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  default: boolean;
};
export type NotificationPolicy = {
  schema: number;
  enabled: boolean;
  portals: { staff: boolean; guardian: boolean };
  popup: boolean;
  sound: boolean;
  quiet: { enabled: boolean; start: string; end: string };
  kinds: Record<string, boolean>;
};
export type NotificationSettingsData = {
  version: number;
  policy: NotificationPolicy;
  kinds: NotificationKind[];
  serverNow: string;
};

// The sound plays at the fixed volume the server uses for every notification.
const previewVolume = 0.35;

function Switch({
  label,
  description,
  checked,
  disabled = false,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { lang } = useApp();
  return (
    <div className="notification-settings-switch">
      <span>
        <strong>{label}</strong>
        {description && <small>{description}</small>}
      </span>
      <label className="check system-toggle">
        <input
          type="checkbox"
          role="switch"
          aria-label={label}
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        <ToggleState ar={lang === "ar"} enabled={checked} />
      </label>
    </div>
  );
}

export function NotificationSettings({ section }: { section?: string }) {
  const { actor } = useApp();
  const allowed = administrationApplicationAllowed(
    actor,
    administrationApplication("notifications")!,
  );
  const history = section === "history";
  const resource = useResource<NotificationSettingsData>(
    allowed ? "/staff/notification-settings" : null,
  );
  if (!allowed) return null;
  if (!resource.data) return <State resource={resource}>{null}</State>;
  if (history) return <NotificationHistory kinds={resource.data.kinds} />;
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
  const [editEpoch, setEditEpoch] = useState(0);
  const [conflict, setConflict] = useState(false);
  const [soundBusy, setSoundBusy] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(snapshot.policy);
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
      const played = await previewNotificationSound(previewVolume);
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
  const kindList = (portal: NotificationPortal) =>
    snapshot.kinds
      .filter((kind) => kind.portal === portal)
      .map((kind) => (
        <Switch
          key={kind.id}
          label={ar ? kind.titleAr : kind.titleEn}
          description={ar ? kind.descriptionAr : kind.descriptionEn}
          checked={draft.kinds[kind.id] ?? kind.default}
          disabled={!draft.enabled || !draft.portals[portal]}
          onChange={(value) =>
            setDraft({ ...draft, kinds: { ...draft.kinds, [kind.id]: value } })
          }
        />
      ));
  return (
    <Card className="notification-settings">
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
              ? "حفظ شخص آخر الإعدادات بعد فتحك لها. حمّل أحدث نسخة ثم أعد تعديلك."
              : "Someone else saved these settings after you opened them. Load the latest version, then make your change again."}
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
          if (draft.quiet.enabled && draft.quiet.start === draft.quiet.end)
            throw new Error(
              ar
                ? "يجب أن تختلف بداية ساعات الهدوء عن نهايتها."
                : "Quiet hours must start and end at different times.",
            );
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
        <AdministrationSection
          className="notification-settings-group"
          title={ar ? "تشغيل الإشعارات" : "Turn Notifications On"}
          description={
            ar
              ? "عند الإيقاف لا يُرسل أي إشعار ولا يُسجّل في السجل."
              : "When off, nothing is sent and nothing is recorded in the log."
          }
        >
          <Switch
            label={ar ? "الإشعارات" : "Notifications"}
            checked={draft.enabled}
            onChange={(enabled) => setDraft({ ...draft, enabled })}
          />
          <Switch
            label={ar ? "فريق العيادة" : "Clinic Team"}
            checked={draft.portals.staff}
            disabled={!draft.enabled}
            onChange={(staff) =>
              setDraft({ ...draft, portals: { ...draft.portals, staff } })
            }
          />
          <Switch
            label={ar ? "أولياء الأمور" : "Guardians"}
            checked={draft.portals.guardian}
            disabled={!draft.enabled}
            onChange={(guardian) =>
              setDraft({ ...draft, portals: { ...draft.portals, guardian } })
            }
          />
        </AdministrationSection>
        <AdministrationSection
          className="notification-settings-group"
          title={ar ? "طريقة التنبيه" : "How People Are Alerted"}
          description={
            ar
              ? "يصل كل إشعار إلى جرس الإشعارات دائمًا. هذه الخيارات تضيف تنبيهًا أثناء فتح PraxisRX."
              : "Every notification always reaches the bell. These options add an alert while PraxisRX is open."
          }
        >
          <Switch
            label={ar ? "إظهار تنبيه على الشاشة" : "Show an On-Screen Alert"}
            checked={draft.popup}
            onChange={(popup) => setDraft({ ...draft, popup })}
          />
          <Switch
            label={ar ? "تشغيل صوت" : "Play a Sound"}
            checked={draft.sound}
            onChange={(sound) => setDraft({ ...draft, sound })}
          />
          <Switch
            label={ar ? "ساعات الهدوء" : "Quiet Hours"}
            description={
              ar
                ? "لا تنبيه ولا صوت في هذه الساعات (بتوقيت القاهرة)، ويبقى الإشعار في الجرس."
                : "No alert or sound during these hours (Cairo time); the notification stays in the bell."
            }
            checked={draft.quiet.enabled}
            onChange={(enabled) =>
              setDraft({ ...draft, quiet: { ...draft.quiet, enabled } })
            }
          />
          {draft.quiet.enabled && (
            <div className="notification-settings-quiet">
              {(["start", "end"] as const).map((key) => {
                const label =
                  key === "start"
                    ? ar
                      ? "من الساعة"
                      : "From"
                    : ar
                      ? "إلى الساعة"
                      : "Until";
                return (
                  <label className="field" key={key}>
                    <span>
                      {label}
                      <RequiredMark required />
                    </span>
                    <input
                      aria-label={label}
                      type="time"
                      lang="en"
                      required
                      value={draft.quiet[key]}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          quiet: { ...draft.quiet, [key]: event.target.value },
                        })
                      }
                    />
                  </label>
                );
              })}
            </div>
          )}
        </AdministrationSection>
        <AdministrationSection
          className="notification-settings-group"
          title={ar ? "إشعارات فريق العيادة" : "Clinic Team Notifications"}
          description={
            ar
              ? "يصل كل إشعار فقط لمن يملك صلاحية التعامل معه."
              : "Each notification reaches only the people allowed to act on it."
          }
        >
          {kindList("staff")}
        </AdministrationSection>
        <AdministrationSection
          className="notification-settings-group"
          title={ar ? "إشعارات أولياء الأمور" : "Guardian Notifications"}
          description={
            ar
              ? "تخضع لإتاحة الخدمة في بوابة أولياء الأمور، وتصل فقط لولي أمر المريض المعني."
              : "Subject to the service being available in the guardian portal, and sent only to the patient's own guardian."
          }
        >
          {kindList("guardian")}
        </AdministrationSection>
        {dirty && (
          <p className="muted" aria-live="polite">
            {ar
              ? "تغييرات غير محفوظة. تسري بعد الحفظ على الإشعارات الجديدة."
              : "Unsaved changes. Once saved, they apply to new notifications."}
          </p>
        )}
      </CommandForm>
      {/* Outside the form: hearing the sound needs no edit mode and saves nothing. */}
      <div className="notification-settings-sound-test">
        <span>
          {ar
            ? "اسمع صوت الإشعار على هذا الجهاز فقط."
            : "Hear the notification sound on this device only."}
        </span>
        <button
          type="button"
          onClick={() => void previewSound()}
          disabled={soundBusy}
        >
          <Volume2 size={17} aria-hidden="true" />
          {ar ? "تجربة الصوت" : "Test Sound"}
        </button>
      </div>
    </Card>
  );
}
