import { useOperationFeedback } from "../shared/operation-feedback";
import { ActionButton } from "../shared/action-button";
import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import {
  AdministrationEditorLayout,
  AdministrationSection,
  AdministrationSummary,
  AdministrationStatus,
} from "../administration/administration-design";
import {
  AdministrationListSearch,
  AdministrationRecordList,
  AdministrationRecordPrompt,
} from "../administration/administration-record-list";
import "../administration/administration-catalogs.css";
import { emptyDataText } from "../shared/i18n";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Calculator,
  ClipboardList,
  DoorOpen,
  HeartPulse,
  Link2,
  Plus,
  Ruler,
  ScanFace,
  SlidersHorizontal,
  Trash2,
  Weight,
} from "lucide-react";
import Modal from "../shared/modal";
import { list, type Row } from "../shared/api";
import { ItemEditActions, useItemEditMode } from "../shared/form-edit-mode";
import { Card, useApp } from "../shared/ui";
import { ToggleState } from "../shared/toggle-state";
import "./vitals-settings.css";
import { fixedMeasurementOrder } from "./measurement-order";
import { MeasurementUnitOptions } from "./measurement-unit-options";
import { measurementUnitOptionLabel } from "./measurement-units";
import {
  useApplicationMutation,
  useApplicationMinimum,
} from "../access/application-access";

const fixedMeasurementIcons: Record<string, typeof Ruler> = {
  height: Ruler,
  weight: Weight,
  bmi: Calculator,
  headCircumference: ScanFace,
};
type Entry = { id: string; field: Row };
const entries = (value: Row): Entry[] =>
  list(value.fields).map((field) => ({
    id: crypto.randomUUID(),
    field: structuredClone(field),
  }));
const numericKeys = new Set([
  "weight",
  "height",
  "temperature",
  "headCircumference",
  "pulse",
  "heartRate",
  "respiratoryRate",
  "oxygenSaturation",
  "systolic",
  "diastolic",
]);
const fieldType = (field: Row) =>
  field.key === "chiefComplaint" ? "textarea" : field.type || "number";

type VitalsSettingsProps = {
  section?: "measurements" | "complaint";
  onSectionChange?: (section: "measurements" | "complaint") => void;
  value: Row;
  version: number;
  onSave: (value: Row) => Promise<unknown>;
  canAdd?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
};

export function VitalsSettings(props: VitalsSettingsProps) {
  const [measurementKey, setMeasurementKey] = useState<string>();
  return (
    <VitalsSettingsEditor
      key={props.version}
      {...props}
      measurementKey={measurementKey}
      onMeasurementSelection={setMeasurementKey}
    />
  );
}

function VitalsSettingsEditor({
  section: routedSection,
  onSectionChange,
  value,
  version,
  onSave,
  canAdd = true,
  canEdit = true,
  canDelete = true,
  measurementKey,
  onMeasurementSelection,
}: VitalsSettingsProps & {
  measurementKey?: string;
  onMeasurementSelection: (key?: string) => void;
}) {
  const { actor, accessRevision, lang, t, online, notify, changed } = useApp();
  const ar = lang === "ar";
  const comparisonLabel = ar
    ? "إظهار في مقارنة القياسات"
    : "Show in Measurement Comparison";
  const [original, setOriginal] = useState(() => entries(value));
  const [rows, setRows] = useState(original);
  const [originalRoomEntryPolicy, setOriginalRoomEntryPolicy] = useState(
    value.allowRoomEntryWithoutMeasurements === true,
  );
  const [
    allowRoomEntryWithoutMeasurements,
    setAllowRoomEntryWithoutMeasurements,
  ] = useState(originalRoomEntryPolicy);
  const [originalComplaintPolicy, setOriginalComplaintPolicy] = useState(
    value.allowRoomEntryWithoutComplaint === true,
  );
  const [allowRoomEntryWithoutComplaint, setAllowRoomEntryWithoutComplaint] =
    useState(originalComplaintPolicy);
  const [localSection, setLocalSection] = useState<
    "measurements" | "complaint"
  >("complaint");
  const section = routedSection || localSection;
  const setSection = (next: "measurements" | "complaint") => {
    if (routedSection) onSectionChange?.(next);
    else setLocalSection(next);
  };
  const [selectedId, setSelected] = useState(() =>
    measurementKey
      ? original.find((entry) => entry.field.key === measurementKey)?.id
      : undefined,
  );
  const [search, setSearch] = useState("");
  const [requirement, setRequirement] = useState("");
  const [fixedDetailKey, setFixedDetailKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError, reportError, inlineError] = useOperationFeedback();
  const submitting = useRef(false);
  // The complaint form is one item; each custom measurement is another.
  const currentItemId =
    section === "complaint"
      ? rows.find((entry) => entry.field.key === "chiefComplaint")?.id
      : selectedId;
  const edit = useItemEditMode(
    version > 0 || original.length > 0,
    JSON.stringify([actor?.id, accessRevision, version]),
    currentItemId,
    "vitals",
  );
  const applicationWritable = useApplicationMutation("vitals");
  const createAllowed = useApplicationMinimum(2, "vitals");
  const editAllowed = useApplicationMinimum(3, "vitals");
  const deleteAllowed = useApplicationMinimum(5, "vitals");
  canAdd = canAdd && createAllowed;
  canEdit = canEdit && editAllowed;
  canDelete = canDelete && deleteAllowed;
  const unavailable = busy || !online || !applicationWritable;
  const measurements = rows.filter(
    (entry) => entry.field.key !== "chiefComplaint" && !entry.field.protected,
  );
  const query = search.trim().toLocaleLowerCase();
  const visibleMeasurements = measurements.filter(
    ({ field }) =>
      (!requirement || String(!!field.required) === requirement) &&
      (!query ||
        [field.nameAr, field.nameEn].some((name) =>
          String(name ?? "")
            .toLocaleLowerCase()
            .includes(query),
        )),
  );
  const fixedMeasurements = rows
    .filter((entry) => entry.field.protected)
    .sort(
      (a, b) =>
        fixedMeasurementOrder.indexOf(a.field.key) -
        fixedMeasurementOrder.indexOf(b.field.key),
    );
  const fixedDetail = fixedMeasurements.find(
    (entry) => entry.field.key === fixedDetailKey,
  );
  const selected =
    section === "complaint"
      ? rows.find((entry) => entry.field.key === "chiefComplaint")
      : measurements.find((entry) => entry.id === selectedId);
  const originalEntry = original.find((entry) => entry.id === selected?.id);
  const isNew = !!selected && !originalEntry;
  const editable = !unavailable && (isNew ? canAdd : canEdit && !edit.locked);
  const dirty =
    !edit.saved ||
    allowRoomEntryWithoutMeasurements !== originalRoomEntryPolicy ||
    allowRoomEntryWithoutComplaint !== originalComplaintPolicy ||
    JSON.stringify(rows.map((entry) => entry.field)) !==
      JSON.stringify(original.map((entry) => entry.field));
  const name = (field: Row) =>
    field[ar ? "nameAr" : "nameEn"] ||
    field[ar ? "nameEn" : "nameAr"] ||
    (ar ? "قياس جديد" : "New Measurement");
  const requirementName = (required: boolean) =>
    required ? (ar ? "مطلوب" : "Required") : ar ? "اختياري" : "Optional";
  const selectMeasurement = (entry?: Entry) => {
    setSelected(entry?.id);
    onMeasurementSelection(entry?.field.key || undefined);
  };
  const clearFilters = () => {
    setSearch("");
    setRequirement("");
  };
  const add = () => {
    if (unavailable || !canAdd || edit.active) return;
    const entry = {
      id: crypto.randomUUID(),
      field: {
        key: "",
        nameAr: "",
        nameEn: "",
        type: "number",
        required: false,
      },
    };
    setRows([...rows, entry]);
    clearFilters();
    selectMeasurement(entry);
    edit.begin(entry.id);
  };
  const updateEntry = (id: string, patch: Row) => {
    setRows((current) =>
      current.map((entry) =>
        entry.id === id
          ? { ...entry, field: { ...entry.field, ...patch } }
          : entry,
      ),
    );
  };
  const update = (patch: Row) => {
    if (selected) updateEntry(selected.id, patch);
  };
  const requirementToggle = (
    entry: Entry,
    disabled: boolean,
    immediate = false,
  ) => {
    const required = entry.field.required === true;
    return (
      <label className="check system-toggle">
        <input
          type="checkbox"
          role="switch"
          aria-label={
            ar
              ? `إلزام قياس ${name(entry.field)}`
              : `Require ${name(entry.field)} Measurement`
          }
          checked={required}
          disabled={disabled}
          onChange={(event) =>
            (immediate ? saveSwitch : updateEntry)(entry.id, {
              required: event.target.checked,
            })
          }
        />
        <span
          className="system-toggle-state"
          data-ghost={requirementName(!required)}
        >
          {requirementName(required)}
        </span>
      </label>
    );
  };
  const comparisonToggle = (
    entry: Entry,
    disabled: boolean,
    showLabel = true,
    immediate = false,
  ) => {
    const checked = entry.field.excludeFromComparison !== true;
    return (
      <label className="check system-toggle">
        <input
          type="checkbox"
          role="switch"
          aria-label={
            ar
              ? `إظهار ${name(entry.field)} في مقارنة القياسات`
              : `Show ${name(entry.field)} in Measurement Comparison`
          }
          checked={checked}
          disabled={disabled}
          onChange={(event) =>
            (immediate ? saveSwitch : updateEntry)(entry.id, {
              excludeFromComparison: event.target.checked ? undefined : true,
            })
          }
        />
        {showLabel ? (
          comparisonLabel
        ) : (
          <ToggleState ar={ar} enabled={checked} />
        )}
      </label>
    );
  };
  const updateLinked = (index: number, patch: Row) => {
    if (!selected) return;
    update({
      linkedFields: list(selected.field.linkedFields).map((field, at) =>
        at === index ? { ...field, ...patch } : field,
      ),
    });
  };
  const remove = (id: string) => {
    const entry = rows.find((row) => row.id === id);
    if (
      unavailable ||
      !entry ||
      entry.field.key === "chiefComplaint" ||
      entry.field.protected ||
      (original.some((row) => row.id === id) ? !canDelete : !canAdd)
    )
      return;
    if (!original.some((row) => row.id === id)) return cancel();
    const remaining = original.filter((row) => row.id !== id);
    void persist(
      remaining,
      originalRoomEntryPolicy,
      originalComplaintPolicy,
      ar ? "تم حذف القياس" : "Measurement deleted",
    );
    if (id === selectedId) {
      const remainingMeasurements = remaining.filter(
        (row) => row.field.key !== "chiefComplaint" && !row.field.protected,
      );
      const index = measurements.findIndex((row) => row.id === id);
      selectMeasurement(
        remainingMeasurements[
          Math.min(index, remainingMeasurements.length - 1)
        ],
      );
    }
  };
  const cancel = () => {
    setRows(original);
    setAllowRoomEntryWithoutMeasurements(originalRoomEntryPolicy);
    setAllowRoomEntryWithoutComplaint(originalComplaintPolicy);
    selectMeasurement(
      original.find(
        (entry) =>
          entry.id === selectedId &&
          entry.field.key !== "chiefComplaint" &&
          !entry.field.protected,
      ),
    );
    setError("");
    edit.end();
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (unavailable || submitting.current || !dirty) return;
    const incompleteField = (field: Row) =>
      ["nameAr", "nameEn"].some((key) => !String(field[key] || "").trim()) ||
      (fieldType(field) === "select" &&
        (!list(field.options).length ||
          list(field.options).some(
            (option) =>
              !String(option.nameAr || "").trim() ||
              !String(option.nameEn || "").trim(),
          )));
    const incomplete = rows.find((entry) =>
      [entry.field, ...list(entry.field.linkedFields)].some(incompleteField),
    );
    if (incomplete) {
      if (incomplete.field.key === "chiefComplaint") {
        setSection("complaint");
      } else {
        clearFilters();
        selectMeasurement(incomplete);
        setSection("measurements");
      }
      setError(
        ar
          ? "أكمل الاسم بالعربية والإنجليزية لكل حقل وخيار."
          : "Complete the Arabic and English names for every field and option.",
      );
      return;
    }
    await persist(
      rows,
      allowRoomEntryWithoutMeasurements,
      allowRoomEntryWithoutComplaint,
      ar ? "تم حفظ القياسات" : "Measurements saved",
    );
  };
  // Saves the whole setting; callers change only one item, or one switch.
  const persist = async (
    nextRows: Entry[],
    measurementsPolicy: boolean,
    complaintPolicy: boolean,
    message: string,
  ) => {
    if (submitting.current) return false;
    const previous = rows;
    submitting.current = true;
    setBusy(true);
    setError("");
    setRows(nextRows);
    try {
      const result = await onSave({
        ...value,
        ...(measurementsPolicy ||
        originalRoomEntryPolicy ||
        value.allowRoomEntryWithoutMeasurements !== undefined
          ? { allowRoomEntryWithoutMeasurements: measurementsPolicy }
          : {}),
        ...(complaintPolicy ||
        originalComplaintPolicy ||
        value.allowRoomEntryWithoutComplaint !== undefined
          ? { allowRoomEntryWithoutComplaint: complaintPolicy }
          : {}),
        fields: nextRows.map((entry) => entry.field),
      });
      const savedValue =
        result && typeof result === "object" && "value" in result
          ? (result as Row).value
          : undefined;
      const savedFields =
        savedValue && Array.isArray(savedValue.fields)
          ? list(savedValue.fields)
          : nextRows.map((entry) => entry.field);
      const saved = savedFields.map((field, index) => ({
        id:
          nextRows.find((entry) => field.key && entry.field.key === field.key)
            ?.id ||
          nextRows[index]?.id ||
          crypto.randomUUID(),
        field: structuredClone(field),
      }));
      setRows(saved);
      setOriginal(saved);
      const savedPolicy = savedValue
        ? savedValue.allowRoomEntryWithoutMeasurements === true
        : measurementsPolicy;
      setOriginalRoomEntryPolicy(savedPolicy);
      setAllowRoomEntryWithoutMeasurements(savedPolicy);
      const savedComplaintPolicy = savedValue
        ? savedValue.allowRoomEntryWithoutComplaint === true
        : complaintPolicy;
      setOriginalComplaintPolicy(savedComplaintPolicy);
      setAllowRoomEntryWithoutComplaint(savedComplaintPolicy);
      edit.end();
      notify(message);
      changed();
      return true;
    } catch (failure) {
      setRows(previous);
      setAllowRoomEntryWithoutMeasurements(originalRoomEntryPolicy);
      setAllowRoomEntryWithoutComplaint(originalComplaintPolicy);
      reportError(failure);
      return false;
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  // A switch outside any item's form (a fixed measurement, a room-entry
  // policy) saves as soon as it is flipped.
  const switchLocked = unavailable || !canEdit || edit.active;
  const saveSwitch = (id: string, patch: Row) =>
    void persist(
      original.map((entry) =>
        entry.id === id
          ? { ...entry, field: { ...entry.field, ...patch } }
          : entry,
      ),
      originalRoomEntryPolicy,
      originalComplaintPolicy,
      ar ? "تم حفظ القياس" : "Measurement saved",
    );
  // Leaving the complaint or measurements view drops an unsaved edit.
  const shownSection = useRef(section);
  useEffect(() => {
    if (shownSection.current === section) return;
    shownSection.current = section;
    if (edit.active) cancel();
  });
  const types = [
    ["number", ar ? "رقم" : "Number"],
    ["text", ar ? "نص قصير" : "Short Text"],
    ["textarea", ar ? "نص طويل" : "Long Text"],
    ["select", ar ? "قائمة خيارات" : "Select List"],
    ["date", ar ? "تاريخ" : "Date"],
    ["boolean", ar ? "نعم / لا" : "Yes / No"],
  ];
  const fixedFieldDetails = (
    field: Row,
    controls?: { requirement: ReactNode; comparison: ReactNode },
  ) => {
    const defaultOption = list(field.options).find(
      (option) => option.value === field.defaultValue,
    );
    const defaultValue =
      typeof field.defaultValue === "boolean"
        ? field.defaultValue
          ? ar
            ? "نعم"
            : "Yes"
          : ar
            ? "لا"
            : "No"
        : defaultOption
          ? name(defaultOption)
          : String(field.defaultValue ?? "—");
    const details = [
      [
        ar ? "الاسم بالعربية" : "Arabic Name",
        field.nameAr || "—",
        "rtl",
        "name",
      ],
      [
        ar ? "الاسم بالإنجليزية" : "English Name",
        field.nameEn || "—",
        "ltr",
        "name",
      ],
      [
        ar ? "نوع الحقل" : "Field Type",
        types.find(([key]) => key === fieldType(field))?.[1] ||
          fieldType(field),
      ],
      [ar ? "رمز القياس" : "Measurement Key", field.key || "—", "ltr", "code"],
      ...(field.unit
        ? [
            [
              ar ? "الوحدة" : "Unit",
              measurementUnitOptionLabel(field.unit, lang),
              ar ? "rtl" : "ltr",
              "unit",
            ],
          ]
        : []),
      [
        ar ? "حالة الإلزام" : "Requirement",
        controls?.requirement ?? requirementName(!!field.required),
        undefined,
        "requirement",
      ],
      ...(controls
        ? [[comparisonLabel, controls.comparison, undefined, "comparison"]]
        : []),
      ...(field.defaultValue !== undefined && field.defaultValue !== null
        ? [[ar ? "القيمة الافتراضية" : "Default Value", defaultValue]]
        : []),
    ];
    return (
      <>
        <dl className="vitals-system-details">
          {details.map(([label, value, direction, detail]) => (
            <div key={label} data-detail={detail}>
              <dt>{label}</dt>
              <dd>
                {controls &&
                (detail === "requirement" || detail === "comparison") ? (
                  value
                ) : (
                  <bdi dir={direction as "rtl" | "ltr" | undefined}>
                    {value}
                  </bdi>
                )}
              </dd>
            </div>
          ))}
        </dl>
        {list(field.options).length > 0 && (
          <div className="vitals-system-options">
            <h4>{ar ? "خيارات الحقل" : "Field Options"}</h4>
            <dl className="vitals-system-details">
              {list(field.options).map((option) => (
                <div key={option.value}>
                  <dt>
                    <bdi dir="rtl">{option.nameAr}</bdi> /{" "}
                    <bdi dir="ltr">{option.nameEn}</bdi>
                  </dt>
                  <dd>
                    <bdi dir="ltr">{option.value}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </>
    );
  };
  const fixedMeasurementDetails = (
    field: Row,
    requirement: ReactNode,
    comparison: ReactNode,
  ) => (
    <>
      <section
        className="vitals-system-overview"
        aria-label={ar ? "بيانات القياس" : "Measurement Details"}
      >
        <header className="vitals-system-section-heading">
          <SlidersHorizontal size={18} aria-hidden="true" />
          <h3>{ar ? "بيانات القياس" : "Measurement Details"}</h3>
        </header>
        {fixedFieldDetails(field, { requirement, comparison })}
      </section>
      <section
        className="vitals-system-linked-fields"
        aria-label={ar ? "الحقول المرتبطة" : "Linked Fields"}
      >
        <header className="vitals-system-section-heading">
          <Link2 size={18} aria-hidden="true" />
          <h3>{ar ? "الحقول المرتبطة" : "Linked Fields"}</h3>
        </header>
        {field.key === "height" && (
          <div className="vitals-system-linked-field">
            <h5>{ar ? "وضع قياس الطول" : "Height Posture"}</h5>
            <dl className="vitals-system-details">
              <div>
                <dt>{ar ? "الخيارات" : "Options"}</dt>
                <dd>{ar ? "واقف / مستلقي" : "Standing / Recumbent"}</dd>
              </div>
              <div>
                <dt>{ar ? "الوضع الافتراضي" : "Default Posture"}</dt>
                <dd>
                  {field.defaultPosture === "recumbent"
                    ? ar
                      ? "مستلقي"
                      : "Recumbent"
                    : ar
                      ? "واقف"
                      : "Standing"}
                </dd>
              </div>
            </dl>
          </div>
        )}
        {list(field.linkedFields).length ? (
          list(field.linkedFields).map((field) => (
            <div className="vitals-system-linked-field" key={field.key}>
              <h5>{name(field)}</h5>
              {fixedFieldDetails(field)}
            </div>
          ))
        ) : field.key !== "height" ? (
          <p data-empty-state="true" className="muted">
            {emptyDataText(ar, "clinicalMeasurementLinkedFields")}
          </p>
        ) : null}
      </section>
    </>
  );
  const typeControl = (
    field: Row,
    change: (patch: Row) => void,
    disabled: boolean,
    prefix: string,
  ) => (
    <label className="field">
      <span>{ar ? "نوع الحقل" : "Field Type"}</span>
      <select
        name={prefix + "type"}
        value={fieldType(field)}
        disabled={
          disabled ||
          numericKeys.has(field.key) ||
          field.key === "chiefComplaint" ||
          (fieldType(field) === "select" &&
            original.some((entry) =>
              [entry.field, ...list(entry.field.linkedFields)].some(
                (old) =>
                  field.key &&
                  old.key === field.key &&
                  list(old.options).length > 0,
              ),
            ) &&
            !canDelete)
        }
        onChange={(event) =>
          change({
            type: event.target.value,
            ...(event.target.value === "select"
              ? { options: field.options || [] }
              : { options: undefined }),
            ...(event.target.value !== "number" ? { unit: undefined } : {}),
          })
        }
      >
        {types.map(([key, label]) => (
          <option
            value={key}
            key={key}
            disabled={
              key === "select" && !canAdd && fieldType(field) !== "select"
            }
          >
            {label}
          </option>
        ))}
      </select>
    </label>
  );
  const optionControls = (
    field: Row,
    change: (patch: Row) => void,
    originalField: Row | undefined,
    prefix: string,
  ) =>
    fieldType(field) === "select" && (
      <div className="vitals-settings-options">
        <h4>{ar ? "خيارات الحقل" : "Field Options"}</h4>
        {list(field.options).map((option, index) => {
          const persisted = list(originalField?.options).some(
            (item) => item.value === option.value,
          );
          const disabled =
            unavailable || (persisted ? !canEdit || edit.locked : !canAdd);
          const removable = persisted ? canDelete : canAdd;
          return (
            <div className="vitals-settings-choice" key={option.value}>
              <label className="field">
                <span>
                  {ar ? "الخيار بالعربية" : "Arabic Option"}
                  <RequiredMark />
                </span>
                <input
                  aria-label={ar ? "الخيار بالعربية" : "Arabic Option"}
                  placeholder={fieldPlaceholder(
                    ar ? "الخيار بالعربية" : "Arabic option",
                    "text",
                  )}
                  name={prefix + "optionAr-" + index}
                  dir="rtl"
                  value={option.nameAr || ""}
                  disabled={disabled}
                  required
                  onChange={(event) =>
                    change({
                      options: list(field.options).map((item, at) =>
                        at === index
                          ? { ...item, nameAr: event.target.value }
                          : item,
                      ),
                    })
                  }
                />
              </label>
              <label className="field">
                <span>
                  {ar ? "الخيار بالإنجليزية" : "English Option"}
                  <RequiredMark />
                </span>
                <input
                  aria-label={ar ? "الخيار بالإنجليزية" : "English Option"}
                  placeholder={fieldPlaceholder(
                    ar ? "الخيار بالإنجليزية" : "English option",
                    "text",
                  )}
                  name={prefix + "optionEn-" + index}
                  dir="ltr"
                  value={option.nameEn || ""}
                  disabled={disabled}
                  required
                  onChange={(event) =>
                    change({
                      options: list(field.options).map((item, at) =>
                        at === index
                          ? { ...item, nameEn: event.target.value }
                          : item,
                      ),
                    })
                  }
                />
              </label>
              {removable && (
                <button
                  data-action="delete"
                  type="button"
                  disabled={unavailable}
                  aria-label={ar ? "حذف الخيار" : "Delete Option"}
                  onClick={() =>
                    change({
                      options: list(field.options).filter(
                        (_, at) => at !== index,
                      ),
                    })
                  }
                >
                  <Trash2 size={17} aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
        {canAdd && (
          <button
            type="button"
            disabled={unavailable}
            onClick={() =>
              change({
                options: [
                  ...list(field.options),
                  {
                    value: "option_" + crypto.randomUUID().replaceAll("-", ""),
                    nameAr: "",
                    nameEn: "",
                  },
                ],
              })
            }
          >
            <Plus size={17} aria-hidden="true" />{" "}
            {ar ? "إضافة خيار" : "Add Option"}
          </button>
        )}
      </div>
    );
  const detailsHeading = ar ? "تفاصيل القياس" : "Measurement Details";
  const renderDetails = (body: ReactNode) => {
    const contents = selected ? (
      <>
        {body}
        <ItemEditActions
          lang={lang}
          edit={edit}
          busy={busy}
          disabled={unavailable || (!edit.locked && !dirty)}
          canEdit={canEdit}
          onBegin={() => setError("")}
          onCancel={cancel}
          applicationId="vitals"
        />
      </>
    ) : (
      body
    );
    if (section === "complaint")
      return (
        <section
          className="vitals-settings-details"
          aria-label={detailsHeading}
        >
          {contents}
        </section>
      );
    if (!selected)
      return (
        <AdministrationRecordPrompt
          heading={detailsHeading}
          title={ar ? "اختر قياسًا من القائمة" : "Select a Measurement"}
          icon={HeartPulse}
        >
          {ar
            ? "تظهر إعدادات القياس والحقول المرتبطة به هنا."
            : "The measurement settings and linked fields appear here."}
        </AdministrationRecordPrompt>
      );
    return (
      <Card
        className="vitals-settings-details"
        title={<span dir="auto">{name(selected.field)}</span>}
        aside={
          (isNew ? canAdd : canDelete) && (
            <button
              data-action="delete"
              type="button"
              className="vitals-settings-delete"
              disabled={unavailable || (!isNew && edit.locked)}
              onClick={() => remove(selected.id)}
            >
              <Trash2 size={18} aria-hidden="true" />
              {ar ? "حذف" : "Delete"}
            </button>
          )
        }
      >
        {contents}
      </Card>
    );
  };
  return (
    <Card className="vitals-settings">
      {!routedSection && (
        <div
          className="vitals-settings-tabs"
          role="tablist"
          aria-label={
            ar
              ? "إعدادات الشكوى والقياسات"
              : "Complaint and Measurement Settings"
          }
        >
          <button
            type="button"
            role="tab"
            id="complaint-tab"
            aria-controls="measurements-panel"
            aria-selected={section === "complaint"}
            onClick={() => setSection("complaint")}
          >
            <ClipboardList size={18} aria-hidden="true" />
            {ar ? "الشكوى" : "Complaint"}
          </button>
          <button
            type="button"
            role="tab"
            id="measurements-tab"
            aria-controls="measurements-panel"
            aria-selected={section === "measurements"}
            onClick={() => setSection("measurements")}
          >
            <HeartPulse size={18} aria-hidden="true" />
            {ar ? "القياسات والعلامات الحيوية" : "Measurements & Vital Signs"}
          </button>
        </div>
      )}
      <form
        className="vitals-settings-form admin-form"
        onSubmit={submit}
        role={routedSection ? undefined : "tabpanel"}
        id="measurements-panel"
        aria-labelledby={
          routedSection
            ? undefined
            : section === "complaint"
              ? "complaint-tab"
              : "measurements-tab"
        }
      >
        <AdministrationSummary>
          <span>
            <strong>
              {section === "measurements"
                ? measurements.length
                : rows.filter((entry) => entry.field.key === "chiefComplaint")
                    .length}
            </strong>{" "}
            {section === "measurements"
              ? ar
                ? "قياسات مخصصة"
                : "custom measurements"
              : ar
                ? "نموذج الشكوى"
                : "complaint form"}
          </span>
          {section === "measurements" && (
            <span>
              <strong>{fixedMeasurements.length}</strong>{" "}
              {ar ? "قياسات ثابتة" : "system measurements"}
            </span>
          )}
          {dirty && (
            <AdministrationStatus tone="warning">
              {ar ? "تغييرات غير محفوظة" : "Unsaved Changes"}
            </AdministrationStatus>
          )}
        </AdministrationSummary>
        {section === "measurements" && fixedMeasurements.length > 0 && (
          <section
            className="vitals-system-catalog"
            aria-label={
              ar ? "القياسات الأساسية الثابتة" : "Fixed System Measurements"
            }
          >
            <h2>
              {ar ? "القياسات الأساسية الثابتة" : "Fixed System Measurements"}
            </h2>
            <p className="muted">
              {ar
                ? "ثابتة في النظام ولا يمكن تعديل تعريفاتها أو حذفها."
                : "Built into the system; their definitions cannot be edited or deleted."}
            </p>
            <ul>
              {fixedMeasurements.map((entry) => {
                const Icon = fixedMeasurementIcons[entry.field.key] || Ruler;
                const otherName = entry.field[ar ? "nameEn" : "nameAr"];
                return (
                  <li key={entry.id} className="vitals-system-card">
                    <header>
                      <span className="vitals-system-card-icon">
                        <Icon size={23} aria-hidden="true" />
                      </span>
                      <div>
                        <h3 id={`fixed-measurement-title-${entry.id}`}>
                          {name(entry.field)}
                        </h3>
                        {otherName && (
                          <p dir={ar ? "ltr" : "rtl"}>{otherName}</p>
                        )}
                      </div>
                    </header>
                    <button
                      type="button"
                      className="vitals-system-card-details"
                      aria-haspopup="dialog"
                      aria-describedby={`fixed-measurement-title-${entry.id}`}
                      onClick={(event) => {
                        event.currentTarget.focus({ preventScroll: true });
                        setFixedDetailKey(entry.field.key);
                      }}
                    >
                      {ar ? "عرض التفاصيل" : "View Details"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <AdministrationSection
          className="vitals-room-entry-policy"
          title={
            <>
              <DoorOpen size={20} aria-hidden="true" />
              {ar ? "دخول غرفة الكشف" : "Consultation Room Entry"}
            </>
          }
        >
          {section === "measurements" && (
            <>
              <label className="check system-toggle">
                <input
                  type="checkbox"
                  name="allowRoomEntryWithoutMeasurements"
                  checked={allowRoomEntryWithoutMeasurements}
                  disabled={switchLocked}
                  aria-describedby="room-entry-measurements-description"
                  onChange={(event) =>
                    void persist(
                      original,
                      event.target.checked,
                      originalComplaintPolicy,
                      ar ? "تم حفظ سياسة الدخول" : "Room entry policy saved",
                    )
                  }
                />
                <span>
                  {ar
                    ? "السماح بدخول غرفة الكشف قبل استكمال القياسات المطلوبة"
                    : "Allow room entry before completing required measurements"}
                </span>
              </label>
              <p id="room-entry-measurements-description">
                {ar
                  ? "عند تفعيل الخيار يمكن إدخال المريض مع بقاء القياسات الناقصة لاستكمالها لاحقًا."
                  : "When enabled, the patient can enter while missing measurements remain available to complete later."}
              </p>
            </>
          )}
          {section === "complaint" && (
            <>
              <label className="check system-toggle">
                <input
                  type="checkbox"
                  name="allowRoomEntryWithoutComplaint"
                  checked={allowRoomEntryWithoutComplaint}
                  disabled={switchLocked}
                  aria-describedby="room-entry-complaint-description"
                  onChange={(event) =>
                    void persist(
                      original,
                      originalRoomEntryPolicy,
                      event.target.checked,
                      ar ? "تم حفظ سياسة الدخول" : "Room entry policy saved",
                    )
                  }
                />
                <span>
                  {ar
                    ? "السماح بدخول غرفة الكشف بدون إدخال الشكوى"
                    : "Allow room entry without entering a complaint"}
                </span>
              </label>
              <p id="room-entry-complaint-description">
                {ar
                  ? "عند تفعيل الخيار يمكن إدخال المريض دون كتابة الشكوى، مع إمكانية إضافتها لاحقًا."
                  : "When enabled, the patient can enter without a complaint, which can be added later."}
              </p>
            </>
          )}
        </AdministrationSection>
        <AdministrationEditorLayout
          compact={section === "measurements"}
          className={`vitals-settings-layout administration-vitals-${section}`}
          navigation={
            section === "measurements" && (
              <AdministrationRecordList
                scrollLabel={
                  ar ? "القياسات الإضافية" : "Additional Measurements"
                }
                rows={visibleMeasurements}
                listKey={JSON.stringify([query, requirement])}
                selectedId={selectedId}
                selectionDisabled={busy || edit.active}
                onSelect={({ id, field }) => selectMeasurement({ id, field })}
                rowLabel={(entry) => name(entry.field)}
                rowSelectClassName="vitals-settings-option"
                emptyContext={
                  query || requirement
                    ? "administrationRecordSearch"
                    : "clinicalMeasurementSettings"
                }
                filters={
                  <>
                    <AdministrationListSearch
                      label={ar ? "بحث القياسات" : "Search Measurements"}
                      value={search}
                      onChange={setSearch}
                    />
                    <label className="field">
                      <span>{ar ? "الإلزام" : "Requirement"}</span>
                      <select
                        value={requirement}
                        onChange={(event) => setRequirement(event.target.value)}
                      >
                        <option value="">{ar ? "الكل" : "All"}</option>
                        <option value="true">{requirementName(true)}</option>
                        <option value="false">{requirementName(false)}</option>
                      </select>
                    </label>
                  </>
                }
                actions={
                  canAdd && (
                    <button
                      type="button"
                      className="primary admin-record-add"
                      disabled={unavailable || edit.active}
                      onClick={add}
                    >
                      <Plus size={18} aria-hidden="true" />
                      {ar ? "إضافة قياس" : "Add Measurement"}
                    </button>
                  )
                }
                columns={[
                  {
                    key: "name",
                    title: t("name"),
                    render: ({ field }) => (
                      <span className="admin-record-name">
                        <strong dir="auto">{name(field)}</strong>
                        {field[ar ? "nameEn" : "nameAr"] && (
                          <small dir={ar ? "ltr" : "rtl"}>
                            {field[ar ? "nameEn" : "nameAr"]}
                          </small>
                        )}
                      </span>
                    ),
                  },
                  {
                    key: "required",
                    title: ar ? "الإلزام" : "Requirement",
                    render: ({ field }) => (
                      <AdministrationStatus
                        tone={field.required ? "success" : "neutral"}
                      >
                        {requirementName(!!field.required)}
                      </AdministrationStatus>
                    ),
                  },
                ]}
              />
            )
          }
        >
          {renderDetails(
            selected ? (
              <>
                <fieldset disabled={!editable}>
                  {[
                    ["nameAr", ar ? "الاسم بالعربية" : "Arabic Name", "rtl"],
                    [
                      "nameEn",
                      ar ? "الاسم بالإنجليزية" : "English Name",
                      "ltr",
                    ],
                  ].map(([key, label, direction]) => (
                    <label className="field" key={key}>
                      <span>
                        {label}
                        <RequiredMark />
                      </span>
                      <input
                        aria-label={label}
                        placeholder={fieldPlaceholder(label, "text")}
                        name={key}
                        dir={direction}
                        value={selected.field[key] ?? ""}
                        required
                        onChange={(event) =>
                          update({ [key]: event.target.value })
                        }
                      />
                    </label>
                  ))}
                  {typeControl(selected.field, update, !editable, "")}
                  {section !== "complaint" &&
                    fieldType(selected.field) === "number" && (
                      <label className="field">
                        <span>{ar ? "الوحدة" : "Unit"}</span>
                        <select
                          name="unit"
                          aria-label={ar ? "الوحدة" : "Unit"}
                          value={selected.field.unit || ""}
                          disabled={
                            !editable || numericKeys.has(selected.field.key)
                          }
                          onChange={(event) =>
                            update({ unit: event.target.value })
                          }
                        >
                          <MeasurementUnitOptions
                            current={selected.field.unit || ""}
                            lang={lang}
                          />
                        </select>
                      </label>
                    )}
                  {section !== "complaint" && (
                    <label className="field">
                      <span>{ar ? "رمز القياس" : "Measurement Key"}</span>
                      <input
                        name="key"
                        aria-label={ar ? "رمز القياس" : "Measurement Key"}
                        aria-describedby="vitals-measurement-key-hint"
                        dir="ltr"
                        value={selected.field.key || ""}
                        readOnly
                        placeholder={
                          ar
                            ? "ينشأ تلقائيًا عند الحفظ"
                            : "Generated automatically when saved"
                        }
                      />
                      <small
                        className="vitals-settings-hint"
                        id="vitals-measurement-key-hint"
                      >
                        {ar
                          ? "ينشئ النظام الرمز ويحافظ عليه تلقائيًا."
                          : "The system creates and preserves this key automatically."}
                      </small>
                    </label>
                  )}
                  <div className="vitals-settings-required">
                    <label className="check system-toggle">
                      <input
                        type="checkbox"
                        name="required"
                        checked={!!selected.field.required}
                        disabled={section === "complaint"}
                        onChange={(event) =>
                          update({ required: event.target.checked })
                        }
                      />
                      {ar ? "مطلوب" : "Required"}
                    </label>
                    <p>
                      {section === "complaint"
                        ? ar
                          ? "تُسجل الشكوى الرئيسية بصورة مستقلة مع الزيارة."
                          : "The chief complaint is recorded separately with the visit."
                        : ar
                          ? "يجب إدخال هذا القياس عند تسجيل دخول المريض لغرفة الكشف"
                          : "This measurement must be entered when the patient enters the examination room"}
                    </p>
                  </div>
                  {section === "measurements" && (
                    <div className="wide">
                      {comparisonToggle(selected, !editable)}
                    </div>
                  )}
                </fieldset>
                {optionControls(
                  selected.field,
                  update,
                  originalEntry?.field,
                  "",
                )}
                {section !== "complaint" && (
                  <section
                    className="vitals-settings-linked"
                    aria-label={ar ? "الحقول المرتبطة" : "Linked Fields"}
                  >
                    <header>
                      <div>
                        <h3>{ar ? "الحقول المرتبطة" : "Linked Fields"}</h3>
                        <p>
                          {ar
                            ? "أضف تفاصيل تُسجل مع هذا القياس في الزيارة."
                            : "Add details recorded alongside this measurement during a visit."}
                        </p>
                      </div>
                    </header>
                    {selected.field.key === "height" && (
                      <div className="vitals-settings-height-posture">
                        <h4>{ar ? "وضع قياس الطول" : "Height Posture"}</h4>
                        <label className="field">
                          <span>
                            {ar
                              ? "وضع قياس الطول الافتراضي"
                              : "Default Height Posture"}
                          </span>
                          <select
                            name="defaultPosture"
                            aria-label={
                              ar
                                ? "وضع قياس الطول الافتراضي"
                                : "Default Height Posture"
                            }
                            disabled={!editable}
                            value={selected.field.defaultPosture || "standing"}
                            onChange={(event) =>
                              update({ defaultPosture: event.target.value })
                            }
                          >
                            <option value="standing">
                              {ar ? "واقف" : "Standing"}
                            </option>
                            <option value="recumbent">
                              {ar ? "مستلقي" : "Recumbent"}
                            </option>
                          </select>
                        </label>
                        <p>
                          {ar
                            ? "حقل قائمة خيارات أساسي يُحفظ مع الطول."
                            : "A built-in select field saved with height."}
                        </p>
                      </div>
                    )}
                    {list(selected.field.linkedFields).map((field, index) => {
                      const oldField = list(
                        originalEntry?.field.linkedFields,
                      ).find((old) => field.key && old.key === field.key);
                      const linkEditable =
                        !unavailable &&
                        (!oldField ? canAdd : canEdit && !edit.locked);
                      const linkRemovable =
                        !unavailable && (!oldField ? canAdd : canDelete);
                      return (
                        <div
                          className="vitals-settings-linked-card"
                          key={field.key || "new-" + index}
                        >
                          <header>
                            <h4>
                              {name(field) ===
                              (ar ? "قياس جديد" : "New Measurement")
                                ? ar
                                  ? "حقل مرتبط جديد"
                                  : "New Linked Field"
                                : name(field)}
                            </h4>
                            {(!oldField ? canAdd : canDelete) && (
                              <button
                                data-action="delete"
                                type="button"
                                className="vitals-settings-delete"
                                disabled={!linkRemovable}
                                aria-label={
                                  (ar
                                    ? "حذف الحقل المرتبط: "
                                    : "Delete Linked Field: ") + name(field)
                                }
                                onClick={() =>
                                  update({
                                    linkedFields: list(
                                      selected.field.linkedFields,
                                    ).filter((_, at) => at !== index),
                                  })
                                }
                              >
                                <Trash2 size={17} aria-hidden="true" />{" "}
                                {ar ? "حذف" : "Delete"}
                              </button>
                            )}
                          </header>
                          <fieldset disabled={!linkEditable}>
                            {[
                              [
                                "nameAr",
                                ar ? "الاسم بالعربية" : "Arabic Name",
                                "rtl",
                              ],
                              [
                                "nameEn",
                                ar ? "الاسم بالإنجليزية" : "English Name",
                                "ltr",
                              ],
                            ].map(([key, label, direction]) => (
                              <label className="field" key={key}>
                                <span>
                                  {label}
                                  <RequiredMark />
                                </span>
                                <input
                                  aria-label={label}
                                  placeholder={fieldPlaceholder(label, "text")}
                                  name={"linked-" + index + "-" + key}
                                  dir={direction}
                                  required
                                  value={field[key] || ""}
                                  onChange={(event) =>
                                    updateLinked(index, {
                                      [key]: event.target.value,
                                    })
                                  }
                                />
                              </label>
                            ))}
                            {typeControl(
                              field,
                              (patch) => updateLinked(index, patch),
                              !linkEditable,
                              "linked-" + index + "-",
                            )}
                            <label className="field">
                              <span>{ar ? "رمز الحقل" : "Field Key"}</span>
                              <input
                                name={"linked-" + index + "-key"}
                                dir="ltr"
                                value={field.key || ""}
                                readOnly
                                placeholder={
                                  ar
                                    ? "ينشأ تلقائيًا عند الحفظ"
                                    : "Generated automatically when saved"
                                }
                              />
                            </label>
                            {fieldType(field) === "number" && (
                              <label className="field">
                                <span>{ar ? "الوحدة" : "Unit"}</span>
                                <select
                                  name={"linked-" + index + "-unit"}
                                  aria-label={ar ? "الوحدة" : "Unit"}
                                  value={field.unit || ""}
                                  onChange={(event) =>
                                    updateLinked(index, {
                                      unit: event.target.value,
                                    })
                                  }
                                >
                                  <MeasurementUnitOptions
                                    current={field.unit || ""}
                                    lang={lang}
                                  />
                                </select>
                              </label>
                            )}
                            <label className="check system-toggle">
                              <input
                                type="checkbox"
                                name={"linked-" + index + "-required"}
                                checked={!!field.required}
                                onChange={(event) =>
                                  updateLinked(index, {
                                    required: event.target.checked,
                                  })
                                }
                              />
                              {ar ? "مطلوب" : "Required"}
                            </label>
                          </fieldset>
                          {optionControls(
                            field,
                            (patch) => updateLinked(index, patch),
                            oldField,
                            "linked-" + index + "-",
                          )}
                        </div>
                      );
                    })}
                    {canAdd && (
                      <button
                        type="button"
                        className="vitals-settings-add-link"
                        disabled={unavailable}
                        onClick={() =>
                          update({
                            linkedFields: [
                              ...list(selected.field.linkedFields),
                              {
                                key: "",
                                nameAr: "",
                                nameEn: "",
                                type: "text",
                                required: false,
                              },
                            ],
                          })
                        }
                      >
                        <Plus size={18} aria-hidden="true" />{" "}
                        {ar ? "إضافة حقل مرتبط" : "Add Linked Field"}
                      </button>
                    )}
                  </section>
                )}
              </>
            ) : section === "complaint" ? (
              <p data-empty-state="true" className="vitals-settings-empty">
                {emptyDataText(ar, "clinicalComplaintSettings")}
              </p>
            ) : null,
          )}
        </AdministrationEditorLayout>
        {inlineError && (
          <p className="vitals-settings-error" role="alert">
            {inlineError}
          </p>
        )}
      </form>
      {section === "measurements" && fixedDetail && (
        <Modal
          className="vitals-system-dialog"
          title={name(fixedDetail.field)}
          subtitle={
            ar
              ? "تفاصيل القياس الثابت في النظام"
              : "Details of this built-in measurement"
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setFixedDetailKey("")}
          footer={
            <footer className="vitals-system-dialog-footer">
              <ActionButton
                action="confirm"
                type="button"
                primary
                onClick={() => setFixedDetailKey("")}
              >
                {ar ? "تم" : "Done"}
              </ActionButton>
            </footer>
          }
        >
          {fixedMeasurementDetails(
            fixedDetail.field,
            requirementToggle(fixedDetail, switchLocked, true),
            comparisonToggle(fixedDetail, switchLocked, false, true),
          )}
        </Modal>
      )}
    </Card>
  );
}
