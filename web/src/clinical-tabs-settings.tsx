import { useRef, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  LayoutPanelTop,
  Plus,
  Star,
  Trash2,
} from "lucide-react";
import { api, type Row } from "./api";
import { Card, useApp } from "./ui";
import { ActionButton } from "./action-button";
import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { toggleStateText } from "./toggle-state-text";
import { FormEditButton, useFormEditMode } from "./form-edit-mode";
import { useOperationFeedback } from "./operation-feedback";
import {
  useApplicationMutation,
  useApplicationOperation,
} from "./application-access";
import {
  AdministrationEditorLayout,
  AdministrationSection,
  AdministrationStatus,
  AdministrationSummary,
} from "./administration-design";
import {
  AdministrationListSearch,
  AdministrationRecordList,
  AdministrationRecordPrompt,
  useAdministrationCatalogSearch,
} from "./administration-record-list";
import {
  ExaminationInput,
  examinationLabel,
  examinationTypes,
  hasExaminationOptions,
} from "./examination-fields";
import {
  activeExaminationFields,
  examinationConditionProblem,
} from "./examination-values";
import {
  ExaminationConditionEditor,
  examinationConditionSummary,
} from "./examination-condition-editor";
import {
  builtinClinicalTabs,
  clinicalTabIcon,
  clinicalTabIcons,
  clinicalTabName,
  editableClinicalTabs,
  newCustomClinicalTabId,
  type ClinicalTabSetting,
  type ClinicalTabsSetting,
} from "./clinical-tabs-model";
import "./administration-catalogs.css";
import "./examination-settings.css";
import "./clinical-tabs-settings.css";

const iconNames: Record<string, [string, string]> = {
  stethoscope: ["سماعة طبية", "Stethoscope"],
  clipboard: ["لوحة ملاحظات", "Clipboard"],
  file: ["ملف", "File"],
  chart: ["رسم بيانى", "Chart"],
  pen: ["قلم", "Pen"],
  pill: ["دواء", "Pill"],
  syringe: ["حقنة", "Syringe"],
  calendar: ["تقويم", "Calendar"],
  heart: ["القلب", "Heart"],
  activity: ["نشاط", "Activity"],
  brain: ["المخ", "Brain"],
  eye: ["العين", "Eye"],
  ear: ["الأذن", "Ear"],
  baby: ["طفل", "Baby"],
  thermometer: ["ترمومتر", "Thermometer"],
  bone: ["العظام", "Bone"],
  smile: ["الفم والأسنان", "Mouth & Teeth"],
  notebook: ["دفتر", "Notebook"],
  microscope: ["ميكروسكوب", "Microscope"],
  droplet: ["قطرة", "Droplet"],
  wind: ["التنفس", "Breathing"],
  apple: ["التغذية", "Nutrition"],
  ruler: ["مسطرة", "Ruler"],
  flask: ["معمل", "Laboratory"],
  shield: ["وقاية", "Prevention"],
};

function compactTabs(tabs: ClinicalTabSetting[]): ClinicalTabSetting[] {
  return tabs.map((tab) => {
    const nameAr = (tab.nameAr || "").trim(),
      nameEn = (tab.nameEn || "").trim();
    if (tab.custom)
      return {
        id: tab.id,
        custom: true,
        enabled: !!tab.enabled,
        nameAr,
        nameEn,
        ...(tab.icon ? { icon: tab.icon } : {}),
        fields: (tab.fields || []).map((field) => ({
          ...field,
          nameAr: (field.nameAr || "").trim(),
          nameEn: (field.nameEn || "").trim(),
          options: hasExaminationOptions(field.type)
            ? (field.options || []).map((option: Row) => ({
                ...option,
                nameAr: (option.nameAr || "").trim(),
                nameEn: (option.nameEn || "").trim(),
              }))
            : [],
        })),
      };
    return {
      id: tab.id,
      enabled: !!tab.enabled,
      ...(nameAr ? { nameAr } : {}),
      ...(nameEn ? { nameEn } : {}),
      ...(tab.icon ? { icon: tab.icon } : {}),
    };
  });
}

export function ClinicalTabsSettings({ values }: { values: Row }) {
  const { lang, t, actor, accessRevision, online, notify, changed } = useApp(),
    ar = lang === "ar";
  const applicationWritable = useApplicationMutation();
  const canAdd = useApplicationOperation("settings.create"),
    canEdit = useApplicationOperation("settings.manage"),
    canDelete = useApplicationOperation("settings.delete");
  const saved: ClinicalTabsSetting | undefined =
    values.clinicalMasterData?.clinicalTabs;
  const original = editableClinicalTabs(saved);
  const originalIds = new Set(original.map((tab) => tab.id));
  const [tabs, setTabs] = useState<ClinicalTabSetting[]>(original),
    [defaultTab, setDefaultTab] = useState(saved?.defaultTab || ""),
    [selected, setSelected] = useState<string>(),
    [busy, setBusy] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback();
  const submitting = useRef(false),
    version = values._versions?.clinicalMasterData || 0;
  const edit = useFormEditMode(
    canEdit && version > 0,
    JSON.stringify([actor?.id, accessRevision, version]),
  );
  const disabled = busy || edit.locked || !online || !applicationWritable;
  const tab = tabs.find((item) => item.id === selected);
  const isNew = (id?: string) => !!id && !originalIds.has(id);
  const mayEditTab = canEdit || isNew(selected);
  const label = (item: ClinicalTabSetting) =>
    clinicalTabName(item, ar) || (ar ? "تابة جديدة" : "New Tab");
  const list = useAdministrationCatalogSearch(
    tabs.map((item, index) => ({
      id: item.id,
      enabled: item.enabled,
      nameAr: clinicalTabName(item, true) || "تابة جديدة",
      nameEn: clinicalTabName(item, false) || "New Tab",
      item,
      index,
    })),
  );
  const visibleLabel = ar ? "ظاهرة" : "Visible";
  const hiddenLabel = ar ? "مخفية" : "Hidden";
  const canReorder = !disabled && canEdit && !list.filtering;
  const update = (key: keyof ClinicalTabSetting, value: any) =>
    setTabs((previous) =>
      previous.map((item) =>
        item.id === selected ? { ...item, [key]: value } : item,
      ),
    );
  const move = (id: string, offset: number) => {
    if (!canReorder) return;
    setTabs((previous) => {
      const index = previous.findIndex((item) => item.id === id);
      if (index < 0 || index + offset < 0 || index + offset >= previous.length)
        return previous;
      const next = [...previous];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    });
  };
  const addTab = () => {
    if (!canAdd) return;
    edit.begin();
    const item: ClinicalTabSetting = {
      id: newCustomClinicalTabId(),
      custom: true,
      enabled: true,
      nameAr: "",
      nameEn: "",
      icon: "notebook",
      fields: [
        {
          id: crypto.randomUUID(),
          nameAr: "",
          nameEn: "",
          type: "textarea",
          required: false,
          enabled: true,
          options: [],
        },
      ],
    };
    setTabs((all) => [...all, item]);
    list.reset();
    setSelected(item.id);
  };
  const removeTab = () => {
    if (!tab?.custom) return;
    const next = tabs.filter((item) => item.id !== tab.id);
    setTabs(next);
    if (defaultTab === tab.id) setDefaultTab("");
    setSelected(undefined);
  };
  const enabledCount = tabs.filter((item) => item.enabled).length;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (disabled || submitting.current) return;
    if (!enabledCount) {
      setError(
        ar
          ? "يجب أن تظل تابة واحدة على الأقل ظاهرة."
          : "Keep at least one tab visible.",
      );
      return;
    }
    const incomplete = tabs.find(
      (item) =>
        item.custom &&
        (!item.nameAr?.trim() ||
          !item.nameEn?.trim() ||
          !(item.fields || []).length ||
          (item.fields || []).some(
            (field) =>
              !field.nameAr?.trim() ||
              !field.nameEn?.trim() ||
              (hasExaminationOptions(field.type) &&
                (!(field.options || []).length ||
                  field.options.some(
                    (option: Row) =>
                      !option.nameAr?.trim() || !option.nameEn?.trim(),
                  ))),
          )),
    );
    if (incomplete) {
      list.reset();
      setSelected(incomplete.id);
      setError(
        ar
          ? "أكمل اسم التابة المضافة بالعربية والإنجليزية، وأضف بندًا واحدًا على الأقل مكتمل الاسم والاختيارات."
          : "Complete the added tab's Arabic/English names and at least one fully labeled field with its choices.",
      );
      return;
    }
    for (const item of tabs.filter((candidate) => candidate.custom)) {
      const fields = item.fields || [];
      const linked = fields.find((field) =>
        examinationConditionProblem(fields, field, ar),
      );
      if (linked) {
        list.reset();
        setSelected(item.id);
        setError(examinationConditionProblem(fields, linked, ar));
        return;
      }
    }
    const preferred = tabs.find((item) => item.id === defaultTab);
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await api("/staff/settings/clinicalMasterData", "PUT", {
        version,
        value: {
          ...values.clinicalMasterData,
          clinicalTabs: {
            ...(preferred?.enabled ? { defaultTab } : {}),
            tabs: compactTabs(tabs),
          },
        },
      });
      edit.end();
      notify(
        ar
          ? "تم حفظ عناصر الكشف على المرضى"
          : "Patient examination items saved",
      );
      changed();
    } catch (e) {
      reportError(e);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const builtin = builtinClinicalTabs.find((item) => item.id === tab?.id);
  return (
    <Card
      title={
        <>
          <LayoutPanelTop size={22} aria-hidden="true" />
          {ar ? "عناصر الكشف على المرضى" : "Patient Examination Items"}
        </>
      }
      className="examination-settings clinical-tabs-settings"
    >
      <p className="muted">
        {ar
          ? "رتّب تابات شاشة الكشف على المريض، وغيّر أسماءها وأيقوناتها، وأخفِ ما لا تحتاجه، وأضف تابات جديدة ببنود خاصة بعيادتك. تظهر التابات للطبيب حسب صلاحياته."
          : "Order the patient examination tabs, rename them, change their icons, hide what you do not need and add new tabs with your clinic's own fields. Physicians still see only the tabs their access allows."}
      </p>
      {inlineError && (
        <div className="callout" role="alert">
          {inlineError}
        </div>
      )}
      <AdministrationSummary>
        <span>
          <strong>{tabs.length}</strong> {ar ? "تابات" : "tabs"}
        </span>
        <span>
          <strong>{enabledCount}</strong> {ar ? "ظاهرة" : "visible"}
        </span>
        <span>
          <strong>{tabs.filter((item) => item.custom).length}</strong>{" "}
          {ar ? "مضافة" : "added"}
        </span>
      </AdministrationSummary>
      <div
        className="clinical-tabs-preview"
        aria-label={ar ? "معاينة شريط التابات" : "Tab Bar Preview"}
        role="group"
      >
        {tabs
          .filter((item) => item.enabled)
          .map((item) => {
            const Icon = clinicalTabIcon(item);
            return (
              <span
                key={item.id}
                className={
                  (defaultTab || tabs.find((t) => t.enabled)?.id) === item.id
                    ? "active"
                    : ""
                }
              >
                <Icon size={16} aria-hidden="true" />
                {label(item)}
              </span>
            );
          })}
      </div>
      <form className="admin-form" onSubmit={submit}>
        <AdministrationEditorLayout
          compact
          className="examination-builder"
          navigation={
            <AdministrationRecordList
              tableClassName="clinical-tabs-list"
              scrollLabel={ar ? "التابات" : "Examination Tabs"}
              rows={list.rows}
              listKey={list.listKey}
              selectedId={selected}
              rowLabel={({ item }) => label(item)}
              onSelect={({ id }) => setSelected(id)}
              selectionDisabled={busy}
              emptyContext="administrationRecordSearch"
              filters={
                <>
                  <AdministrationListSearch
                    label={ar ? "البحث في التابات" : "Search Tabs"}
                    value={list.search}
                    onChange={list.setSearch}
                  />
                  <label className="field">
                    <span>{t("status")}</span>
                    <select
                      value={list.status}
                      onChange={(event) => list.setStatus(event.target.value)}
                    >
                      <option value="">{ar ? "الكل" : "All"}</option>
                      <option value="true">{visibleLabel}</option>
                      <option value="false">{hiddenLabel}</option>
                    </select>
                  </label>
                </>
              }
              actions={
                <button
                  type="button"
                  className="primary clinical-tab-add"
                  disabled={busy || !online || !canAdd || !applicationWritable}
                  onClick={addTab}
                >
                  <Plus size={17} aria-hidden="true" />
                  {ar ? "إضافة تابة" : "Add Tab"}
                </button>
              }
              columns={[
                {
                  key: "name",
                  title: t("name"),
                  render: ({ item, index }) => {
                    const Icon = clinicalTabIcon(item);
                    return (
                      <span className="admin-record-name">
                        <strong className="clinical-tab-row-name">
                          <Icon size={16} aria-hidden="true" />
                          <span>
                            <bdi>{index + 1}.</bdi> <bdi>{label(item)}</bdi>
                          </span>
                        </strong>
                        <small>
                          {item.custom
                            ? ar
                              ? "تابة مضافة"
                              : "Added Tab"
                            : ar
                              ? "تابة أساسية"
                              : "Built-in Tab"}
                          {defaultTab === item.id
                            ? ar
                              ? " · افتراضية"
                              : " · Default"
                            : ""}
                        </small>
                      </span>
                    );
                  },
                },
                {
                  key: "order",
                  title: ar ? "الترتيب" : "Order",
                  render: ({ item, index }) => (
                    <div className="admin-record-order">
                      <button
                        type="button"
                        disabled={!canReorder || index === 0}
                        aria-label={
                          (ar ? "لأعلى: " : "Move Up: ") + label(item)
                        }
                        data-tooltip={ar ? "لأعلى" : "Move Up"}
                        onClick={() => move(item.id, -1)}
                      >
                        <ArrowUp size={17} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={!canReorder || index === tabs.length - 1}
                        aria-label={
                          (ar ? "لأسفل: " : "Move Down: ") + label(item)
                        }
                        data-tooltip={ar ? "لأسفل" : "Move Down"}
                        onClick={() => move(item.id, 1)}
                      >
                        <ArrowDown size={17} aria-hidden="true" />
                      </button>
                    </div>
                  ),
                },
                {
                  key: "enabled",
                  title: t("status"),
                  render: ({ enabled }) => (
                    <AdministrationStatus
                      tone={enabled ? "success" : "neutral"}
                    >
                      {enabled ? visibleLabel : hiddenLabel}
                    </AdministrationStatus>
                  ),
                },
              ]}
            />
          }
        >
          {tab ? (
            <Card
              className="examination-field-editor clinical-tab-details"
              title={<span dir="auto">{label(tab)}</span>}
              aside={
                <AdministrationStatus
                  tone={tab.enabled ? "success" : "neutral"}
                >
                  {tab.enabled ? visibleLabel : hiddenLabel}
                </AdministrationStatus>
              }
            >
              <p className="muted clinical-tab-description">
                {builtin
                  ? ar
                    ? builtin.descriptionAr
                    : builtin.descriptionEn
                  : ar
                    ? "تابة مضافة يملأ الطبيب بنودها وتُحفظ مع الزيارة."
                    : "Added tab whose fields the physician completes and saves with the visit."}
              </p>
              <fieldset disabled={disabled} className="examination-definition">
                <div className="examination-definition-grid">
                  {(
                    [
                      [
                        "nameAr",
                        ar ? "اسم التابة بالعربية" : "Arabic Tab Name",
                      ],
                      [
                        "nameEn",
                        ar ? "اسم التابة بالإنجليزية" : "English Tab Name",
                      ],
                    ] as const
                  ).map(([key, text]) => (
                    <label className="field" key={key}>
                      <span>
                        {text}
                        {tab.custom && <RequiredMark />}
                      </span>
                      <input
                        placeholder={
                          builtin
                            ? key === "nameAr"
                              ? builtin.nameAr
                              : builtin.nameEn
                            : fieldPlaceholder(text, "text")
                        }
                        disabled={disabled || !mayEditTab}
                        aria-label={text}
                        maxLength={80}
                        value={tab[key] || ""}
                        required={!!tab.custom}
                        onChange={(e) => update(key, e.target.value)}
                      />
                    </label>
                  ))}
                </div>
                {builtin && (
                  <p className="muted clinical-tab-hint">
                    {ar
                      ? "اترك الاسم فارغًا لاستخدام الاسم الأصلى."
                      : "Leave a name empty to keep the original name."}
                  </p>
                )}
                <div className="examination-definition-flags">
                  <label className="check system-toggle">
                    <input
                      type="checkbox"
                      disabled={disabled || !mayEditTab}
                      checked={!!tab.enabled}
                      onChange={(e) => {
                        update("enabled", e.target.checked);
                        if (!e.target.checked && defaultTab === tab.id)
                          setDefaultTab("");
                      }}
                    />
                    {tab.enabled
                      ? ar
                        ? "ظاهرة فى شاشة الكشف"
                        : "Shown on the Examination Screen"
                      : ar
                        ? "مخفية من شاشة الكشف"
                        : "Hidden from the Examination Screen"}
                  </label>
                  <label className="check system-toggle">
                    <input
                      type="checkbox"
                      disabled={disabled || !mayEditTab || !tab.enabled}
                      checked={defaultTab === tab.id}
                      onChange={(e) =>
                        setDefaultTab(e.target.checked ? tab.id : "")
                      }
                    />
                    <Star size={16} aria-hidden="true" />
                    {ar
                      ? "التابة الافتراضية عند فتح المريض"
                      : "Default tab when a patient opens"}
                  </label>
                </div>
                <div
                  className="clinical-tab-icon-picker"
                  role="radiogroup"
                  aria-label={ar ? "أيقونة التابة" : "Tab Icon"}
                >
                  <h3>{ar ? "أيقونة التابة" : "Tab Icon"}</h3>
                  <div>
                    {Object.entries(clinicalTabIcons).map(([key, Icon]) => {
                      const active = clinicalTabIcon(tab) === Icon;
                      const name = iconNames[key]?.[ar ? 0 : 1] || key;
                      return (
                        <button
                          type="button"
                          key={key}
                          role="radio"
                          aria-checked={active}
                          aria-label={name}
                          data-tooltip={name}
                          className={active ? "active" : ""}
                          disabled={disabled || !mayEditTab}
                          onClick={() => update("icon", key)}
                        >
                          <Icon size={19} aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                </div>
                {tab.custom && (
                  <CustomTabFields
                    ar={ar}
                    fields={tab.fields || []}
                    disabled={disabled}
                    canAdd={canAdd}
                    canEdit={mayEditTab}
                    canDelete={canDelete || isNew(tab.id)}
                    onChange={(fields) => update("fields", fields)}
                  />
                )}
                {tab.custom && (
                  <div className="examination-definition-tools">
                    <button
                      data-action="delete"
                      type="button"
                      className="danger"
                      disabled={disabled || (!canDelete && !isNew(tab.id))}
                      onClick={removeTab}
                    >
                      <Trash2 size={17} aria-hidden="true" />
                      {ar ? "حذف التابة" : "Delete Tab"}
                    </button>
                  </div>
                )}
              </fieldset>
              {tab.custom && (
                <AdministrationSection
                  className="examination-field-preview"
                  title={ar ? "معاينة التابة" : "Tab Preview"}
                >
                  <div className="examination-fields-grid">
                    {activeExaminationFields(tab.fields || []).map((field) => (
                      <div
                        className={
                          "examination-preview-field" +
                          (field.type === "textarea" ? " wide" : "")
                        }
                        key={field.id + field.type}
                      >
                        <ExaminationInput
                          field={field}
                          value={undefined}
                          disabled
                          onChange={() => {}}
                        />
                        {field.showWhen && (
                          <small className="examination-condition-note">
                            {examinationConditionSummary(
                              tab.fields || [],
                              field,
                              ar,
                            )}
                          </small>
                        )}
                      </div>
                    ))}
                  </div>
                </AdministrationSection>
              )}
            </Card>
          ) : (
            <AdministrationRecordPrompt
              heading={ar ? "تفاصيل التابة" : "Tab Details"}
              title={ar ? "اختر تابة من القائمة" : "Select a Tab"}
              icon={LayoutPanelTop}
            >
              {ar
                ? "تظهر تفاصيل التابة هنا."
                : "The tab details will appear here."}
            </AdministrationRecordPrompt>
          )}
        </AdministrationEditorLayout>
        <div className="form-actions admin-form-actions">
          {edit.locked ? (
            <FormEditButton
              lang={lang}
              onClick={edit.begin}
              disabled={busy || !online}
            />
          ) : (
            <>
              <ActionButton
                action="save"
                className="primary"
                type="submit"
                disabled={disabled}
              >
                {ar ? "حفظ" : "Save"}
              </ActionButton>
              {edit.saved && (
                <ActionButton
                  action="cancel"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setTabs(original);
                    setDefaultTab(saved?.defaultTab || "");
                    if (isNew(selected)) setSelected(undefined);
                    setError("");
                    edit.end();
                  }}
                >
                  {ar ? "إلغاء" : "Cancel"}
                </ActionButton>
              )}
            </>
          )}
        </div>
      </form>
    </Card>
  );
}

function CustomTabFields({
  ar,
  fields,
  disabled,
  canAdd,
  canEdit,
  canDelete,
  onChange,
}: {
  ar: boolean;
  fields: Row[];
  disabled: boolean;
  canAdd: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onChange: (fields: Row[]) => void;
}) {
  const set = (id: string, patch: Row) =>
    onChange(
      fields.map((field) => (field.id === id ? { ...field, ...patch } : field)),
    );
  const move = (index: number, offset: number) => {
    const next = [...fields];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    onChange(next);
  };
  return (
    <div className="clinical-tab-fields">
      <h3>{ar ? "بنود التابة" : "Tab Fields"}</h3>
      {fields.map((field, index) => {
        const name =
          examinationLabel(field, ar) ||
          (ar ? `بند ${index + 1}` : `Field ${index + 1}`);
        return (
          <fieldset className="clinical-tab-field" key={field.id}>
            <legend>
              {index + 1}. {name}
              {field.showWhen && (
                <small className="examination-condition-badge">
                  {ar ? "مرتبط" : "Linked"}
                </small>
              )}
            </legend>
            <div className="examination-definition-grid">
              {(
                [
                  ["nameAr", ar ? "اسم البند بالعربية" : "Arabic Field Label"],
                  [
                    "nameEn",
                    ar ? "اسم البند بالإنجليزية" : "English Field Label",
                  ],
                ] as const
              ).map(([key, text]) => (
                <label className="field" key={key}>
                  <span>
                    {text}
                    <RequiredMark />
                  </span>
                  <input
                    placeholder={fieldPlaceholder(text, "text")}
                    aria-label={`${text} ${index + 1}`}
                    disabled={disabled || !canEdit}
                    value={field[key] || ""}
                    required
                    onChange={(e) => set(field.id, { [key]: e.target.value })}
                  />
                </label>
              ))}
              <label className="field">
                <span>{ar ? "نوع الإدخال" : "Input Type"}</span>
                <select
                  aria-label={`${ar ? "نوع الإدخال" : "Input Type"} ${index + 1}`}
                  disabled={disabled || !canEdit}
                  value={field.type}
                  onChange={(e) => set(field.id, { type: e.target.value })}
                >
                  {Object.entries(examinationTypes).map(([key, names]) => (
                    <option key={key} value={key}>
                      {names[ar ? 0 : 1]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{ar ? "الوحدة الاختيارية" : "Optional Unit"}</span>
                <input
                  placeholder={fieldPlaceholder(
                    ar ? "الوحدة الاختيارية" : "Optional unit",
                    "text",
                  )}
                  aria-label={`${ar ? "الوحدة الاختيارية" : "Optional Unit"} ${index + 1}`}
                  disabled={disabled || !canEdit}
                  maxLength={50}
                  value={field.unit || ""}
                  onChange={(e) => set(field.id, { unit: e.target.value })}
                />
              </label>
            </div>
            <div className="examination-definition-flags">
              {(
                [
                  ["required", ar ? "مطلوب" : "Required"],
                  ["enabled", toggleStateText(ar, !!field.enabled)],
                ] as const
              ).map(([key, text]) => (
                <label className="check system-toggle" key={key}>
                  <input
                    type="checkbox"
                    disabled={disabled || !canEdit}
                    checked={!!field[key]}
                    onChange={(e) => set(field.id, { [key]: e.target.checked })}
                  />
                  {text}
                </label>
              ))}
              <span className="clinical-tab-field-tools">
                <button
                  type="button"
                  disabled={disabled || !canEdit || index === 0}
                  aria-label={(ar ? "لأعلى: " : "Move Up: ") + name}
                  data-tooltip={ar ? "لأعلى" : "Move Up"}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={disabled || !canEdit || index === fields.length - 1}
                  aria-label={(ar ? "لأسفل: " : "Move Down: ") + name}
                  data-tooltip={ar ? "لأسفل" : "Move Down"}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-action="delete"
                  disabled={disabled || !canDelete || fields.length === 1}
                  aria-label={(ar ? "حذف البند: " : "Delete Field: ") + name}
                  data-tooltip={ar ? "حذف البند" : "Delete Field"}
                  onClick={() =>
                    onChange(fields.filter((item) => item.id !== field.id))
                  }
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </span>
            </div>
            {hasExaminationOptions(field.type) && (
              <div className="examination-option-editor">
                <h4>{ar ? "الاختيارات" : "Choices"}</h4>
                {(field.options || []).map((option: Row, choice: number) => (
                  <div className="examination-option-row" key={option.id}>
                    {(
                      [
                        ["nameAr", ar ? "الاختيار بالعربية" : "Arabic Choice"],
                        [
                          "nameEn",
                          ar ? "الاختيار بالإنجليزية" : "English Choice",
                        ],
                      ] as const
                    ).map(([key, text]) => (
                      <label className="field" key={key}>
                        <span>
                          {text} {choice + 1}
                          <RequiredMark />
                        </span>
                        <input
                          placeholder={fieldPlaceholder(
                            `${text} ${choice + 1}`,
                            "text",
                          )}
                          aria-label={`${text} ${choice + 1}`}
                          disabled={disabled || !canEdit}
                          value={option[key] || ""}
                          required
                          onChange={(e) =>
                            set(field.id, {
                              options: field.options.map((o: Row) =>
                                o.id === option.id
                                  ? { ...o, [key]: e.target.value }
                                  : o,
                              ),
                            })
                          }
                        />
                      </label>
                    ))}
                    <button
                      data-action="delete"
                      type="button"
                      disabled={disabled || !canEdit}
                      aria-label={
                        (ar ? "حذف الاختيار " : "Remove Choice ") + (choice + 1)
                      }
                      onClick={() =>
                        set(field.id, {
                          options: field.options.filter(
                            (o: Row) => o.id !== option.id,
                          ),
                        })
                      }
                    >
                      <Trash2 size={17} aria-hidden="true" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  disabled={disabled || !canEdit}
                  onClick={() =>
                    set(field.id, {
                      options: [
                        ...(field.options || []),
                        { id: crypto.randomUUID(), nameAr: "", nameEn: "" },
                      ],
                    })
                  }
                >
                  <Plus size={17} aria-hidden="true" />
                  {ar ? "إضافة اختيار" : "Add Choice"}
                </button>
              </div>
            )}
            <ExaminationConditionEditor
              fields={fields}
              field={field}
              ar={ar}
              disabled={disabled || !canEdit}
              onChange={(showWhen) => set(field.id, { showWhen })}
            />
          </fieldset>
        );
      })}
      <button
        type="button"
        disabled={disabled || !(canAdd || canEdit)}
        onClick={() =>
          onChange([
            ...fields,
            {
              id: crypto.randomUUID(),
              nameAr: "",
              nameEn: "",
              type: "text",
              required: false,
              enabled: true,
              options: [],
            },
          ])
        }
      >
        <Plus size={17} aria-hidden="true" />
        {ar ? "إضافة بند" : "Add Field"}
      </button>
    </div>
  );
}
