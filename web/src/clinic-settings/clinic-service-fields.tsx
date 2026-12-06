import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { Plus, Trash2 } from "lucide-react";
import { useApp } from "../shared/ui";

export type ClinicServiceDraft = {
  id: string;
  nameAr: string;
  nameEn: string;
  enabled: boolean;
};

export function ClinicServiceFields({
  services,
  onChange,
}: {
  services: ClinicServiceDraft[];
  onChange: (services: ClinicServiceDraft[]) => void;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const update = (id: string, value: Partial<ClinicServiceDraft>) =>
    onChange(
      services.map((service) =>
        service.id === id ? { ...service, ...value } : service,
      ),
    );
  return (
    <div className="wide clinic-services">
      {services.map((service, index) => (
        <div
          className="clinic-service-row"
          role="group"
          aria-label={ar ? `الخدمة ${index + 1}` : `Service ${index + 1}`}
          key={service.id}
        >
          <label className="field">
            <span>
              {ar ? "اسم الخدمة بالعربية" : "Service Name in Arabic"}
              <RequiredMark />
            </span>
            <input
              aria-label={ar ? "اسم الخدمة بالعربية" : "Service Name in Arabic"}
              placeholder={fieldPlaceholder(
                ar ? "اسم الخدمة بالعربية" : "Service name in Arabic",
                "text",
              )}
              type="text"
              dir="rtl"
              value={service.nameAr}
              required
              onChange={(event) =>
                update(service.id, { nameAr: event.target.value })
              }
            />
          </label>
          <label className="field">
            <span>
              {ar ? "اسم الخدمة بالإنجليزية" : "Service Name in English"}
              <RequiredMark />
            </span>
            <input
              aria-label={
                ar ? "اسم الخدمة بالإنجليزية" : "Service Name in English"
              }
              placeholder={fieldPlaceholder(
                ar ? "اسم الخدمة بالإنجليزية" : "Service name in English",
                "text",
              )}
              type="text"
              dir="ltr"
              value={service.nameEn}
              required
              onChange={(event) =>
                update(service.id, { nameEn: event.target.value })
              }
            />
          </label>
          <div className="wide clinic-service-actions">
            <label className="check system-toggle">
              <input
                type="checkbox"
                checked={service.enabled}
                onChange={(event) =>
                  update(service.id, { enabled: event.target.checked })
                }
              />
              {ar
                ? "إظهار الخدمة في صفحة العيادة"
                : "Show service on the clinic page"}
            </label>
            <button
              data-action="delete"
              type="button"
              aria-label={
                ar ? `حذف الخدمة ${index + 1}` : `Remove Service ${index + 1}`
              }
              onClick={() =>
                onChange(services.filter((item) => item.id !== service.id))
              }
            >
              <Trash2 size={16} aria-hidden="true" />
              {ar ? "حذف" : "Remove"}
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        className="clinic-service-add"
        onClick={() =>
          onChange([
            ...services,
            {
              id: crypto.randomUUID(),
              nameAr: "",
              nameEn: "",
              enabled: true,
            },
          ])
        }
      >
        <Plus size={17} aria-hidden="true" />
        {ar ? "إضافة خدمة" : "Add Service"}
      </button>
    </div>
  );
}
