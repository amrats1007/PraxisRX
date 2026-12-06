import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { ToggleState } from "../shared/toggle-state";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { api, type Row } from "../shared/api";
import { useApplicationOperation } from "../access/application-access";
import { Card, CommandForm, useApp } from "../shared/ui";
import {
  AdministrationSection,
  AdministrationStatus,
  AdministrationSummary,
} from "../administration/administration-design";
import {
  defaultRegistrationSources,
  type RegistrationSources,
  type RegistrationSource,
} from "./registration-sources-model";
import "./registration-sources.css";

export function RegistrationSourcesSettings({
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
  const { actor, lang } = useApp(),
    ar = lang === "ar";
  const incoming = (values.registrationSources ||
    defaultRegistrationSources()) as RegistrationSources;
  const incomingVersion = values._versions?.registrationSources ?? 0;
  const [snapshot, setSnapshot] = useState({
    value: incoming,
    version: incomingVersion,
  });
  const [draft, setDraft] = useState<RegistrationSources>(() =>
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
  const label = (source: RegistrationSource) =>
    source[ar ? "nameAr" : "nameEn"] ||
    source.nameAr ||
    (ar ? "مصدر جديد" : "New Source");
  const update = (id: string, patch: Partial<RegistrationSource>) =>
    setDraft({
      ...draft,
      sources: draft.sources.map((source) =>
        source.id === id ? { ...source, ...patch } : source,
      ),
    });
  const move = (index: number, offset: number) => {
    const sources = [...draft.sources];
    [sources[index], sources[index + offset]] = [
      sources[index + offset],
      sources[index],
    ];
    setDraft({ ...draft, sources });
  };
  return (
    <Card
      title={ar ? "مصادر التسجيل والحجز" : "Registration & Booking Sources"}
    >
      <AdministrationSummary>
        <AdministrationStatus
          tone={stale ? "warning" : dirty ? "warning" : "success"}
        >
          {stale
            ? ar
              ? "توجد نسخة أحدث"
              : "Newer Version Available"
            : dirty
              ? ar
                ? "تغييرات غير محفوظة"
                : "Unsaved Changes"
              : ar
                ? "الإعدادات محفوظة"
                : "Settings Saved"}
        </AdministrationStatus>
        <span>
          {ar ? "المصادر" : "Sources"}: <strong>{draft.sources.length}</strong>
        </span>
      </AdministrationSummary>
      {(stale || readError) && (
        <p role="alert" className="callout">
          {readError ||
            (ar
              ? "تغيرت الإعدادات من جهاز آخر. احتفظ بتعديلاتك أو أعد تحميل النسخة الأحدث قبل الحفظ."
              : "Settings changed on another device. Reload the latest version before saving.")}{" "}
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
        </p>
      )}
      <CommandForm
        editFirst={snapshot.version > 0}
        editKey={`registrationSources:${snapshot.version}`}
        reset={false}
        disabled={!canSave || refreshing || !!readError || stale}
        onCancel={() => setDraft(structuredClone(snapshot.value))}
        onSubmit={async () => {
          const value = {
            ...draft,
            sources: draft.sources.map((source) => ({
              ...source,
              nameAr: source.nameAr.trim(),
              nameEn: source.nameEn.trim(),
            })),
          };
          const result = await api<Row>(
            "/staff/settings/registrationSources",
            "PUT",
            { version: snapshot.version, value },
          );
          setSnapshot({ value: result.value, version: result.version });
          setDraft(structuredClone(result.value));
        }}
      >
        <AdministrationSection
          className="registration-sources-defaults wide administration-settings-group"
          title={ar ? "المصادر الافتراضية" : "Default Sources"}
          description={
            ar
              ? "المصدر الذي يُختار تلقائيًا عند تسجيل زيارة جديدة أو إنشاء حجز جديد، ويمكن تغييره في كل زيارة."
              : "The source preselected for each new visit registration or booking; it can still be changed per visit."
          }
        >
          {(["defaultRegistration", "defaultBooking"] as const).map((key) => (
            <label className="field" key={key}>
              <span>
                {key === "defaultRegistration"
                  ? ar
                    ? "مصدر التسجيل الافتراضي"
                    : "Default Registration Source"
                  : ar
                    ? "مصدر الحجز الافتراضي"
                    : "Default Booking Source"}
                <RequiredMark />
              </span>
              <select
                aria-label={
                  key === "defaultRegistration"
                    ? ar
                      ? "مصدر التسجيل الافتراضي"
                      : "Default Registration Source"
                    : ar
                      ? "مصدر الحجز الافتراضي"
                      : "Default Booking Source"
                }
                required
                disabled={snapshot.version > 0 && !canEdit}
                value={draft[key]}
                onChange={(event) =>
                  setDraft({ ...draft, [key]: event.target.value })
                }
              >
                <option value="" data-field-placeholder="true">
                  {fieldPlaceholder(
                    key === "defaultRegistration"
                      ? ar
                        ? "مصدر التسجيل الافتراضي"
                        : "Default registration source"
                      : ar
                        ? "مصدر الحجز الافتراضي"
                        : "Default booking source",
                    "select",
                  )}
                </option>
                {draft.sources
                  .filter((source) => source.enabled)
                  .map((source) => (
                    <option key={source.id} value={source.id}>
                      {label(source)}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </AdministrationSection>
        <AdministrationSection
          className="registration-sources-list wide administration-settings-collection"
          title={ar ? "المصادر المتاحة" : "Available Sources"}
          description={
            ar ? (
              <>
                {
                  "حدّد الخيارات المتاحة للاستقبال ومصدر التسجيل والحجز الافتراضي."
                }
                <br />
                {
                  "تعطيل مصدر يُخفيه من الاختيارات الجديدة ويحتفظ به في الزيارات السابقة."
                }
              </>
            ) : (
              <>
                {"Manage reception choices and defaults."}
                <br />
                {
                  "Disabled sources remain on existing visits and are hidden from new selections."
                }
              </>
            )
          }
        >
          {draft.sources.map((source, index) => {
            const existing = snapshot.value.sources.some(
              (old) => old.id === source.id,
            );
            const editable =
              canEdit ||
              (!existing && canAdd) ||
              (snapshot.version === 0 && canAdd);
            return (
              <section
                className="registration-source-row"
                key={source.id}
                aria-label={`${ar ? "مصدر" : "Source"} ${index + 1}`}
              >
                <span
                  className="registration-source-position"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                {(["nameAr", "nameEn"] as const).map((key) => (
                  <label className="field" key={key}>
                    <span>
                      {key === "nameAr"
                        ? ar
                          ? "الاسم بالعربية"
                          : "Arabic Name"
                        : ar
                          ? "الاسم بالإنجليزية"
                          : "English Name"}
                      <RequiredMark />
                    </span>
                    <input
                      aria-label={
                        key === "nameAr"
                          ? ar
                            ? "الاسم بالعربية"
                            : "Arabic Name"
                          : ar
                            ? "الاسم بالإنجليزية"
                            : "English Name"
                      }
                      placeholder={fieldPlaceholder(
                        key === "nameAr"
                          ? ar
                            ? "الاسم بالعربية"
                            : "Arabic name"
                          : ar
                            ? "الاسم بالإنجليزية"
                            : "English name",
                        "text",
                      )}
                      required
                      maxLength={100}
                      dir={key === "nameAr" ? "rtl" : "ltr"}
                      value={source[key]}
                      disabled={!editable}
                      onChange={(event) =>
                        update(source.id, { [key]: event.target.value })
                      }
                    />
                  </label>
                ))}
                <label className="check system-toggle">
                  <input
                    type="checkbox"
                    checked={source.enabled}
                    disabled={!editable}
                    onChange={(event) =>
                      update(source.id, { enabled: event.target.checked })
                    }
                  />
                  <ToggleState ar={ar} enabled={source.enabled} />
                </label>
                <div className="registration-source-actions">
                  <button
                    type="button"
                    aria-label={ar ? "نقل لأعلى" : "Move Up"}
                    disabled={!canEdit || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp size={17} />
                  </button>
                  <button
                    type="button"
                    aria-label={ar ? "نقل لأسفل" : "Move Down"}
                    disabled={!canEdit || index === draft.sources.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown size={17} />
                  </button>
                  {!existing && (
                    <button
                      data-action="delete"
                      type="button"
                      aria-label={
                        ar ? "حذف المصدر الجديد" : "Remove New Source"
                      }
                      onClick={() =>
                        setDraft({
                          ...draft,
                          sources: draft.sources.filter(
                            (item) => item.id !== source.id,
                          ),
                        })
                      }
                    >
                      <Trash2 size={17} />
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </AdministrationSection>
        <div className="wide">
          <button
            type="button"
            disabled={!canAdd || draft.sources.length >= 100}
            onClick={() =>
              setDraft({
                ...draft,
                sources: [
                  ...draft.sources,
                  {
                    id: `source-${crypto.randomUUID()}`,
                    nameAr: "",
                    nameEn: "",
                    enabled: true,
                  },
                ],
              })
            }
          >
            <Plus size={17} />
            {ar ? "إضافة مصدر" : "Add Source"}
          </button>
        </div>
      </CommandForm>
    </Card>
  );
}
