import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { toggleStateText } from "../shared/toggle-state-text";
import { ToggleState } from "../shared/toggle-state";
import { useApplicationOperation } from "../access/application-access";
import { useState, type CSSProperties } from "react";
import { api, type Row, list } from "../shared/api";
import { Card, CommandForm, Field, useApp, useResource } from "../shared/ui";
import Modal from "../shared/modal";
import {
  investigationCategories,
  investigationCategoryLabel,
} from "../investigations/investigation-categories";
import {
  AdministrationSection,
  AdministrationStatus,
  AdministrationSummary,
  AdministrationToolbar,
} from "../administration/administration-design";
import "../administration/administration-catalogs.css";
import {
  diagnosisName,
  diagnosisOptionLabel,
  diagnosisTree,
  type DiagnosisTreeEntry,
} from "../diagnoses/diagnosis-tree";
import {
  diagnosisCatalogSummary,
  diagnosisDuplicates,
  diagnosisMatchesStatus,
  diagnosisNeedsEnglishName,
  disabledDiagnosisParent,
  type DiagnosisStatusFilter,
} from "../diagnoses/diagnosis-catalog-model";
export function ClinicalDatalists() {
  const { lang } = useApp();
  const r = useResource<Row>("/staff/clinical-master-data");
  return (
    <>
      {["medications", "diagnoses", "investigations"].map((category) => (
        <datalist id={"praxisrx-" + category} key={category}>
          {list(r.data?.value?.[category])
            .filter((item) => item.enabled)
            .map((item) => (
              <option
                key={item.id}
                value={lang === "ar" ? item.nameAr : item.nameEn}
              >
                {category !== "investigations" && item.code
                  ? `${item.code} · `
                  : ""}
                {lang === "ar" ? item.nameEn : item.nameAr}
              </option>
            ))}
        </datalist>
      ))}
    </>
  );
}
// The full option list renders only once the control is engaged, so a large
// catalog does not repeat every diagnosis inside every row.
function ParentDiagnosisSelect({
  entries,
  entry,
  ar,
  disabled,
  onFocus,
  onChange,
}: {
  entries: DiagnosisTreeEntry[];
  entry: DiagnosisTreeEntry;
  ar: boolean;
  disabled: boolean;
  onFocus: () => void;
  onChange: (parentId: string) => void;
}) {
  const [engaged, setEngaged] = useState(false);
  const label = ar ? "يندرج تحت التشخيص" : "Parent Diagnosis";
  const id = entry.item.id;
  // An entry cannot move under itself or under one of its own sub-diagnoses.
  const options = entries.filter((other) =>
    engaged
      ? other.item.id !== id && !other.ancestors.includes(id)
      : other.item.id === entry.item.parentId,
  );
  return (
    <label className="field">
      <span>{label}</span>
      <select
        aria-label={label}
        value={entry.item.parentId || ""}
        disabled={disabled}
        onPointerEnter={() => setEngaged(true)}
        onPointerDown={() => setEngaged(true)}
        onFocus={() => {
          setEngaged(true);
          onFocus();
        }}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">
          {ar ? "تشخيص رئيسى (المستوى الأول)" : "Main Diagnosis (Top Level)"}
        </option>
        {options.map((other) => (
          <option key={other.item.id} value={other.item.id}>
            {diagnosisOptionLabel(
              other,
              `${other.number}. ${
                diagnosisName(other.item, ar) || (ar ? "بند جديد" : "New Entry")
              }`,
            )}
          </option>
        ))}
      </select>
    </label>
  );
}
export function MasterDataSettings({
  values,
  initialCategory,
  isolated = false,
}: {
  values: Row;
  initialCategory?: string;
  isolated?: boolean;
}) {
  const { lang, t } = useApp();
  const canAdd = useApplicationOperation("settings.create"),
    canEdit = useApplicationOperation("settings.manage"),
    canDelete = useApplicationOperation("settings.delete");
  const [catalog, setCatalog] = useState<Row>(values.clinicalMasterData || {});
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<DiagnosisStatusFilter>("all");
  const [newCategoryFor, setNewCategoryFor] = useState<string | null>(null);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [otherCategoryNames, setOtherCategoryNames] = useState<
    Record<string, string>
  >({});
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(() => new Set());
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [category, setCategory] = useState(
    ["medications", "diagnoses", "investigations"].includes(
      initialCategory || "",
    )
      ? initialCategory!
      : "medications",
  );
  const names: Row = {
    medications: ["الأدوية", "Medicines"],
    diagnoses: ["التشخيصات", "Diagnoses"],
    investigations: ["الفحوصات", "Investigations"],
  };
  const activeCategory =
    isolated && names[initialCategory || ""] ? initialCategory! : category;
  const items = list(catalog[activeCategory]);
  const categorySettings = Array.isArray(catalog.investigationCategories)
    ? { investigationCategories: catalog.investigationCategories }
    : {};
  // Diagnoses form a tree: each entry may nest under another diagnosis.
  const hierarchical = activeCategory === "diagnoses";
  const ar = lang === "ar";
  const query = search.trim().toLocaleLowerCase();
  const duplicates = hierarchical
    ? diagnosisDuplicates(items)
    : new Map<string, Set<string>>();
  const statusFilter: DiagnosisStatusFilter = hierarchical ? status : "all";
  // Any narrowing shows matches with their parents and ignores collapsed levels.
  const filtering = !!query || statusFilter !== "all";
  // Keep incomplete and edited entries visible so validation and editing stay usable.
  // Filtering affects presentation only; every row remains in this form and payload.
  const visible = (item: Row) =>
    pinnedIds.has(item.id) ||
    !item.nameAr?.trim() ||
    !item.nameEn?.trim() ||
    (diagnosisMatchesStatus(item, statusFilter, duplicates) &&
      [
        item.nameAr,
        item.nameEn,
        ...(activeCategory === "investigations" ? [] : [item.code]),
        item.category,
      ].some((value) =>
        String(value || "")
          .toLocaleLowerCase()
          .includes(query),
      ));
  const pin = (id: string) =>
    setPinnedIds((current) => new Set(current).add(id));
  const summary = hierarchical ? diagnosisCatalogSummary(items) : null;
  const itemName = (item: Row) =>
    diagnosisName(item, ar) || (ar ? "بند جديد" : "New Entry");
  const entries: DiagnosisTreeEntry[] = hierarchical
    ? diagnosisTree(items)
    : items.map((item, index) => ({
        item,
        index,
        depth: 0,
        number: String(index + 1),
        ancestors: [],
        childCount: 0,
      }));
  // A matching sub-diagnosis keeps its parents visible for context.
  const shownIds = new Set(
    entries
      .filter((entry) => visible(entry.item))
      .flatMap((entry) => [entry.item.id, ...entry.ancestors]),
  );
  const entryHidden = (entry: DiagnosisTreeEntry) =>
    !shownIds.has(entry.item.id) ||
    (!filtering && entry.ancestors.some((id) => collapsedIds.has(id)));
  const parentIds = entries
    .filter((entry) => entry.childCount > 0)
    .map((entry) => entry.item.id);
  const toggleCollapsed = (id: string) =>
    setCollapsedIds((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const addEntry = (parentId?: string) => {
    const id = crypto.randomUUID();
    pin(id);
    if (parentId)
      setCollapsedIds((current) => {
        const next = new Set(current);
        next.delete(parentId);
        return next;
      });
    setCatalog({
      ...catalog,
      [activeCategory]: [
        ...items,
        {
          id,
          nameAr: "",
          nameEn: "",
          enabled: true,
          ...(parentId ? { parentId } : {}),
        },
      ],
    });
  };
  const update = (index: number, key: string, value: any) => {
    pin(items[index].id);
    setCatalog({
      ...catalog,
      [activeCategory]: items.map((item, i) =>
        i === index ? { ...item, [key]: value } : item,
      ),
    });
  };
  // A moved diagnosis becomes the last entry under its new parent.
  const reparent = (index: number, parentId: string) => {
    pin(items[index].id);
    const moved = { ...items[index], parentId: parentId || undefined };
    setCatalog({
      ...catalog,
      [activeCategory]: [...items.filter((_, i) => i !== index), moved],
    });
  };
  return (
    <Card
      className="administration-catalog-collection"
      title={
        isolated
          ? names[activeCategory][lang === "ar" ? 0 : 1]
          : lang === "ar"
            ? "القوائم السريرية المحلية"
            : "Clinic Clinical Catalogs"
      }
    >
      {hierarchical && (
        <p className="callout">
          {lang === "ar"
            ? "سجّل التشخيصات على مستويات: تشخيص رئيسى تندرج تحته تشخيصات فرعية، ولكل تشخيص فرعى تشخيصات تحته وهكذا. استخدم «إضافة تشخيص فرعى» أو اختر التشخيص الأعلى لأى بند. عند حذف تشخيص تنتقل تشخيصاته الفرعية إلى المستوى الأعلى."
            : "Record diagnoses in levels: a main diagnosis holds sub-diagnoses, and each sub-diagnosis can hold its own. Use “Add sub-diagnosis” or choose an entry’s parent. Removing a diagnosis moves its sub-diagnoses up one level."}
        </p>
      )}
      {activeCategory === "medications" && (
        <p className="callout">
          {lang === "ar"
            ? "اقتراحات أسماء يهيئها الطبيب. تبقى الجرعة والخطة والتشخيص مسؤولية الطبيب وتُدخل يدوياً."
            : "Physician-configured name suggestions. Dose, treatment and diagnosis remain manually entered clinical decisions."}
        </p>
      )}
      {!isolated && (
        <div className="tabs">
          {Object.keys(names).map((key) => (
            <button
              key={key}
              className={category === key ? "active" : ""}
              onClick={() => setCategory(key)}
            >
              {names[key][lang === "ar" ? 0 : 1]}
            </button>
          ))}
        </div>
      )}
      <AdministrationSummary>
        <span>
          <strong>{items.length}</strong>{" "}
          {lang === "ar" ? "إجمالي البنود" : "total entries"}
        </span>
        <span>
          <strong>{items.filter((item) => item.enabled).length}</strong>{" "}
          {lang === "ar" ? "بنود فعّالة" : "enabled entries"}
        </span>
      </AdministrationSummary>
      {summary && summary.total > 0 && (
        <div
          className="administration-catalog-insights"
          role="group"
          aria-label={ar ? "ملخص دليل التشخيصات" : "Diagnosis Catalog Overview"}
        >
          {(
            [
              ["all", summary.total, ["إجمالى التشخيصات", "All Diagnoses"]],
              ["enabled", summary.enabled, ["فعّالة", "Enabled"]],
              [
                "incomplete",
                summary.incomplete,
                ["تحتاج اسمًا بالإنجليزية", "Need an English name"],
              ],
              ["uncoded", summary.uncoded, ["بدون رمز", "Without a Code"]],
              ["duplicates", summary.duplicates, ["مكررة", "Duplicates"]],
            ] as [DiagnosisStatusFilter, number, [string, string]][]
          ).map(([value, count, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              data-tone={
                count && (value === "incomplete" || value === "duplicates")
                  ? "warning"
                  : undefined
              }
              onClick={() => setStatus(value)}
            >
              <strong>{count}</strong> {label[ar ? 0 : 1]}
            </button>
          ))}
          <span className="muted">
            {ar
              ? `${summary.main} رئيسى · ${summary.total - summary.main} فرعى`
              : `${summary.main} main · ${summary.total - summary.main} sub-diagnoses`}
          </span>
        </div>
      )}
      <AdministrationToolbar>
        {hierarchical && (
          <label className="field administration-catalog-status-filter">
            <span>{ar ? "عرض البنود" : "Show Entries"}</span>
            <select
              aria-label={ar ? "عرض البنود" : "Show Entries"}
              value={status}
              onChange={(event) =>
                setStatus(event.target.value as DiagnosisStatusFilter)
              }
            >
              <option value="all">{ar ? "كل البنود" : "All Entries"}</option>
              <option value="enabled">{ar ? "الفعّالة" : "Enabled"}</option>
              <option value="disabled">
                {ar ? "غير الفعّالة" : "Disabled"}
              </option>
              <option value="incomplete">
                {ar ? "تحتاج اسمًا بالإنجليزية" : "Needs English name"}
              </option>
              <option value="uncoded">
                {ar ? "بدون رمز" : "Without Code"}
              </option>
              <option value="duplicates">
                {ar ? "المكررة" : "Duplicates"}
              </option>
            </select>
          </label>
        )}
        <label className="field administration-catalog-search">
          <span>{lang === "ar" ? "البحث في القائمة" : "Search Catalog"}</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={
              lang === "ar"
                ? activeCategory === "investigations"
                  ? "الاسم أو الفئة"
                  : "الاسم أو الرمز أو التصنيف"
                : activeCategory === "investigations"
                  ? "Name or category"
                  : "Name, code or category"
            }
          />
        </label>
        <span className="muted" role="status">
          {items.filter(visible).length} / {items.length}
        </span>
        {hierarchical && parentIds.length > 0 && (
          <span className="administration-catalog-tree-bulk">
            <button
              type="button"
              disabled={filtering || collapsedIds.size === 0}
              onClick={() => setCollapsedIds(new Set())}
            >
              {ar ? "توسيع الكل" : "Expand All"}
            </button>
            <button
              type="button"
              disabled={
                filtering || parentIds.every((id) => collapsedIds.has(id))
              }
              onClick={() => setCollapsedIds(new Set(parentIds))}
            >
              {ar ? "طى الكل" : "Collapse All"}
            </button>
          </span>
        )}
      </AdministrationToolbar>
      {filtering &&
        items.some(
          (item) =>
            pinnedIds.has(item.id) ||
            !item.nameAr?.trim() ||
            !item.nameEn?.trim(),
        ) && (
          <p className="muted">
            {lang === "ar"
              ? "تظل البنود التي تعدّلها أو ذات الأسماء غير المكتملة ظاهرة حتى الحفظ أو الإلغاء."
              : "Edited entries and entries with incomplete names stay visible until you save or cancel."}
          </p>
        )}
      <CommandForm
        editFirst={canEdit}
        editKey={
          activeCategory + ":" + (values._versions?.clinicalMasterData ?? 0)
        }
        reset={false}
        onCancel={() => {
          setCatalog(values.clinicalMasterData || {});
          setOtherCategoryNames({});
          setPinnedIds(new Set());
        }}
        onSubmit={async () => {
          const savedCatalog = { ...catalog };
          if (Array.isArray(catalog.investigations)) {
            const categories = investigationCategories(catalog);
            savedCatalog.investigations = list(catalog.investigations).map(
              (item) => {
                const name = otherCategoryNames[item.id]?.trim();
                if (item.category !== "other" || !name) return item;
                const existing = categories.find(
                  (value) =>
                    value.toLocaleLowerCase() === name.toLocaleLowerCase(),
                );
                if (!existing) categories.push(name);
                return { ...item, category: existing || name };
              },
            );
          }
          await api("/staff/settings/clinicalMasterData", "PUT", {
            version: values._versions?.clinicalMasterData ?? 0,
            value: isolated
              ? {
                  ...values.clinicalMasterData,
                  ...(activeCategory === "investigations"
                    ? categorySettings
                    : {}),
                  [activeCategory]: list(savedCatalog[activeCategory]),
                }
              : {
                  ...values.clinicalMasterData,
                  ...categorySettings,
                  ...Object.fromEntries(
                    Object.keys(names).map((key) => [
                      key,
                      list(savedCatalog[key]),
                    ]),
                  ),
                },
          });
          setCatalog(savedCatalog);
          setOtherCategoryNames({});
        }}
      >
        <div className="wide administration-catalog-entries">
          {entries.map((entry) => {
            const { item, index } = entry;
            const locked =
              !canEdit &&
              list(values.clinicalMasterData?.[activeCategory]).some(
                (v) => v.id === item.id,
              );
            const expanded = !collapsedIds.has(item.id);
            const duplicateNames = hierarchical
              ? [...(duplicates.get(item.id) || [])]
                  .map((id) => items.find((other) => other.id === id))
                  .filter(Boolean)
                  .map((other) => itemName(other!))
              : [];
            const hiddenBy = hierarchical
              ? disabledDiagnosisParent(item, items)
              : undefined;
            const notes = [
              duplicateNames.length
                ? (ar
                    ? "الاسم أو الرمز مستخدم أيضًا فى: "
                    : "Name or Code Also Used by: ") +
                  duplicateNames.join(ar ? "، " : ", ")
                : "",
              hiddenBy && item.enabled
                ? ar
                  ? `لا يظهر للأطباء تحت «${itemName(hiddenBy)}» لأنه متوقف؛ يظهر كتشخيص رئيسى.`
                  : `“${itemName(hiddenBy)}” is disabled, so clinicians see this entry as a main diagnosis.`
                : "",
            ].filter(Boolean);
            return (
              <div
                key={item.id}
                hidden={entryHidden(entry)}
                className={
                  hierarchical ? "administration-catalog-tree-node" : undefined
                }
                data-depth={hierarchical ? entry.depth : undefined}
                style={
                  hierarchical
                    ? ({
                        "--catalog-depth": Math.min(entry.depth, 8),
                      } as CSSProperties)
                    : undefined
                }
              >
                <AdministrationSection
                  className="administration-catalog-entry"
                  description={
                    notes.length ? (
                      <span className="administration-catalog-entry-notes">
                        {notes.map((note) => (
                          <span key={note} dir="auto">
                            {note}
                          </span>
                        ))}
                      </span>
                    ) : undefined
                  }
                  title={
                    <span dir="auto">
                      {entry.number}.{" "}
                      {item[lang === "ar" ? "nameAr" : "nameEn"] ||
                        item[lang === "ar" ? "nameEn" : "nameAr"] ||
                        (lang === "ar" ? "بند جديد" : "New Entry")}
                    </span>
                  }
                  actions={
                    <>
                      {hierarchical && entry.childCount > 0 && (
                        // Not a native button: browsing levels must keep
                        // working while the catalog form is in view mode.
                        <span
                          role="button"
                          tabIndex={filtering ? -1 : 0}
                          className="administration-catalog-tree-toggle"
                          aria-expanded={filtering || expanded}
                          aria-disabled={filtering || undefined}
                          onClick={() => !filtering && toggleCollapsed(item.id)}
                          onKeyDown={(event) => {
                            if (
                              !filtering &&
                              (event.key === "Enter" || event.key === " ")
                            ) {
                              event.preventDefault();
                              toggleCollapsed(item.id);
                            }
                          }}
                        >
                          {lang === "ar"
                            ? `${!filtering && !expanded ? "عرض" : "إخفاء"} التشخيصات الفرعية (${entry.childCount})`
                            : `${!filtering && !expanded ? "Show" : "Hide"} sub-diagnoses (${entry.childCount})`}
                        </span>
                      )}
                      {hierarchical &&
                        !!item.nameAr?.trim() &&
                        diagnosisNeedsEnglishName(item) && (
                          <AdministrationStatus tone="warning">
                            {ar
                              ? "يحتاج اسمًا بالإنجليزية"
                              : "Needs English name"}
                          </AdministrationStatus>
                        )}
                      {hierarchical && duplicates.has(item.id) && (
                        <AdministrationStatus tone="danger">
                          {ar ? "مكرر" : "Duplicate"}
                        </AdministrationStatus>
                      )}
                      <AdministrationStatus
                        tone={item.enabled ? "success" : "neutral"}
                      >
                        {toggleStateText(lang === "ar", !!item.enabled)}
                      </AdministrationStatus>
                    </>
                  }
                >
                  <div className="administration-catalog-entry-fields">
                    {(activeCategory === "investigations"
                      ? ["nameAr", "nameEn"]
                      : ["nameAr", "nameEn", "code", "category"]
                    ).map((key) => (
                      <label className="field" key={key}>
                        <span>
                          {key === "nameAr"
                            ? lang === "ar"
                              ? "الاسم بالعربية"
                              : "Arabic Name"
                            : key === "nameEn"
                              ? lang === "ar"
                                ? "الاسم بالإنجليزية"
                                : "English Name"
                              : key === "code"
                                ? lang === "ar"
                                  ? "الرمز الاختياري"
                                  : "Optional Code"
                                : lang === "ar"
                                  ? "التصنيف الاختياري"
                                  : "Optional Category"}
                          <RequiredMark
                            required={key === "nameAr" || key === "nameEn"}
                          />
                        </span>
                        <input
                          aria-label={
                            key === "nameAr"
                              ? lang === "ar"
                                ? "الاسم بالعربية"
                                : "Arabic Name"
                              : key === "nameEn"
                                ? lang === "ar"
                                  ? "الاسم بالإنجليزية"
                                  : "English Name"
                                : key === "code"
                                  ? lang === "ar"
                                    ? "الرمز الاختياري"
                                    : "Optional Code"
                                  : lang === "ar"
                                    ? "التصنيف الاختياري"
                                    : "Optional Category"
                          }
                          placeholder={fieldPlaceholder(
                            key === "nameAr"
                              ? lang === "ar"
                                ? "الاسم بالعربية"
                                : "Arabic name"
                              : key === "nameEn"
                                ? lang === "ar"
                                  ? "الاسم بالإنجليزية"
                                  : "English name"
                                : key === "code"
                                  ? lang === "ar"
                                    ? "الرمز الاختياري"
                                    : "Optional code"
                                  : lang === "ar"
                                    ? "التصنيف الاختياري"
                                    : "Optional category",
                            "text",
                          )}
                          dir={
                            key === "nameAr"
                              ? "rtl"
                              : key === "nameEn" || key === "code"
                                ? "ltr"
                                : "auto"
                          }
                          disabled={
                            !canEdit &&
                            list(
                              values.clinicalMasterData?.[activeCategory],
                            ).some((v) => v.id === item.id)
                          }
                          value={item[key] || ""}
                          required={key === "nameAr" || key === "nameEn"}
                          onFocus={() => pin(item.id)}
                          onChange={(event) =>
                            update(index, key, event.target.value)
                          }
                        />
                      </label>
                    ))}
                    {hierarchical && (
                      <ParentDiagnosisSelect
                        entries={entries}
                        entry={entry}
                        ar={lang === "ar"}
                        disabled={locked}
                        onFocus={() => pin(item.id)}
                        onChange={(parentId) => reparent(index, parentId)}
                      />
                    )}
                    {activeCategory === "investigations" && (
                      <div className="field investigation-category-field">
                        <span>{lang === "ar" ? "الفئة" : "Category"}</span>
                        <div className="investigation-category-control">
                          <select
                            aria-label={lang === "ar" ? "الفئة" : "Category"}
                            value={item.category || ""}
                            disabled={
                              !canEdit &&
                              list(
                                values.clinicalMasterData?.investigations,
                              ).some((v) => v.id === item.id)
                            }
                            onFocus={() => pin(item.id)}
                            onChange={(event) =>
                              update(index, "category", event.target.value)
                            }
                          >
                            <option value="" data-field-placeholder="true">
                              {lang === "ar" ? "اختر الفئة" : "Select Category"}
                            </option>
                            {investigationCategories(
                              catalog,
                              item.category,
                            ).map((value) => (
                              <option key={value} value={value}>
                                {investigationCategoryLabel(
                                  value,
                                  lang === "ar",
                                )}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={
                              !canAdd ||
                              (!canEdit &&
                                list(
                                  values.clinicalMasterData?.investigations,
                                ).some((v) => v.id === item.id))
                            }
                            onClick={() => {
                              setNewCategoryName("");
                              setNewCategoryFor(item.id);
                            }}
                          >
                            {lang === "ar" ? "إضافة فئة" : "Add Category"}
                          </button>
                        </div>
                        {item.category === "other" && (
                          <label className="field">
                            <span>
                              {lang === "ar" ? "اسم الفئة" : "Category Name"}
                            </span>
                            <input
                              dir="auto"
                              maxLength={100}
                              placeholder={fieldPlaceholder(
                                lang === "ar" ? "اسم الفئة" : "Category name",
                                "text",
                              )}
                              disabled={
                                !canEdit &&
                                list(
                                  values.clinicalMasterData?.investigations,
                                ).some((v) => v.id === item.id)
                              }
                              value={otherCategoryNames[item.id] || ""}
                              onFocus={() => pin(item.id)}
                              onChange={(event) => {
                                pin(item.id);
                                setOtherCategoryNames((current) => ({
                                  ...current,
                                  [item.id]: event.target.value,
                                }));
                              }}
                            />
                          </label>
                        )}
                      </div>
                    )}
                    <label className="check system-toggle">
                      <input
                        type="checkbox"
                        disabled={
                          !canEdit &&
                          list(
                            values.clinicalMasterData?.[activeCategory],
                          ).some((v) => v.id === item.id)
                        }
                        checked={!!item.enabled}
                        onFocus={() => pin(item.id)}
                        onChange={(event) =>
                          update(index, "enabled", event.target.checked)
                        }
                      />
                      <ToggleState
                        ar={lang === "ar"}
                        enabled={!!item.enabled}
                      />
                    </label>
                    {hierarchical && (
                      <button
                        type="button"
                        data-action="add"
                        disabled={!canAdd}
                        onClick={() => addEntry(item.id)}
                      >
                        {lang === "ar"
                          ? "إضافة تشخيص فرعى"
                          : "Add Sub-Diagnosis"}
                      </button>
                    )}
                    <button
                      data-action="delete"
                      type="button"
                      className="danger"
                      disabled={
                        !canDelete &&
                        list(values.clinicalMasterData?.[activeCategory]).some(
                          (v) => v.id === item.id,
                        )
                      }
                      onClick={() => {
                        setPinnedIds((current) => {
                          const next = new Set(current);
                          next.delete(item.id);
                          return next;
                        });
                        setCatalog({
                          ...catalog,
                          // Sub-diagnoses move up to the removed entry's parent.
                          [activeCategory]: items
                            .filter((_, i) => i !== index)
                            .map((other) =>
                              hierarchical && other.parentId === item.id
                                ? {
                                    ...other,
                                    parentId: item.parentId || undefined,
                                  }
                                : other,
                            ),
                        });
                      }}
                    >
                      {lang === "ar" ? "حذف" : "Remove"}
                    </button>
                  </div>
                </AdministrationSection>
              </div>
            );
          })}
          {!entries.some((entry) => !entryHidden(entry)) && (
            <p className="empty" data-empty-state="true">
              {lang === "ar"
                ? filtering
                  ? "لا توجد بنود مطابقة للبحث."
                  : "أضف بندًا لبدء إعداد القائمة."
                : filtering
                  ? "No entries match your search."
                  : "Add an entry to start this catalog."}
            </p>
          )}
          <button type="button" disabled={!canAdd} onClick={() => addEntry()}>
            {hierarchical
              ? lang === "ar"
                ? "إضافة تشخيص رئيسى"
                : "Add Main Diagnosis"
              : t("new")}
          </button>
        </div>
      </CommandForm>
      {newCategoryFor !== null && (
        <Modal
          title={lang === "ar" ? "إضافة فئة" : "Add Category"}
          subtitle={
            lang === "ar"
              ? "أدخل اسم الفئة الجديدة"
              : "Enter the new category name"
          }
          closeLabel={lang === "ar" ? "إغلاق" : "Close"}
          onClose={() => setNewCategoryFor(null)}
        >
          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              const name = newCategoryName.trim();
              if (!name || !canAdd) return;
              const existing = investigationCategories(catalog).find(
                (value) =>
                  value.toLocaleLowerCase() === name.toLocaleLowerCase(),
              );
              setCatalog((current) => ({
                ...current,
                ...(existing
                  ? {}
                  : {
                      investigationCategories: [
                        ...(current.investigationCategories || []),
                        name,
                      ],
                    }),
                investigations: list(current.investigations).map((item) =>
                  item.id === newCategoryFor
                    ? { ...item, category: existing || name }
                    : item,
                ),
              }));
              pin(newCategoryFor);
              setNewCategoryFor(null);
            }}
          >
            <Field
              name="categoryName"
              label={lang === "ar" ? "اسم الفئة" : "Category Name"}
              required
              maxLength={100}
              onValue={setNewCategoryName}
            />
            <p className="muted wide">
              {lang === "ar"
                ? "تُحفظ الفئة الجديدة عند حفظ القائمة."
                : "The new category is saved with the catalog."}
            </p>
            <div className="form-actions wide">
              <button type="submit" className="primary">
                {lang === "ar" ? "إضافة" : "Add"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </Card>
  );
}
