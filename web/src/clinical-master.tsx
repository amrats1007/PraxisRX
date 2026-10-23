import { useApplicationOperation } from "./application-access";
import { useState } from "react";
import { api, type Row, list } from "./api";
import { Card, CommandForm, useApp, useResource } from "./ui";
export function ClinicalDatalists() {
  const { lang } = useApp();
  const r = useResource<Row>("/staff/clinical-master-data");
  return (
    <>
      {["medications", "diagnoses", "allergens", "investigations"].map(
        (category) => (
          <datalist id={"praxisrx-" + category} key={category}>
            {list(r.data?.value?.[category])
              .filter((item) => item.enabled)
              .map((item) => (
                <option
                  key={item.id}
                  value={lang === "ar" ? item.nameAr : item.nameEn}
                >
                  {item.code || ""} ·{" "}
                  {lang === "ar" ? item.nameEn : item.nameAr}
                </option>
              ))}
          </datalist>
        ),
      )}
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
  const { lang, t, actor } = useApp();
  const canAdd = useApplicationOperation("settings.create"),
    canEdit = useApplicationOperation("settings.manage"),
    canDelete = useApplicationOperation("settings.delete");
  const [catalog, setCatalog] = useState<Row>(values.clinicalMasterData || {});
  const [category, setCategory] = useState(
    ["medications", "diagnoses", "allergens", "investigations"].includes(
      initialCategory || "",
    )
      ? initialCategory!
      : "medications",
  );
  const names: Row = {
    medications: ["الأدوية", "Medications"],
    diagnoses: ["التشخيصات", "Diagnoses"],
    allergens: ["مسببات الحساسية", "Allergens"],
    investigations: ["الفحوص والتحاليل", "Investigations"],
  };
  const activeCategory =
    isolated && names[initialCategory || ""] ? initialCategory! : category;
  const items = list(catalog[activeCategory]);
  const update = (index: number, key: string, value: any) =>
    setCatalog({
      ...catalog,
      [activeCategory]: items.map((item, i) =>
        i === index ? { ...item, [key]: value } : item,
      ),
    });
  return (
    <Card
      title={
        isolated
          ? names[activeCategory][lang === "ar" ? 0 : 1]
          : lang === "ar"
            ? "القوائم السريرية المحلية"
            : "Clinic clinical catalogs"
      }
    >
      <p className="callout">
        {activeCategory === "diagnoses"
          ? lang === "ar"
            ? "التشخيصات التي يختار منها الطبيب في تابة التشخيص. أضف الأسماء أو عدّلها وحدّد التشخيصات المفعّلة."
            : "Diagnoses available in the diagnosis tab. Add or edit names and choose which entries are enabled."
          : lang === "ar"
            ? "اقتراحات أسماء يهيئها الطبيب. تبقى الجرعة والخطة والتشخيص مسؤولية الطبيب وتُدخل يدوياً."
            : "Physician-configured name suggestions. Dose, treatment and diagnosis remain manually entered clinical decisions."}
      </p>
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
      <CommandForm
        editFirst={canEdit}
        editKey={
          activeCategory + ":" + (values._versions?.clinicalMasterData ?? 0)
        }
        reset={false}
        onSubmit={() =>
          api("/staff/settings/clinicalMasterData", "PUT", {
            version: values._versions?.clinicalMasterData ?? 0,
            value: isolated
              ? {
                  ...values.clinicalMasterData,
                  [activeCategory]: list(catalog[activeCategory]),
                }
              : {
                  ...values.clinicalMasterData,
                  ...Object.fromEntries(
                    Object.keys(names).map((key) => [key, list(catalog[key])]),
                  ),
                },
          })
        }
      >
        <div className="wide">
          {items.map((item, index) => (
            <div className="clinical-history-row" key={item.id}>
              {["nameAr", "nameEn", "code", "category"].map((key) => (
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
                  </span>
                  <input
                    disabled={
                      !canEdit &&
                      list(values.clinicalMasterData?.[activeCategory]).some(
                        (v) => v.id === item.id,
                      )
                    }
                    value={item[key] || ""}
                    required={key === "nameAr" || key === "nameEn"}
                    onChange={(event) => update(index, key, event.target.value)}
                  />
                </label>
              ))}
              <label className="check">
                <input
                  type="checkbox"
                  disabled={
                    !canEdit &&
                    list(values.clinicalMasterData?.[activeCategory]).some(
                      (v) => v.id === item.id,
                    )
                  }
                  checked={!!item.enabled}
                  onChange={(event) =>
                    update(index, "enabled", event.target.checked)
                  }
                />
                {lang === "ar" ? "مفعل" : "Enabled"}
              </label>
              <button
                type="button"
                disabled={
                  !canDelete &&
                  list(values.clinicalMasterData?.[activeCategory]).some(
                    (v) => v.id === item.id,
                  )
                }
                onClick={() =>
                  setCatalog({
                    ...catalog,
                    [activeCategory]: items.filter((_, i) => i !== index),
                  })
                }
              >
                {lang === "ar" ? "حذف" : "Remove"}
              </button>
            </div>
          ))}
          <button
            type="button"
            disabled={!canAdd}
            onClick={() =>
              setCatalog({
                ...catalog,
                [activeCategory]: [
                  ...items,
                  {
                    id: crypto.randomUUID(),
                    nameAr: "",
                    nameEn: "",
                    enabled: true,
                  },
                ],
              })
            }
          >
            {t("new")}
          </button>
        </div>
      </CommandForm>
    </Card>
  );
}
