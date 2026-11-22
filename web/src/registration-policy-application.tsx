import { useEffect, useState } from "react";
import { api, type Row } from "./api";
import { Card, CommandForm, useApp } from "./ui";
import { useApplicationOperation } from "./application-access";
import {
  RegistrationPolicyLinks,
  RegistrationPolicyNavigation,
  RegistrationPolicySettings,
  type RegistrationPolicy,
} from "./registration-policy-settings";

export function RegistrationPolicyApplication({
  values,
  refreshing,
  readError,
  reload,
}: {
  values: Row;
  refreshing: boolean;
  readError: string;
  reload: () => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const incoming: RegistrationPolicy = values.registrationPolicy || {
    blockBookingWithOpenVisit: true,
  };
  const incomingVersion = values._versions?.registrationPolicy ?? 0;
  const [snapshot, setSnapshot] = useState({
    value: incoming,
    version: incomingVersion,
  });
  const [draft, setDraft] = useState<RegistrationPolicy>(() =>
    structuredClone(incoming),
  );
  const dirty = JSON.stringify(draft) !== JSON.stringify(snapshot.value);
  const stale = incomingVersion > snapshot.version && dirty;
  useEffect(() => {
    if (incomingVersion > snapshot.version && !dirty) {
      setSnapshot({ value: incoming, version: incomingVersion });
      setDraft(structuredClone(incoming));
    }
  }, [incomingVersion, snapshot.version, dirty, incoming]);
  const canAdd = useApplicationOperation("settings.create"),
    canEdit = useApplicationOperation("settings.manage");
  const canSave = snapshot.version === 0 ? canAdd : canEdit || canAdd;
  return (
    <div className="registration-policy-layout">
      <Card className="registration-policy-editor">
        <p className="callout registration-policy-intro">
          {ar
            ? "يمكن تسجيل حضور الحجوزات القائمة حتى عند إيقاف إنشاء حجوزات جديدة."
            : "Attendance can still be recorded for existing bookings when new bookings are turned off."}
        </p>
        {(stale || readError) && (
          <div role="alert" className="callout registration-policy-alert">
            <p>
              {readError ||
                (ar
                  ? "تغيرت القواعد من جهاز آخر. أعد تحميل النسخة الأحدث قبل الحفظ."
                  : "Rules changed on another device. Reload the latest version before saving.")}
            </p>
            <button
              type="button"
              onClick={() => {
                if (stale) {
                  setSnapshot({ value: incoming, version: incomingVersion });
                  setDraft(structuredClone(incoming));
                } else reload();
              }}
            >
              {ar ? "تحميل النسخة الأحدث" : "Load Latest Version"}
            </button>
          </div>
        )}
        <RegistrationPolicyNavigation />
        <CommandForm
          ariaLabel={
            ar ? "قواعد تسجيل وحجز الزيارات" : "Registration & Booking Rules"
          }
          className="registration-policy-form"
          editFirst={snapshot.version > 0}
          editKey={`registrationPolicy:${snapshot.version}`}
          reset={false}
          disabled={!canSave || refreshing || !!readError || stale}
          onCancel={() => setDraft(structuredClone(snapshot.value))}
          onSubmit={async () => {
            const saved = await api<Row>(
              "/staff/settings/registrationPolicy",
              "PUT",
              { version: snapshot.version, value: draft },
            );
            setSnapshot({ value: saved.value, version: saved.version });
            setDraft(structuredClone(saved.value));
          }}
        >
          <RegistrationPolicySettings
            value={draft}
            disabled={snapshot.version > 0 && !canEdit}
            onChange={setDraft}
          />
        </CommandForm>
      </Card>
      <RegistrationPolicyLinks />
    </div>
  );
}
