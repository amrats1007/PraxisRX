import { useState } from "react";
import { Card, CommandForm, Field, useApp } from "../shared/ui";
import { AdministrationSection } from "./administration-design";

export type GuardianMessagingMode = "enabled" | "readOnly" | "disabled";
export type GuardianMessagingSetting = {
  mode: GuardianMessagingMode;
  photos: boolean;
  files: boolean;
  voice: boolean;
  workingHoursOnly: boolean;
};

export const defaultGuardianMessaging: GuardianMessagingSetting = {
  mode: "enabled",
  photos: true,
  files: true,
  voice: true,
  workingHoursOnly: false,
};

export function guardianMessagingSetting(value: any): GuardianMessagingSetting {
  const mode: GuardianMessagingMode =
    value?.mode === "readOnly" || value?.mode === "disabled"
      ? value.mode
      : "enabled";
  return {
    mode,
    photos: value?.photos !== false,
    files: value?.files !== false,
    voice: value?.voice !== false,
    workingHoursOnly: value?.workingHoursOnly === true,
  };
}

/**
 * Administration controls for the guardian portal's Messages application
 * (`portal-messages`). The value is saved inside the shared `security` setting.
 */
export function GuardianMessagingSettings({
  security,
  version,
  canEdit,
  locked,
  hasWorkingHours,
  onSave,
}: {
  security: any;
  version: number;
  canEdit: boolean;
  locked: boolean;
  hasWorkingHours: boolean;
  onSave: (value: any) => Promise<any>;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const saved = guardianMessagingSetting(security?.guardianMessages);
  const [mode, setMode] = useState<GuardianMessagingMode>(saved.mode);
  const allowed = [
    { value: "true", label: ar ? "مسموح" : "Allowed" },
    { value: "false", label: ar ? "غير مسموح" : "Not Allowed" },
  ];
  const restricted = mode !== "enabled";
  const modeHelp: Record<GuardianMessagingMode, [string, string]> = {
    enabled: [
      "يراسل ولي الأمر فريق العيادة وفق أنواع المرفقات والمواعيد أدناه.",
      "Guardians message the clinic team within the attachment types and hours below.",
    ],
    readOnly: [
      "يقرأ ولي الأمر المحادثة وردود الفريق دون إرسال رسائل جديدة. يستطيع الفريق الإرسال.",
      "Guardians read the conversation and team replies without sending new messages. The team can still send.",
    ],
    disabled: [
      "يختفي تطبيق الرسائل من بوابة ولي الأمر، ويصبح صندوق رسائل الفريق للقراءة فقط. تبقى المحادثات محفوظة.",
      "Messages disappears from the guardian portal and the team inbox becomes read-only. Conversations are kept.",
    ],
  };
  return (
    <Card>
      <CommandForm
        editFirst={canEdit}
        editKey={"portal-messages:" + version}
        disabled={locked}
        reset={false}
        onCancel={() => setMode(saved.mode)}
        onSubmit={(v) =>
          onSave({
            ...security,
            guardianMessages: {
              mode: v.guardianMessagesMode,
              photos: restricted
                ? saved.photos
                : v.guardianMessagesPhotos === "true",
              files: restricted
                ? saved.files
                : v.guardianMessagesFiles === "true",
              voice: restricted
                ? saved.voice
                : v.guardianMessagesVoice === "true",
              workingHoursOnly: restricted
                ? saved.workingHoursOnly
                : v.guardianMessagesWorkingHours === "true",
            },
          })
        }
      >
        <AdministrationSection
          className="wide administration-settings-group"
          title={ar ? "إعدادات الرسائل" : "Messaging Settings"}
          description={
            ar
              ? "تحكم في تطبيق الرسائل داخل مساحة ولي الأمر: تشغيله، والمرفقات المسموحة، ومواعيد الإرسال."
              : "Control the Messages app in the guardian space: availability, allowed attachments and sending hours."
          }
        >
          <Field
            name="guardianMessagesMode"
            label={ar ? "حالة الرسائل" : "Messages Status"}
            defaultValue={saved.mode}
            onValue={(value) =>
              setMode(guardianMessagingSetting({ mode: value }).mode)
            }
            options={[
              { value: "enabled", label: ar ? "مفعّلة" : "Enabled" },
              { value: "readOnly", label: ar ? "قراءة فقط" : "Read Only" },
              { value: "disabled", label: ar ? "متوقفة" : "Turned Off" },
            ]}
          />
          <p className="muted" data-guardian-messages-help={mode}>
            {modeHelp[mode][ar ? 0 : 1]}
          </p>
          <Field
            name="guardianMessagesPhotos"
            label={ar ? "إرسال الصور" : "Send Photos"}
            defaultValue={String(saved.photos)}
            options={allowed}
            disabled={restricted}
          />
          <Field
            name="guardianMessagesFiles"
            label={ar ? "إرسال ملفات PDF" : "Send PDF Files"}
            defaultValue={String(saved.files)}
            options={allowed}
            disabled={restricted}
          />
          <Field
            name="guardianMessagesVoice"
            label={ar ? "الرسائل الصوتية" : "Voice Messages"}
            defaultValue={String(saved.voice)}
            options={allowed}
            disabled={restricted}
          />
          <Field
            name="guardianMessagesWorkingHours"
            label={ar ? "مواعيد الإرسال" : "Sending Hours"}
            defaultValue={String(saved.workingHoursOnly)}
            disabled={restricted}
            options={[
              { value: "false", label: ar ? "في أي وقت" : "Any Time" },
              {
                value: "true",
                label: ar
                  ? "خلال ساعات العمل فقط"
                  : "During Working Hours Only",
              },
            ]}
          />
          <p className="muted">
            {hasWorkingHours
              ? ar
                ? "تُحسب ساعات العمل من تطبيق «ساعات العمل» بتوقيت القاهرة، وتُعد أيام الإجازة مغلقة. تنطبق القيود على ولي الأمر فقط، ويبقى إرسال الفريق دون قيود."
                : "Working hours come from the Working Hours app in Cairo time, and holidays count as closed. Limits apply to guardians only; the team can always send."
              : ar
                ? "لم تُحفظ ساعات العمل بعد؛ لن يُطبّق قيد المواعيد حتى تحفظها من تطبيق «ساعات العمل»."
                : "Working hours are not saved yet; the hours limit applies once you save them in the Working Hours app."}
          </p>
        </AdministrationSection>
      </CommandForm>
    </Card>
  );
}
