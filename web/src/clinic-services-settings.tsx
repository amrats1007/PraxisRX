import { fieldPlaceholder } from "./field-placeholder";
import { useEffect, useRef, useState } from "react";
import { Plus, Stethoscope, Trash2 } from "lucide-react";
import type { Row } from "./api";
import { useApplicationOperation } from "./application-access";
import {
  AdministrationSection,
  AdministrationStatus,
  AdministrationSummary,
} from "./administration-design";
import { useApp } from "./ui";
import "./clinic-services-settings.css";

export function ClinicServicesSettings({
  services,
  existingServices,
  onChange,
}: {
  services: Row[];
  existingServices: Row[];
  onChange: (services: Row[]) => void;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const canAdd = useApplicationOperation("settings.create");
  const canEdit = useApplicationOperation("settings.manage");
  const canDelete = useApplicationOperation("settings.delete");
  // UI identities and persisted-row permissions stay attached while names change.
  // These keys never become part of the clinic's service records.
  const [rows, setRows] = useState(() =>
    services.map((service) => ({
      key: crypto.randomUUID(),
      existing: existingServices.some(
        (stored) =>
          stored === service || (!!stored.id && stored.id === service.id),
      ),
    })),
  );
  const nameInputs = useRef(new Map<string, HTMLInputElement>());
  const focusRow = useRef<string | null>(null);
  useEffect(() => {
    if (focusRow.current) {
      nameInputs.current.get(focusRow.current)?.focus();
      focusRow.current = null;
    }
  }, [rows]);
  const visibleCount = services.filter(
    (service) => service.enabled !== false,
  ).length;
  const hiddenCount = services.length - visibleCount;

  function update(index: number, value: Partial<Row>) {
    onChange(
      services.map((service, current) =>
        current === index ? { ...service, ...value } : service,
      ),
    );
  }

  function add() {
    const key = crypto.randomUUID();
    focusRow.current = key;
    setRows([...rows, { key, existing: false }]);
    onChange([...services, { nameAr: "", nameEn: "", enabled: true }]);
  }

  function remove(index: number) {
    setRows(rows.filter((_, current) => current !== index));
    onChange(services.filter((_, current) => current !== index));
  }

  return (
    <AdministrationSection
      className="wide clinic-services-settings"
      title={ar ? "خدمات العيادة" : "Clinic services"}
      description={
        ar
          ? "عرّف خدمات العيادة باللغتين وحدد ما يظهر منها في صفحة العيادة. تُنشر التغييرات بعد الحفظ."
          : "Name your services in both languages and choose which appear on the clinic page. Changes are published after saving."
      }
    >
      {services.length > 0 && (
        <AdministrationSummary className="clinic-services-summary">
          <strong>
            {ar ? "إجمالي الخدمات" : "Total services"}: {services.length}
          </strong>
          <span>
            {ar ? `${visibleCount} ظاهرة` : `${visibleCount} visible`}
          </span>
          <span>{ar ? `${hiddenCount} مخفية` : `${hiddenCount} hidden`}</span>
        </AdministrationSummary>
      )}

      {services.length === 0 ? (
        <div className="clinic-services-empty">
          <Stethoscope size={28} aria-hidden="true" />
          <h4>{ar ? "لم تُضف خدمات بعد" : "No services yet"}</h4>
          <p>
            {ar
              ? "أضف أول خدمة، واكتب اسمها بالعربية والإنجليزية لتظهر لزوار صفحة العيادة."
              : "Add your first service with its Arabic and English names for visitors to the clinic page."}
          </p>
        </div>
      ) : (
        <div className="clinic-services-list">
          {services.map((service, index) => {
            const row = rows[index];
            const editable = canEdit || (!row.existing && canAdd);
            const removable = canDelete || (!row.existing && canAdd);
            const visible = service.enabled !== false;
            return (
              <section
                className="clinic-service-editor"
                role="group"
                aria-label={ar ? `الخدمة ${index + 1}` : `Service ${index + 1}`}
                key={row.key}
              >
                <div className="clinic-service-heading">
                  <strong>
                    {ar ? `الخدمة ${index + 1}` : `Service ${index + 1}`}
                  </strong>
                  <AdministrationStatus tone={visible ? "success" : "neutral"}>
                    {visible
                      ? ar
                        ? "ظاهرة"
                        : "Visible"
                      : ar
                        ? "مخفية"
                        : "Hidden"}
                  </AdministrationStatus>
                  <button
                    data-action="delete"
                    type="button"
                    className="danger clinic-service-remove"
                    disabled={!removable}
                    aria-label={
                      ar
                        ? `حذف الخدمة ${index + 1}`
                        : `Remove service ${index + 1}`
                    }
                    onClick={() => remove(index)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    {ar ? "حذف" : "Remove"}
                  </button>
                </div>
                <div className="clinic-service-names">
                  <label className="field">
                    <span>
                      {ar ? "اسم الخدمة بالعربية" : "Service name in Arabic"}
                      <span className="required" aria-hidden="true">
                        {" "}
                        *
                      </span>
                    </span>
                    <input
                      placeholder={fieldPlaceholder(
                        ar ? "اسم الخدمة بالعربية" : "Service name in Arabic",
                        "text",
                      )}
                      ref={(input) => {
                        if (input) nameInputs.current.set(row.key, input);
                        else nameInputs.current.delete(row.key);
                      }}
                      type="text"
                      dir="rtl"
                      required
                      disabled={!editable}
                      aria-label={
                        ar ? "اسم الخدمة بالعربية" : "Service name in Arabic"
                      }
                      value={service.nameAr ?? ""}
                      onChange={(event) =>
                        update(index, { nameAr: event.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    <span>
                      {ar
                        ? "اسم الخدمة بالإنجليزية"
                        : "Service name in English"}
                      <span className="required" aria-hidden="true">
                        {" "}
                        *
                      </span>
                    </span>
                    <input
                      placeholder={fieldPlaceholder(
                        ar
                          ? "اسم الخدمة بالإنجليزية"
                          : "Service name in English",
                        "text",
                      )}
                      type="text"
                      dir="ltr"
                      required
                      disabled={!editable}
                      aria-label={
                        ar
                          ? "اسم الخدمة بالإنجليزية"
                          : "Service name in English"
                      }
                      value={service.nameEn ?? ""}
                      onChange={(event) =>
                        update(index, { nameEn: event.target.value })
                      }
                    />
                  </label>
                </div>
                <div className="clinic-service-visibility-row">
                  <label className="check system-toggle clinic-service-visibility">
                    <input
                      type="checkbox"
                      checked={visible}
                      disabled={!editable}
                      aria-describedby={`clinic-service-visibility-help-${row.key}`}
                      onChange={(event) =>
                        update(index, { enabled: event.target.checked })
                      }
                    />
                    {ar ? "إظهار في صفحة العيادة" : "Show on the clinic page"}
                  </label>
                  <p
                    className="muted clinic-service-visibility-help"
                    id={`clinic-service-visibility-help-${row.key}`}
                  >
                    {ar
                      ? "يمكنك إخفاء الخدمة مؤقتًا مع الاحتفاظ ببياناتها."
                      : "Hide a service temporarily while keeping its details."}
                  </p>
                </div>
              </section>
            );
          })}
        </div>
      )}

      <div className="clinic-services-footer">
        <button type="button" disabled={!canAdd} onClick={add}>
          <Plus size={17} aria-hidden="true" />
          {ar ? "إضافة خدمة" : "Add service"}
        </button>
      </div>
    </AdministrationSection>
  );
}
