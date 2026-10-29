import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { useApplicationOperation } from "./application-access";
import { useState } from "react";
import { api, type Row, list } from "./api";
import { Card, CommandForm, Field, useApp, useResource } from "./ui";
import Modal from "./modal";
import {
  investigationCategories,
  investigationCategoryLabel,
} from "./investigation-categories";
import {
  AdministrationSection,
  AdministrationStatus,
  AdministrationSummary,
  AdministrationToolbar,
} from "./administration-design";
import "./administration-catalogs.css";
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
  const [newCategoryFor, setNewCategoryFor] = useState<string | null>(null);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [otherCategoryNames, setOtherCategoryNames] = useState<
    Record<string, string>
  >({});
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(() => new Set());
  const [category, setCategory] = useState(
    ["medications", "diagnoses", "investigations"].includes(
      initialCategory || "",
    )
      ? initialCategory!
      : "medications",
  );
  const names: Row = {
    medications: ["الأدوية", "Medications"],
    diagnoses: ["التشخيصات", "Diagnoses"],
    investigations: ["الفحوص والتحاليل", "Investigations"],
  };
  const activeCategory =
    isolated && names[initialCategory || ""] ? initialCategory! : category;
  const items = list(catalog[activeCategory]);
  const categorySettings = Array.isArray(catalog.investigationCategories)
    ? { investigationCategories: catalog.investigationCategories }
    : {};
  const query = search.trim().toLocaleLowerCase();
  // Keep incomplete and edited entries visible so validation and editing stay usable.
  // Filtering affects presentation only; every row remains in this form and payload.
  const visible = (item: Row) =>
    pinnedIds.has(item.id) ||
    !item.nameAr?.trim() ||
    !item.nameEn?.trim() ||
    [
      item.nameAr,
      item.nameEn,
      ...(activeCategory === "investigations" ? [] : [item.code]),
      item.category,
    ].some((value) =>
      String(value || "")
        .toLocaleLowerCase()
        .includes(query),
    );
  const pin = (id: string) =>
    setPinnedIds((current) => new Set(current).add(id));
  const update = (index: number, key: string, value: any) => {
    pin(items[index].id);
    setCatalog({
      ...catalog,
      [activeCategory]: items.map((item, i) =>
        i === index ? { ...item, [key]: value } : item,
      ),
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
            : "Clinic clinical catalogs"
      }
    >
      {activeCategory !== "investigations" && (
        <p className="callout">
          {activeCategory === "diagnoses"
            ? lang === "ar"
              ? "التشخيصات التي يختار منها الطبيب في تابة التشخيص. أضف الأسماء أو عدّلها وحدّد التشخيصات المفعّلة."
              : "Diagnoses available in the diagnosis tab. Add or edit names and choose which entries are enabled."
            : lang === "ar"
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
          {lang === "ar" ? "بنود مفعّلة" : "enabled entries"}
        </span>
      </AdministrationSummary>
      <AdministrationToolbar>
        <label className="field administration-catalog-search">
          <span>{lang === "ar" ? "البحث في القائمة" : "Search catalog"}</span>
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
      </AdministrationToolbar>
      {query &&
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
          {items.map((item, index) => (
            <div key={item.id} hidden={!visible(item)}>
              <AdministrationSection
                className="administration-catalog-entry"
                title={
                  <span dir="auto">
                    {index + 1}.{" "}
                    {item[lang === "ar" ? "nameAr" : "nameEn"] ||
                      item[lang === "ar" ? "nameEn" : "nameAr"] ||
                      (lang === "ar" ? "بند جديد" : "New entry")}
                  </span>
                }
                actions={
                  <AdministrationStatus
                    tone={item.enabled ? "success" : "neutral"}
                  >
                    {item.enabled
                      ? lang === "ar"
                        ? "مفعّل"
                        : "Enabled"
                      : lang === "ar"
                        ? "غير مفعّل"
                        : "Disabled"}
                  </AdministrationStatus>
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
                                : "Optional category"}
                        <RequiredMark
                          required={key === "nameAr" || key === "nameEn"}
                        />
                      </span>
                      <input
                        aria-label={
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
                                  : "Optional category"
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
                            {lang === "ar" ? "اختر الفئة" : "Select category"}
                          </option>
                          {investigationCategories(catalog, item.category).map(
                            (value) => (
                              <option key={value} value={value}>
                                {investigationCategoryLabel(
                                  value,
                                  lang === "ar",
                                )}
                              </option>
                            ),
                          )}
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
                          {lang === "ar" ? "إضافة فئة" : "Add category"}
                        </button>
                      </div>
                      {item.category === "other" && (
                        <label className="field">
                          <span>
                            {lang === "ar" ? "اسم الفئة" : "Category name"}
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
                        list(values.clinicalMasterData?.[activeCategory]).some(
                          (v) => v.id === item.id,
                        )
                      }
                      checked={!!item.enabled}
                      onFocus={() => pin(item.id)}
                      onChange={(event) =>
                        update(index, "enabled", event.target.checked)
                      }
                    />
                    {lang === "ar" ? "مفعل" : "Enabled"}
                  </label>
                  <button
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
                        [activeCategory]: items.filter((_, i) => i !== index),
                      });
                    }}
                  >
                    {lang === "ar" ? "حذف" : "Remove"}
                  </button>
                </div>
              </AdministrationSection>
            </div>
          ))}
          {!items.filter(visible).length && (
            <p className="empty" data-empty-state="true">
              {lang === "ar"
                ? query
                  ? "لا توجد بنود مطابقة للبحث."
                  : "أضف بندًا لبدء إعداد القائمة."
                : query
                  ? "No entries match your search."
                  : "Add an entry to start this catalog."}
            </p>
          )}
          <button
            type="button"
            disabled={!canAdd}
            onClick={() => {
              const id = crypto.randomUUID();
              pin(id);
              setCatalog({
                ...catalog,
                [activeCategory]: [
                  ...items,
                  {
                    id,
                    nameAr: "",
                    nameEn: "",
                    enabled: true,
                  },
                ],
              });
            }}
          >
            {t("new")}
          </button>
        </div>
      </CommandForm>
      {newCategoryFor !== null && (
        <Modal
          title={lang === "ar" ? "إضافة فئة" : "Add category"}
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
              label={lang === "ar" ? "اسم الفئة" : "Category name"}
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
