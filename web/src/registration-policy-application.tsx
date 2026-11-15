import { useEffect, useState } from "react";
import { api, type Row } from "./api";
import { Card, CommandForm, useApp } from "./ui";
import { useApplicationOperation } from "./application-access";
import {
  AdministrationSummary,
  AdministrationStatus,
} from "./administration-design";
import {
  RegistrationPolicySettings,
  RegistrationPolicyLinks,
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
    <Card
      title={
        ar ? "قواعد تسجيل الزيارات والحجز" : "Registration and booking rules"
      }
    >
      <AdministrationSummary>
        <AdministrationStatus tone={stale || dirty ? "warning" : "success"}>
          {stale
            ? ar
              ? "توجد نسخة أحدث"
              : "Newer version available"
            : dirty
              ? ar
                ? "تغييرات غير محفوظة"
                : "Unsaved changes"
              : snapshot.version === 0
                ? ar
                  ? "القيم الافتراضية"
                  : "Default values"
                : ar
                  ? "الإعدادات محفوظة"
                  : "Settings saved"}
        </AdministrationStatus>
      </AdministrationSummary>
      {(stale || readError) && (
        <p role="alert" className="callout">
          {readError ||
            (ar
              ? "تغيرت القواعد من جهاز آخر. أعد تحميل النسخة الأحدث قبل الحفظ."
              : "Rules changed on another device. Reload the latest version before saving.")}{" "}
          <button
            type="button"
            onClick={() => {
              if (stale) {
                setSnapshot({ value: incoming, version: incomingVersion });
                setDraft(structuredClone(incoming));
              } else reload();
            }}
          >
            {ar ? "تحميل النسخة الأحدث" : "Load latest version"}
          </button>
        </p>
      )}
      <RegistrationPolicyLinks />
      <CommandForm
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
  );
}
