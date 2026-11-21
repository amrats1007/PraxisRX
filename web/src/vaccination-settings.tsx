import { ActionButton } from "./action-button";
import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { ToggleState } from "./toggle-state";
import {
  AdministrationEditorLayout,
  AdministrationSummary,
} from "./administration-design";
import "./administration-catalogs.css";
import {
  AdministrationEnabledFilter,
  AdministrationEnabledStatus,
  AdministrationListSearch,
  AdministrationRecordList,
  AdministrationRecordPrompt,
  useAdministrationCatalogSearch,
} from "./administration-record-list";
import { FormActionControls } from "./form-action-controls";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plus, Syringe, Trash2 } from "lucide-react";
import { api, ApiError, type Row } from "./api";
import { Card, useApp } from "./ui";
import { useApplicationOperation } from "./application-access";
import { useApplicationMutation } from "./application-access";
import { FormEditButton, useFormEditMode } from "./form-edit-mode";
import {
  vaccinationAge,
  vaccinationAgeLabel,
  vaccinationDoseUnits,
  vaccinationDoseUnitLabel,
  sortVaccinationDoses,
} from "./vaccination-model";
import {
  FormRecordStateProvider,
  useFormRecordState,
} from "./form-record-state";
import "./vaccination.css";

function editableSchedule(schedule: Row): Row {
  return {
    ...schedule,
    rows: (schedule.rows || []).map((row: Row) => ({
      ...row,
      targetAge: { ...vaccinationAge(row) },
    })),
  };
}

function storedDose(row: Row): Row {
  const {
    age: _age,
    ageUnit: _unit,
    targetAge: _target,
    doseAmount,
    doseUnit,
    site,
    ...rest
  } = row;
  const age = vaccinationAge(row);
  return {
    ...rest,
    targetAge: {
      years: Number(age.years),
      months: Number(age.months),
      days: Number(age.days),
    },
    doseAmount:
      doseAmount === "" || doseAmount == null ? undefined : Number(doseAmount),
    doseUnit: doseUnit?.trim() || undefined,
    site: site?.trim() || undefined,
  };
}

function orderedDraftRows(
  saved: Row[],
  drafts: Row[],
  committedId?: string,
): Row[] {
  const draftById = new Map(drafts.map((row) => [row.id, row]));
  const savedIds = new Set(saved.map((row) => row.id));
  return [
    ...editableSchedule({ rows: saved }).rows.map((row: Row) =>
      row.id === committedId ? row : draftById.get(row.id) || row,
    ),
    ...drafts.filter((row) => !savedIds.has(row.id)),
  ];
}

export function VaccinationSettings({
  values,
}: {
  values: Row;
  section?: string;
}) {
  const version = values._versions?.clinicalMasterData || 0;
  const { actor } = useApp();
  const parentRecord = useFormRecordState();
  const saved =
    version > 0 && values.clinicalMasterData?.vaccinationSchedule !== undefined;
  return (
    <div className="vaccination-settings">
      <FormRecordStateProvider
        value={{
          saved,
          closed: parentRecord?.closed || false,
          cancel: parentRecord?.cancel || (() => {}),
        }}
      >
        <VaccinationScheduleSettings key={actor?.id} values={values} />
      </FormRecordStateProvider>
    </div>
  );
}

function VaccinationScheduleSettings({ values }: { values: Row }) {
  const { lang, t, actor, accessRevision, online, notify, changed } = useApp(),
    ar = lang === "ar";
  const writable = useApplicationMutation();
  const canAdd = useApplicationOperation("settings.create"),
    canEdit = useApplicationOperation("settings.manage"),
    canDelete = useApplicationOperation("settings.delete");
  const [stored, setStored] = useState(() => ({
    value: values.clinicalMasterData || {},
    version: values._versions?.clinicalMasterData || 0,
  }));
  const original = stored.value.vaccinationSchedule
    ? {
        ...stored.value.vaccinationSchedule,
        rows: stored.value.vaccinationSchedule.rows || [],
      }
    : { nameAr: "", nameEn: "", notes: "", rows: [] };
  const scheduleSaved =
    stored.version > 0 && stored.value.vaccinationSchedule !== undefined;
  const [schedule, setSchedule] = useState<Row>(() =>
      editableSchedule(original),
    ),
    [selected, setSelected] = useState<string>(),
    [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const rows: Row[] = schedule.rows || [],
    row = rows.find((r) => r.id === selected);
  const list = useAdministrationCatalogSearch(sortVaccinationDoses(rows), [
    "nameAr",
    "nameEn",
    "doseAr",
    "doseEn",
  ]);
  const doseName = (item: Row) =>
    (ar ? item.nameAr || item.nameEn : item.nameEn || item.nameAr) ||
    (ar ? "تطعيم جديد" : "New Vaccine");
  const doseFacts = (item: Row) => {
    const stage =
      (ar ? item.doseAr || item.doseEn : item.doseEn || item.doseAr) || "—";
    const age = vaccinationAgeLabel(item, ar, true);
    const amount =
      item.doseAmount !== "" && item.doseAmount != null && item.doseUnit?.trim()
        ? `${item.doseAmount} ${vaccinationDoseUnitLabel(item.doseUnit, ar)}`
        : "";
    return [stage, age, amount].filter(Boolean).join(" · ");
  };
  const existing = !!original.rows?.some((r: Row) => r.id === selected);
  const doseEdit = useFormEditMode(
    existing,
    JSON.stringify([actor?.id, accessRevision, selected]),
    undefined,
    false,
  );
  const disabled = !writable || !online || busy;
  const doseDisabled =
    disabled || doseEdit.locked || (existing ? !canEdit : !canAdd);
  const deleteDisabled =
    disabled || doseEdit.closed || (existing ? !canDelete : !canAdd);
  const dirty =
    JSON.stringify(rows) !== JSON.stringify(editableSchedule(original).rows);
  const incomingVersion = values._versions?.clinicalMasterData || 0;
  useEffect(() => {
    // Keep pending drafts on refresh. Their original version must still detect
    // concurrent writes instead of silently overwriting another editor's work.
    if (incomingVersion <= stored.version || busy || dirty) return;
    const next = values.clinicalMasterData || {};
    setStored({ value: next, version: incomingVersion });
    setSchedule(editableSchedule(next.vaccinationSchedule || { rows: [] }));
    setSelected((id) =>
      next.vaccinationSchedule?.rows?.some((r: Row) => r.id === id)
        ? id
        : undefined,
    );
  }, [incomingVersion, values.clinicalMasterData, stored.version, busy, dirty]);
  const update = (key: string, value: any) =>
    setSchedule((s) => ({
      ...s,
      rows: s.rows.map((r: Row) =>
        r.id === selected ? { ...r, [key]: value } : r,
      ),
    }));
  const add = () => {
    if (!canAdd || busy || !online) return;
    const next = {
      id: crypto.randomUUID(),
      nameAr: "",
      nameEn: "",
      doseAr: "",
      doseEn: "",
      targetAge: { years: 0, months: 0, days: 0 },
      doseAmount: "",
      doseUnit: "",
      notes: "",
      enabled: true,
    };
    setSchedule((s) => ({ ...s, rows: [...s.rows, next] }));
    list.reset();
    setSelected(next.id);
  };
  const validDose = (r: Row) =>
    !(
      !r.nameAr?.trim() ||
      !r.nameEn?.trim() ||
      !r.doseAr?.trim() ||
      !r.doseEn?.trim() ||
      !["years", "months", "days"].every(
        (part) =>
          Number.isInteger(Number(r.targetAge[part])) &&
          Number(r.targetAge[part]) >= 0,
      ) ||
      Number(r.targetAge.years) > 50000 ||
      Number(r.targetAge.months) > 11 ||
      Number(r.targetAge.days) > 350000 ||
      (r.doseAmount !== "" &&
        r.doseAmount != null &&
        (!(Number(r.doseAmount) > 0) || !r.doseUnit?.trim())) ||
      ((r.doseAmount === "" || r.doseAmount == null) && r.doseUnit?.trim())
    );
  const persist = async (
    next: Row,
    message: string,
  ): Promise<Row | undefined> => {
    if (disabled || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const result = await api<Row>(
        "/staff/settings/clinicalMasterData",
        "PUT",
        {
          version: stored.version,
          value: { ...stored.value, vaccinationSchedule: next },
        },
      );
      setStored({ value: result.value, version: result.version });
      notify(message);
      changed();
      return result.value.vaccinationSchedule;
    } catch (e) {
      const invalidData =
        e instanceof ApiError &&
        [
          "invalid_configuration",
          "invalid_settings",
          "settings_invalid",
        ].includes(e.code);
      notify(
        invalidData
          ? ar
            ? "تعذّر حفظ جدول التطعيمات. راجع بيانات الجرعات والأعمار المستهدفة، وتأكد من صحة مقدار الجرعة ووحدتها، ثم أعد الحفظ."
            : "Could not save the vaccination schedule. Review the dose details and target ages, and check dose amounts and units, then try saving again."
          : (e as Error).message,
        true,
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const saveDose = async (event: FormEvent) => {
    event.preventDefault();
    if (doseDisabled || !row) return;
    if (!validDose(row)) {
      notify(
        ar
          ? "لم يُحفظ التطعيم. أكمل أسماء التطعيم والجرعة بالعربية والإنجليزية، وأدخل عمرًا صحيحًا. عند إدخال مقدار الجرعة، يجب أن يكون موجبًا مع تحديد وحدتها."
          : "The vaccine was not saved. Complete vaccine and dose names in Arabic and English and enter a valid target age. When specifying a dose amount, use a positive value and include its unit.",
        true,
      );
      return;
    }
    const nextDose = storedDose(row);
    const previous = original.rows?.find((r: Row) => r.id === row.id);
    const savedDose =
      previous &&
      JSON.stringify(storedDose(previous)) === JSON.stringify(nextDose)
        ? previous
        : nextDose;
    const next = await persist(
      {
        ...original,
        rows: existing
          ? original.rows.map((r: Row) => (r.id === row.id ? savedDose : r))
          : [...original.rows, savedDose],
      },
      ar ? "تم حفظ بيانات التطعيم" : "Vaccine details saved",
    );
    if (!next) return;
    setSchedule((draft) => ({
      ...draft,
      rows: orderedDraftRows(next.rows, draft.rows, row.id),
    }));
    doseEdit.end();
  };
  const cancelDose = () => {
    const previous = editableSchedule(original).rows.find(
      (r: Row) => r.id === selected,
    );
    const next = previous
      ? rows.map((r) => (r.id === selected ? previous : r))
      : rows.filter((r) => r.id !== selected);
    setSchedule((draft) => ({ ...draft, rows: next }));
    if (!previous) setSelected(sortVaccinationDoses(next)[0]?.id);
    doseEdit.end();
  };
  const removeDose = async () => {
    if (deleteDisabled) return;
    if (
      existing &&
      !(await persist(
        {
          ...original,
          rows: original.rows.filter((r: Row) => r.id !== selected),
        },
        ar ? "تم حذف التطعيم من الجدول" : "Vaccine removed from schedule",
      ))
    )
      return;
    const next = rows.filter((r) => r.id !== selected);
    setSchedule((draft) => ({ ...draft, rows: next }));
    setSelected(sortVaccinationDoses(next)[0]?.id);
    doseEdit.end();
  };
  const text = (
    key: string,
    arLabel: string,
    enLabel: string,
    required = false,
  ) => {
    const label = ar ? arLabel : enLabel;
    return (
      <label className="field" key={key}>
        <span>
          {label}
          {required && <b className="required"> *</b>}
        </span>
        <input
          placeholder={fieldPlaceholder(label, "text")}
          aria-label={label}
          value={row?.[key] || ""}
          required={required}
          maxLength={300}
          disabled={doseDisabled}
          onChange={(e) => update(key, e.target.value)}
        />
      </label>
    );
  };
  return (
    <div className="vaccination-schedule-settings">
      <AdministrationSummary>
        <span>
          <strong>{rows.length}</strong>{" "}
          {ar ? "جرعات بالجدول" : "schedule doses"}
        </span>
        <span>
          <strong>{rows.filter((item) => item.enabled).length}</strong>{" "}
          {ar ? "فعّالة" : "enabled"}
        </span>
      </AdministrationSummary>
      <div className="admin-form">
        <AdministrationEditorLayout
          compact
          navigation={
            <AdministrationRecordList
              tableClassName="vaccination-dose-list"
              scrollLabel={ar ? "جرعات الجدول" : "Schedule Doses"}
              rows={list.rows}
              listKey={list.listKey}
              selectedId={selected}
              onSelect={(item) => setSelected(item.id)}
              selectionDisabled={busy}
              rowLabel={(item) => `${doseName(item)} · ${doseFacts(item)}`}
              rowSelectClassName="vaccination-dose-choice"
              emptyContext={
                list.filtering
                  ? "administrationRecordSearch"
                  : "clinicalVaccinationSchedule"
              }
              filters={
                <>
                  <AdministrationListSearch
                    label={ar ? "بحث التطعيمات" : "Search Vaccines"}
                    value={list.search}
                    onChange={list.setSearch}
                  />
                  <AdministrationEnabledFilter
                    value={list.status}
                    onChange={list.setStatus}
                  />
                </>
              }
              actions={
                <button
                  type="button"
                  className="primary"
                  onClick={add}
                  disabled={!canAdd || disabled || doseEdit.closed}
                >
                  <Plus size={18} aria-hidden="true" />
                  {ar ? "إضافة جرعة" : "Add Dose"}
                </button>
              }
              columns={[
                {
                  key: "name",
                  title: ar ? "التطعيم والجرعة" : "Vaccine and Dose",
                  render: (item) => {
                    const savedDose = original.rows.find(
                      (saved: Row) => saved.id === item.id,
                    );
                    const unsaved =
                      !savedDose ||
                      JSON.stringify(storedDose(item)) !==
                        JSON.stringify(storedDose(savedDose));
                    return (
                      <span className="admin-record-name" dir="auto">
                        <span className="vaccination-dose-card-title">
                          <strong>{doseName(item)}</strong>
                          {unsaved && (
                            <span
                              className="vaccination-dose-unsaved"
                              role="img"
                              aria-label={ar ? "غير محفوظ" : "Unsaved"}
                              data-tooltip={
                                ar ? "تغييرات غير محفوظة" : "Unsaved Changes"
                              }
                            />
                          )}
                        </span>
                        <small>{doseFacts(item)}</small>
                      </span>
                    );
                  },
                },
                {
                  key: "enabled",
                  title: t("status"),
                  render: (item) => (
                    <AdministrationEnabledStatus enabled={!!item.enabled} />
                  ),
                },
              ]}
            />
          }
        >
          {row ? (
            <Card
              title={<span dir="auto">{doseName(row)}</span>}
              aside={<AdministrationEnabledStatus enabled={!!row.enabled} />}
            >
              <form
                onSubmit={saveDose}
                aria-label={ar ? "بيانات التطعيم" : "Vaccine Details"}
              >
                <div className="examination-definition-grid">
                  {text(
                    "nameAr",
                    "اسم التطعيم بالعربية",
                    "Arabic Vaccine Name",
                    true,
                  )}
                  {text(
                    "nameEn",
                    "اسم التطعيم بالإنجليزية",
                    "English Vaccine Name",
                    true,
                  )}
                  {text(
                    "doseAr",
                    "الجرعة / المرحلة بالعربية",
                    "Arabic Dose / Stage",
                    true,
                  )}
                  {text(
                    "doseEn",
                    "الجرعة / المرحلة بالإنجليزية",
                    "English Dose / Stage",
                    true,
                  )}
                  <fieldset
                    className="vaccination-target-age"
                    disabled={doseDisabled}
                  >
                    <legend>
                      {ar ? "العمر المستهدف" : "Target Age"}
                      <b className="required"> *</b>
                    </legend>
                    {(
                      [
                        ["years", "سنوات", "Years", 50000],
                        ["months", "شهور", "Months", 11],
                        ["days", "أيام", "Days", 350000],
                      ] as const
                    ).map(([part, arabic, english, max]) => (
                      <label className="field" key={part}>
                        <span>
                          {ar ? arabic : english}
                          <RequiredMark />
                        </span>
                        <input
                          aria-label={ar ? arabic : english}
                          placeholder={fieldPlaceholder(
                            ar ? arabic : english,
                            "number",
                          )}
                          type="number"
                          min="0"
                          max={max}
                          step="1"
                          required
                          value={row.targetAge[part]}
                          onChange={(event) =>
                            update("targetAge", {
                              ...row.targetAge,
                              [part]: event.target.value,
                            })
                          }
                        />
                      </label>
                    ))}
                  </fieldset>
                  <label className="field">
                    <span>{ar ? "مقدار الجرعة" : "Dose Amount"}</span>
                    <input
                      placeholder={fieldPlaceholder(
                        ar ? "مقدار الجرعة" : "Dose amount",
                        "number",
                      )}
                      aria-label={ar ? "مقدار الجرعة" : "Dose Amount"}
                      type="number"
                      min="0.0001"
                      step="any"
                      value={row.doseAmount ?? ""}
                      disabled={doseDisabled}
                      onChange={(e) => update("doseAmount", e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>
                      {ar ? "وحدة الجرعة" : "Dose Unit"}
                      <RequiredMark
                        required={
                          row.doseAmount !== "" && row.doseAmount != null
                        }
                      />
                    </span>
                    <select
                      aria-label={ar ? "وحدة الجرعة" : "Dose Unit"}
                      value={row.doseUnit || ""}
                      disabled={doseDisabled}
                      required={row.doseAmount !== "" && row.doseAmount != null}
                      onChange={(event) =>
                        update("doseUnit", event.target.value)
                      }
                    >
                      <option value="" data-field-placeholder="true" hidden>
                        {fieldPlaceholder(
                          ar ? "وحدة الجرعة" : "Dose unit",
                          "select",
                        )}
                      </option>
                      {row.doseUnit &&
                        !vaccinationDoseUnits.some(
                          ([value]) => value === row.doseUnit,
                        ) && (
                          <option value={row.doseUnit}>
                            {ar && row.doseUnit.trim().toLowerCase() === "cm"
                              ? "سنتيمتر (cm)"
                              : row.doseUnit}
                          </option>
                        )}
                      {vaccinationDoseUnits.map(([value, arabic, english]) => (
                        <option key={value} value={value}>
                          {ar ? arabic : english}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {text("site", "مكان الجرعة", "Dose Site")}
                <label className="field">
                  <span>{ar ? "ملاحظات الجرعة" : "Dose Notes"}</span>
                  <textarea
                    placeholder={fieldPlaceholder(
                      ar ? "ملاحظات الجرعة" : "Dose notes",
                      "textarea",
                    )}
                    aria-label={ar ? "ملاحظات الجرعة" : "Dose Notes"}
                    value={row.notes || ""}
                    maxLength={20000}
                    disabled={doseDisabled}
                    onChange={(e) => update("notes", e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  role="switch"
                  className="system-toggle vaccination-enabled-toggle"
                  aria-label={ar ? "تفعيل التطعيم" : "Enable Vaccine"}
                  aria-checked={!!row.enabled}
                  disabled={doseDisabled}
                  onClick={() => update("enabled", !row.enabled)}
                >
                  <span className="system-toggle-track" aria-hidden="true" />
                  <ToggleState ar={ar} enabled={!!row.enabled} />
                </button>
                <div className="row-actions">
                  {doseEdit.closed ? null : doseEdit.locked ? (
                    <FormEditButton
                      lang={lang}
                      onClick={doseEdit.begin}
                      disabled={!canEdit || disabled}
                    />
                  ) : (
                    <>
                      <ActionButton
                        action="save"
                        className="primary"
                        type="submit"
                        disabled={doseDisabled}
                      >
                        {ar ? "حفظ" : "Save"}
                      </ActionButton>
                      <ActionButton
                        action="cancel"
                        type="button"
                        disabled={busy}
                        onClick={cancelDose}
                      >
                        {ar ? "إلغاء" : "Cancel"}
                      </ActionButton>
                    </>
                  )}
                  <button
                    data-action="delete"
                    type="button"
                    disabled={deleteDisabled}
                    onClick={removeDose}
                  >
                    <Trash2 size={17} />
                    {ar ? "حذف" : "Delete"}
                  </button>
                </div>
              </form>
            </Card>
          ) : (
            <AdministrationRecordPrompt
              heading={ar ? "بيانات التطعيم" : "Vaccine Details"}
              title={ar ? "اختر جرعة من القائمة" : "Select a Dose"}
              icon={Syringe}
            >
              {ar
                ? "تظهر بيانات التطعيم والجرعة والعمر المستهدف هنا."
                : "The vaccine, dose and target age appear here."}
            </AdministrationRecordPrompt>
          )}
        </AdministrationEditorLayout>
        <div className="form-actions admin-form-actions">
          <FormActionControls
            editing={!!row && !doseEdit.locked}
            saved={scheduleSaved}
          />
        </div>
      </div>
    </div>
  );
}
