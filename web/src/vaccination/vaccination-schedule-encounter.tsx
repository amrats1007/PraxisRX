import { ActionButton } from "../shared/action-button";
import { RequiredMark } from "../shared/required-mark";
import { useEffect, useRef, useState } from "react";
import { Check, Eye, Printer, Syringe } from "lucide-react";
import { api, type Row } from "../shared/api";
import { CommandForm, Field, State, useApp, useResource } from "../shared/ui";
import { hasPermission } from "../workspaces/workspace-model";
import {
  vaccinationAgeLabel,
  vaccinationDoseUnitLabel,
  vaccinationLocation,
  vaccinationLocationLabel,
  vaccinationScheduleRows,
  vaccinationStatusLabel,
} from "./vaccination-model";
import {
  VaccinationRecordDetails,
  VaccinationRecordFooter,
} from "./vaccination-record-details";
import { fileDate } from "../patients/patient-file-date";
import Modal from "../shared/modal";
import "./vaccination.css";
import { printVaccinationSchedule } from "./vaccination-print";

export function VaccinationScheduleEncounter({
  patientId,
  visitId,
  birthDate = "",
  patientName = "",
  patientNumber,
  readOnly = false,
  showStatus = true,
}: {
  patientId: string;
  visitId: string;
  birthDate?: string;
  patientName?: string;
  patientNumber?: string | number;
  readOnly?: boolean;
  showStatus?: boolean;
}) {
  const { actor, lang, online, drafts, notify } = useApp(),
    ar = lang === "ar";
  const mayRead = hasPermission(actor, "clinical.read");
  const mayCreate = !readOnly && hasPermission(actor, "clinical.create");
  const mayPrint = hasPermission(actor, "records.print");
  const publicClinic = useResource<Row>(
    mayRead && mayPrint ? "/public/clinic" : null,
  );
  const catalog = useResource<Row>(
    mayRead ? "/staff/clinical-master-data" : null,
  );
  const records = useResource<Row[]>(
    mayRead
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&kind=vaccination_administration,vaccination_history,vaccination&limit=100`
      : null,
    "all",
  );
  const [saved, setSaved] = useState<Row[]>([]),
    [selected, setSelected] = useState<Row | null>(null),
    [detail, setDetail] = useState<Row | null>(null);
  const [saving, setSaving] = useState(false);
  const [printScope, setPrintScope] = useState<
    "all" | "clinic" | "outside" | null
  >(null);
  const [administrationLocation, setAdministrationLocation] = useState("");
  const reload = useRef(catalog.reload);
  reload.current = catalog.reload;
  useEffect(() => {
    const refresh = () => reload.current();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  const all = [...(records.data || [])];
  for (const record of saved)
    if (!all.some((item) => item.id === record.id)) all.push(record);
  const schedule = catalog.data?.value?.vaccinationSchedule;
  const today = catalog.data?.today || "";
  const entries = vaccinationScheduleRows(
    schedule?.rows || [],
    birthDate,
    today,
    all,
  );
  const printReady =
    mayRead &&
    mayPrint &&
    online &&
    !!patientName.trim() &&
    !!entries.length &&
    !saving &&
    !catalog.loading &&
    !catalog.fetching &&
    !catalog.error &&
    !records.loading &&
    !records.fetching &&
    !records.hasMore &&
    !records.loadingMore &&
    !records.error;
  const printEntries =
    printScope === "all"
      ? entries
      : entries.filter(
          (entry) => vaccinationLocation(entry.record) === printScope,
        );
  const print = () => {
    if (!printReady || !printScope || !printEntries.length) return;
    const clinic = publicClinic.data?.clinic || {};
    if (
      !printVaccinationSchedule({
        ar,
        entries: printEntries,
        birthDate,
        today,
        patientName,
        patientNumber,
        clinicName:
          clinic[ar ? "nameAr" : "nameEn"] ||
          clinic.nameAr ||
          clinic.nameEn ||
          "PraxisRX",
      })
    )
      notify(
        ar
          ? "تعذّر فتح نافذة الطباعة. اسمح بالنوافذ المنبثقة لهذا التطبيق ثم حاول مجددًا."
          : "Could not open the print window. Allow pop-ups for this application and try again.",
        true,
      );
    else setPrintScope(null);
  };
  const draftPrefix = `${actor?.id}|${patientId}|${visitId}|schedule-vaccination|`;
  const draftKey = draftPrefix + (selected?.id || "");
  const statusLabel = ar ? "الحالة" : "Status";
  const locationLabel = ar ? "داخل/خارج العيادة" : "Inside/Outside Clinic";
  const actionLabel = ar ? "الإجراء" : "Action";
  const labels = ar
    ? [
        "التطعيم",
        "الجرعة / المرحلة",
        "مقدار الجرعة",
        "مكان الجرعة",
        "ملاحظات الجرعة",
        "العمر المستهدف",
        "التاريخ المستهدف",
        ...(showStatus ? [statusLabel] : []),
        locationLabel,
        actionLabel,
      ]
    : [
        "Vaccine",
        "Dose / Stage",
        "Dose Amount",
        "Dose Site",
        "Dose Notes",
        "Target Age",
        "Target Date",
        ...(showStatus ? [statusLabel] : []),
        locationLabel,
        actionLabel,
      ];
  const close = () => {
    if (!saving) setSelected(null);
  };
  if (!mayRead)
    return (
      <p className="muted">
        {ar
          ? "يلزم الاطلاع على سجل التطعيمات لعرض الجدول وحالة الجرعات."
          : "Vaccination history access is required to show the schedule and recorded doses."}
      </p>
    );
  return (
    <div className="vaccination-documentation vaccination-patient-schedule">
      {mayPrint && (
        <div className="vaccination-print-actions">
          <button
            type="button"
            disabled={!printReady}
            onClick={() => setPrintScope("clinic")}
          >
            <Printer size={17} aria-hidden="true" />
            {ar ? "طباعة جدول التطعيمات" : "Print Vaccination Schedule"}
          </button>
        </div>
      )}
      <State resource={catalog}>
        <State resource={records}>
          {(!birthDate ||
            !today ||
            !entries.some((entry) => entry.targetDate) ||
            birthDate > today) &&
            entries.length > 0 && (
              <p role="status" className="notice">
                {ar
                  ? "تعذّر مطابقة العمر تلقائيًا؛ راجع تاريخ ميلاد المريض." +
                    (readOnly ? "" : " يمكن للطبيب اختيار الجرعة يدويًا.")
                  : "Age matching is unavailable; review the patient's date of birth." +
                    (readOnly
                      ? ""
                      : " Clinicians can still select a dose manually.")}
              </p>
            )}
          {!entries.length ? (
            <p data-empty-state="true" className="muted">
              {ar
                ? "لا توجد جرعات فعّالة في جدول التطعيمات. أضفها من تطبيق جدول التطعيمات بالإدارة."
                : "No enabled schedule doses. Add them in the administration Vaccination schedule application."}
            </p>
          ) : (
            <div className="vaccination-schedule-table-wrap">
              <table
                className="vaccination-schedule-table"
                aria-label={ar ? "التطعيمات" : "Vaccinations"}
              >
                <thead>
                  <tr>
                    {labels.map((label) => (
                      <th key={label} scope="col">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr
                      key={entry.id}
                      data-dose-id={entry.id}
                      data-current={entry.current || undefined}
                      data-recorded={!!entry.record || undefined}
                    >
                      <td data-label={labels[0]} data-column="vaccine">
                        <strong>{entry[ar ? "nameAr" : "nameEn"]}</strong>
                      </td>
                      <td data-label={labels[1]}>
                        {entry[ar ? "doseAr" : "doseEn"]}
                      </td>
                      <td data-label={labels[2]}>
                        {entry.doseAmount != null ? (
                          <bdi dir="auto">
                            {entry.doseAmount}{" "}
                            {vaccinationDoseUnitLabel(entry.doseUnit, ar)}
                          </bdi>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td data-label={labels[3]} data-column="site">
                        <bdi dir="auto">{entry.site || "—"}</bdi>
                      </td>
                      <td
                        data-label={labels[4]}
                        className="vaccination-dose-notes"
                      >
                        {entry.notes || "—"}
                      </td>
                      <td data-label={labels[5]}>
                        {vaccinationAgeLabel(entry, ar)}
                      </td>
                      <td data-label={labels[6]}>
                        <bdi dir="ltr">
                          {fileDate(entry.targetDate, lang) || "—"}
                        </bdi>
                      </td>
                      {showStatus && (
                        <td data-label={statusLabel}>
                          <span className="vaccination-dose-status">
                            {entry.record && (
                              <Check size={15} aria-hidden="true" />
                            )}
                            {vaccinationStatusLabel(entry, today, ar)}
                          </span>
                        </td>
                      )}
                      <td data-label={locationLabel} data-column="location">
                        {vaccinationLocationLabel(entry.record, ar)}
                      </td>
                      <td data-label={actionLabel}>
                        {entry.record ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.currentTarget.focus({
                                preventScroll: true,
                              });
                              setDetail(entry);
                            }}
                          >
                            <Eye size={16} aria-hidden="true" />
                            {ar ? "عرض" : "View"}
                          </button>
                        ) : readOnly ? (
                          "—"
                        ) : (
                          <button
                            type="button"
                            disabled={
                              !mayCreate ||
                              !online ||
                              !visitId ||
                              records.fetching ||
                              catalog.fetching
                            }
                            onClick={() => {
                              setAdministrationLocation(
                                drafts.current[draftPrefix + entry.id]?.fields
                                  .administrationLocation || "",
                              );
                              setSelected({
                                ...entry,
                                settingsVersion: catalog.data?.version || 0,
                              });
                            }}
                          >
                            <Syringe size={16} aria-hidden="true" />
                            {ar ? "تسجيل" : "Register"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </State>
      </State>
      {mayPrint && printScope && (
        <Modal
          title={ar ? "طباعة جدول التطعيمات" : "Print Vaccination Schedule"}
          subtitle={
            ar
              ? "اختر نطاق الجدول المراد طباعته"
              : "Choose which part of the schedule to print"
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setPrintScope(null)}
          className="vaccination-print-dialog"
        >
          <form
            className="vaccination-print-form"
            onSubmit={(event) => {
              event.preventDefault();
              print();
            }}
          >
            <fieldset
              className="vaccination-location-options"
              aria-label={ar ? "خيارات الطباعة" : "Print Options"}
            >
              {(
                [
                  { value: "all", label: ar ? "الكل" : "All" },
                  {
                    value: "clinic",
                    label: ar ? "داخل العيادة فقط" : "Inside Clinic Only",
                  },
                  {
                    value: "outside",
                    label: ar ? "خارج العيادة فقط" : "Outside Clinic Only",
                  },
                ] as const
              ).map((option) => (
                <label
                  key={option.value}
                  className="vaccination-location-choice"
                >
                  <input
                    type="radio"
                    name="vaccinationPrintScope"
                    value={option.value}
                    checked={printScope === option.value}
                    onChange={() => setPrintScope(option.value)}
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </fieldset>
            {!printEntries.length && (
              <p role="status" className="notice">
                {ar
                  ? "لا توجد تطعيمات مطابقة لهذا الاختيار."
                  : "No vaccinations match this selection."}
              </p>
            )}
            <div className="form-actions">
              <button
                type="submit"
                disabled={!printReady || !printEntries.length}
              >
                <Printer size={17} aria-hidden="true" />
                {ar ? "طباعة" : "Print"}
              </button>
              <ActionButton
                action="cancel"
                type="button"
                onClick={() => setPrintScope(null)}
              >
                {ar ? "إلغاء" : "Cancel"}
              </ActionButton>
            </div>
          </form>
        </Modal>
      )}
      {!readOnly && selected && (
        <Modal
          title={ar ? "تسجيل التطعيم" : "Register Vaccination"}
          subtitle={
            ar
              ? "تاريخ الجرعة وبيانات التطعيم"
              : "Dose date and vaccination details"
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={close}
          className="vaccination-confirmation-dialog"
        >
          <section
            className="vaccination-registration-summary"
            aria-label={ar ? "بيانات التطعيم" : "Vaccination Details"}
          >
            <div className="vaccination-registration-heading">
              <div>
                <span className="vaccination-registration-label">
                  {ar ? "التطعيم" : "Vaccine"}
                </span>
                <h3>{selected[ar ? "nameAr" : "nameEn"]}</h3>
              </div>
            </div>
            <dl className="vaccination-registration-facts">
              <div>
                <dt>{ar ? "الجرعة / المرحلة" : "Dose / Stage"}</dt>
                <dd>{selected[ar ? "doseAr" : "doseEn"]}</dd>
              </div>
              <div>
                <dt>{ar ? "العمر المستهدف" : "Target Age"}</dt>
                <dd>{vaccinationAgeLabel(selected, ar, true)}</dd>
              </div>
              <div>
                <dt>{ar ? "مقدار الجرعة" : "Dose Amount"}</dt>
                <dd>
                  <bdi dir="auto">
                    {selected.doseAmount != null
                      ? `${selected.doseAmount}${selected.doseUnit ? ` ${vaccinationDoseUnitLabel(selected.doseUnit, ar)}` : ""}`
                      : "—"}
                  </bdi>
                </dd>
              </div>
              <div>
                <dt>{ar ? "مكان الجرعة" : "Dose Site"}</dt>
                <dd>
                  <bdi dir="auto">{selected.site || "—"}</bdi>
                </dd>
              </div>
            </dl>
            {selected.notes && (
              <div className="vaccination-registration-notes">
                <strong>{ar ? "ملاحظات الجرعة" : "Dose Notes"}</strong>
                <p>{selected.notes}</p>
              </div>
            )}
          </section>
          {selected.settingsVersion !== (catalog.data?.version || 0) && (
            <p role="alert" className="notice">
              {ar
                ? "تغيّر جدول التطعيمات. أغلق النافذة وأعد اختيار الجرعة بعد مراجعة بياناتها؛ مدخلاتك محفوظة."
                : "The schedule changed. Close this window and select the dose again after reviewing it; your inputs are preserved."}
            </p>
          )}
          <CommandForm
            submitAction="save"
            key={draftKey}
            reset={false}
            minimumLevel={2}
            submitLabel={ar ? "تسجيل" : "Register"}
            disabled={
              !mayCreate ||
              selected.settingsVersion !== (catalog.data?.version || 0) ||
              records.fetching ||
              catalog.fetching ||
              !!catalog.error ||
              !!records.error ||
              !!entries.find((entry) => entry.id === selected.id)?.record ||
              !entries.some((entry) => entry.id === selected.id)
            }
            draft={drafts.current[draftKey]?.fields}
            onDraft={(fields) => {
              drafts.current[draftKey] = {
                fields: { ...drafts.current[draftKey]?.fields, ...fields },
                medicines: [],
              };
            }}
            onSubmit={async (values) => {
              setSaving(true);
              try {
                const result = await api<Row>(
                  "/staff/vaccination-encounters",
                  "POST",
                  {
                    patientId,
                    visitId,
                    mode:
                      values.administrationLocation === "clinic"
                        ? "administration"
                        : "history",
                    history: {
                      body: {
                        scheduleConfirmation: true,
                        scheduleDoseId: selected.id,
                        vaccinationSettingsVersion: selected.settingsVersion,
                        answers: {
                          administrationLocation: values.administrationLocation,
                          ...(values.administrationLocation === "clinic"
                            ? {
                                vaccineType: values.vaccineType.trim(),
                                lotNumber: values.lotNumber.trim(),
                                ...(values.notes?.trim()
                                  ? { notes: values.notes.trim() }
                                  : {}),
                              }
                            : {}),
                        },
                      },
                    },
                  },
                );
                const record = result.history;
                delete drafts.current[draftKey];
                setSaved((prior) => [...prior, record]);
                setSelected(null);
              } finally {
                setSaving(false);
              }
            }}
          >
            <fieldset className="vaccination-location-options wide">
              <legend>
                {ar ? "مكان أخذ التطعيم" : "Vaccination Location"}
                <RequiredMark />
              </legend>
              {[
                {
                  value: "outside",
                  label: ar
                    ? "تم أخذ التطعيم خارج العيادة"
                    : "Taken Outside the Clinic",
                },
                {
                  value: "clinic",
                  label: ar
                    ? "تم أخذ التطعيم داخل العيادة"
                    : "Taken Inside the Clinic",
                },
              ].map((option) => (
                <label
                  key={option.value}
                  className="vaccination-location-choice"
                >
                  <input
                    type="radio"
                    name="administrationLocation"
                    value={option.value}
                    checked={administrationLocation === option.value}
                    onChange={() => setAdministrationLocation(option.value)}
                    required
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </fieldset>
            {administrationLocation === "clinic" && (
              <>
                <Field
                  name="vaccineType"
                  label={
                    ar
                      ? "نوع التطعيم / الاسم التجاري"
                      : "Vaccine Type / Trade Name"
                  }
                  defaultValue={drafts.current[draftKey]?.fields.vaccineType}
                  required
                  maxLength={300}
                />
                <Field
                  name="lotNumber"
                  label={ar ? "رقم التشغيلة" : "Lot Number"}
                  defaultValue={drafts.current[draftKey]?.fields.lotNumber}
                  required
                  maxLength={200}
                />
                <Field
                  name="notes"
                  label={ar ? "ملاحظات" : "Notes"}
                  defaultValue={drafts.current[draftKey]?.fields.notes}
                  type="textarea"
                  maxLength={20000}
                />
              </>
            )}
          </CommandForm>
        </Modal>
      )}
      {detail && (
        <Modal
          title={ar ? "التطعيم المسجّل" : "Recorded Vaccination"}
          subtitle={
            ar
              ? "بيانات الجرعة المسجلة في الجدول"
              : "Dose details recorded in the schedule"
          }
          className="vaccination-record-dialog clinical-details-dialog clinical-details-content"
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setDetail(null)}
          footer={<VaccinationRecordFooter record={detail.record} />}
        >
          <VaccinationRecordDetails
            record={detail.record}
            scheduleDose={detail}
            birthDate={birthDate}
          />
        </Modal>
      )}
    </div>
  );
}
