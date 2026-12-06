import { fieldPlaceholder } from "../shared/field-placeholder";
import { Plus, Trash2 } from "lucide-react";
import type { Lang } from "../shared/i18n";
import { useApp } from "../shared/ui";
import "./setup-visit-types.css";

export type SetupVisitTypeDraft = {
  id: string;
  nameAr: string;
  nameEn: string;
  durationMinutes: string;
  price: string;
  urgentPrice: string;
  enabled: true;
};

export function newSetupVisitType(initial = false): SetupVisitTypeDraft {
  return {
    id: crypto.randomUUID(),
    nameAr: initial ? "كشف" : "",
    nameEn: initial ? "Consultation" : "",
    durationMinutes: "",
    price: "",
    urgentPrice: "",
    enabled: true,
  };
}

export function setupVisitTypeValue(types: SetupVisitTypeDraft[], lang: Lang) {
  return types.map((type) => {
    const nameAr = type.nameAr.trim();
    const nameEn = type.nameEn.trim();
    if (!nameAr || !nameEn)
      throw new Error(
        lang === "ar"
          ? "أدخل اسم نوع الزيارة بالعربية والإنجليزية"
          : "Enter the visit type name in Arabic and English",
      );
    const duration = Number(type.durationMinutes);
    if (!Number.isSafeInteger(duration) || duration < 5 || duration > 240)
      throw new Error(
        lang === "ar"
          ? `أدخل مدة من 5 إلى 240 دقيقة لنوع الزيارة ${nameAr}`
          : `Enter a duration of 5 to 240 minutes for ${nameEn}`,
      );
    const fee = (value: string) => {
      const amount = Number(value);
      const minor = Math.round(amount * 100);
      if (
        !value.trim() ||
        !Number.isFinite(amount) ||
        amount < 0 ||
        !Number.isSafeInteger(minor)
      )
        throw new Error(
          lang === "ar"
            ? `أدخل أجراً صحيحاً غير سالب لنوع الزيارة ${nameAr}`
            : `Enter a valid non-negative fee for ${nameEn}`,
        );
      return minor;
    };
    return {
      id: type.id,
      nameAr,
      nameEn,
      durationMinutes: duration,
      urgentDurationMinutes: duration,
      priceMinor: fee(type.price),
      urgentPriceMinor: fee(type.urgentPrice),
      enabled: true,
    };
  });
}

export function SetupVisitTypeEditor({
  types,
  onChange,
}: {
  types: SetupVisitTypeDraft[];
  onChange: (types: SetupVisitTypeDraft[]) => void;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const update = (id: string, key: keyof SetupVisitTypeDraft, value: string) =>
    onChange(
      types.map((type) => (type.id === id ? { ...type, [key]: value } : type)),
    );
  return (
    <div className="wide setup-visit-types">
      {types.map((type, index) => {
        const title =
          (ar ? type.nameAr : type.nameEn) ||
          (ar ? "نوع زيارة جديد" : "New Visit Type");
        const field = (
          key:
            "nameAr" | "nameEn" | "durationMinutes" | "price" | "urgentPrice",
          label: string,
          options: {
            numeric?: boolean;
            min?: number;
            max?: number;
            step?: string;
            help?: string;
          } = {},
        ) => {
          const name =
            index === 0 &&
            ["durationMinutes", "price", "urgentPrice"].includes(key)
              ? key === "durationMinutes"
                ? "duration"
                : key
              : `visit-${type.id}-${key}`;
          return (
            <label
              className={"field" + (key === "durationMinutes" ? " wide" : "")}
            >
              <span>
                {label}
                <b className="required" aria-hidden="true">
                  {" "}
                  *
                </b>
              </span>
              <input
                placeholder={fieldPlaceholder(
                  label,
                  options.numeric ? "number" : "text",
                )}
                name={name}
                aria-label={label}
                type={options.numeric ? "number" : "text"}
                value={type[key]}
                min={options.min}
                max={options.max}
                step={options.step}
                required
                onChange={(event) => update(type.id, key, event.target.value)}
              />
              {options.help && <small>{options.help}</small>}
            </label>
          );
        };
        return (
          <section
            className="setup-visit-type"
            key={type.id}
            role="group"
            aria-label={title}
          >
            <div className="wide setup-visit-type-heading">
              <h3>{title}</h3>
              {index > 0 && (
                <button
                  data-action="delete"
                  type="button"
                  className="setup-visit-type-remove"
                  aria-label={ar ? "حذف نوع الزيارة" : "Remove Visit Type"}
                  onClick={() =>
                    onChange(types.filter((item) => item.id !== type.id))
                  }
                >
                  <Trash2 size={16} aria-hidden="true" />{" "}
                  {ar ? "حذف" : "Remove"}
                </button>
              )}
            </div>
            {field(
              "nameAr",
              ar ? "اسم نوع الزيارة بالعربية" : "Visit Type Name in Arabic",
            )}
            {field(
              "nameEn",
              ar ? "اسم نوع الزيارة بالإنجليزية" : "Visit Type Name in English",
            )}
            {field(
              "durationMinutes",
              ar ? "مدة الزيارة (بالدقائق)" : "Visit Duration (Minutes)",
              {
                numeric: true,
                min: 5,
                max: 240,
                step: "1",
                help: ar
                  ? "مدة واحدة للزيارة العادية والعاجلة من هذا النوع."
                  : "One duration for normal and urgent visits of this type.",
              },
            )}
            {field(
              "price",
              ar ? "أجر الزيارة العادية (بالجنيه)" : "Normal Visit Fee (EGP)",
              { numeric: true, min: 0, step: "0.01" },
            )}
            {field(
              "urgentPrice",
              ar ? "أجر الزيارة العاجلة (بالجنيه)" : "Urgent Visit Fee (EGP)",
              { numeric: true, min: 0, step: "0.01" },
            )}
          </section>
        );
      })}
      <button
        type="button"
        className="setup-visit-type-add"
        onClick={() => onChange([...types, newSetupVisitType()])}
      >
        <Plus size={18} aria-hidden="true" />{" "}
        {ar ? "إضافة نوع زيارة" : "Add Visit Type"}
      </button>
    </div>
  );
}
