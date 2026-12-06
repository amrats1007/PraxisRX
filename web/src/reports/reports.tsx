import { NumericDateInput } from "../shared/numeric-date-input";
import { RequiredMark } from "../shared/required-mark";
import { useEffect, useState } from "react";
import { CalendarDays, Download, RefreshCw } from "lucide-react";
import { download, list, type Row } from "../shared/api";
import { hasPermission } from "../workspaces/workspace-model";
import { State, useApp, useResource } from "../shared/ui";
import { fileDate, fileDateTime } from "../patients/patient-file-date";
import {
  ReportBars,
  ReportDailyChart,
  ReportMetric,
  ReportSection,
} from "./report-components";
import { ReportTable } from "./report-table";
import type { ReportContract } from "./report-contract";
import {
  reportDiagnosisLabel,
  reportNumber,
  reportPeriodError,
  reportPresetPeriod,
  reportPresets,
  reportStageLabel,
  reportStatusLabel,
  reportTypeLabel,
  reportToday,
  type ReportPeriod,
  type ReportPreset,
  type ReportView,
} from "./report-model";
import "./reports.css";

const reportViews: ReportView[] = ["visits", "queue", "clinical"];

export function Reports({ view }: { view?: ReportView }) {
  const { actor, lang, t, notify } = useApp();
  const ar = lang === "ar";
  const today = reportToday();
  const [period, setPeriod] = useState<ReportPeriod>(() => ({
    from: today,
    to: today,
  }));
  const [draft, setDraft] = useState(period);
  const [preset, setPreset] = useState<ReportPreset | null>("today");
  const [report, setReport] = useState("");
  const [format, setFormat] = useState("xlsx");
  const [exporting, setExporting] = useState(false);
  const permitted = hasPermission(actor, "reports.read");
  const views = (view ? [view] : reportViews).filter(
    (item) =>
      permitted &&
      (!actor?.applicationLevels ||
        (actor.applicationLevels[`report-${item}`] || 0) >= 1),
  );
  const show = (item: ReportView) => views.includes(item);
  const r = useResource<Row & ReportContract>(
    views.length
      ? `/staff/reports?${new URLSearchParams({ ...period, view: view ?? "summary" })}`
      : null,
  );
  const data = r.data;
  const error = reportPeriodError(draft);
  const dirty = draft.from !== period.from || draft.to !== period.to;
  const coherent =
    !!data &&
    (!data.from || (data.from === period.from && data.to === period.to));
  const ready =
    coherent && !r.loading && !r.fetching && !r.error && !dirty && !error;
  const text = (arabic: string, english: string) => (ar ? arabic : english);
  const number = (value: unknown, places = 0) =>
    reportNumber(value, ar, places);
  const options: [string, string][] = [
    ...(show("visits")
      ? ([
          ["visits", text("الزيارات", "Visits")],
          ["appointments", text("المواعيد", "Appointments")],
          ["no-shows", text("عدم الحضور", "No-Shows")],
          ["patient-volume", text("حجم المرضى", "Patient Volume")],
          ["daily-visits", text("حركة الزيارات اليومية", "Daily Visits")],
        ] as [string, string][])
      : []),
    ...(show("queue")
      ? ([
          [
            "queue",
            text("الانتظار واستخدام الغرفة", "Queue and Room Occupancy"),
          ],
        ] as [string, string][])
      : []),
    ...(show("clinical")
      ? ([
          ["diagnoses", text("التشخيصات", "Diagnoses")],
          [
            "workload",
            text("النشاط السريري حسب المستخدم", "Clinical Activity by Staff"),
          ],
          ["vaccinations", text("التطعيمات", "Vaccinations")],
        ] as [string, string][])
      : []),
  ];
  const selectedReport = options.some(([key]) => key === report)
    ? report
    : options[0]?.[0] || "";
  useEffect(() => setReport(""), [view]);
  const apply = (next: ReportPeriod) => {
    if (!reportPeriodError(next)) {
      setDraft(next);
      setPeriod(next);
    }
  };
  const exportReport = async () => {
    if (!ready || exporting || !selectedReport) return;
    setExporting(true);
    try {
      const params = new URLSearchParams({
        ...period,
        report: selectedReport,
        format,
      });
      await download(
        `/staff/reports/export?${params}`,
        `PraxisRX-${selectedReport}-${period.from}-${period.to}.${format}`,
      );
      notify(t("success"));
    } catch (error) {
      notify((error as Error).message, true);
    } finally {
      setExporting(false);
    }
  };
  if (!views.length)
    return (
      <p role="alert">
        {text(
          "يلزم تصريح الاطلاع على هذا التقرير.",
          "Permission to read this report is required.",
        )}
      </p>
    );
  const queue = data?.queue || {};
  const vaccines = data?.vaccinations || {};
  const staff = list(data?.doctorWorkload);
  const eligible =
    typeof data?.appointmentCount === "number" &&
    typeof data?.cancelledAppointments === "number"
      ? data.appointmentCount - data.cancelledAppointments
      : 0;
  const rate = data?.metricResults?.noShowRate
    ? typeof data.metricResults.noShowRate.value === "number"
      ? new Intl.NumberFormat(ar ? "ar-EG-u-nu-latn" : "en-GB", {
          style: "percent",
          maximumFractionDigits: 1,
        }).format(data.metricResults.noShowRate.value)
      : text("غير متاح", "N/A")
    : eligible > 0 && typeof data?.noShows === "number"
      ? new Intl.NumberFormat(ar ? "ar-EG-u-nu-latn" : "en-GB", {
          style: "percent",
          maximumFractionDigits: 1,
        }).format(data.noShows / eligible)
      : "—";
  const provenance = (id: string) => {
    const metric = data?.metricResults?.[id];
    return metric
      ? text(
          `المقام: ${metric.denominator === null ? "—" : number(metric.denominator)} · العينة: ${number(metric.sampleCount)} · غير محسوم: ${number(metric.unknownCount)} · مستبعد: ${number(metric.excludedCount)}`,
          `Denominator: ${metric.denominator === null ? "—" : number(metric.denominator)} · Sample: ${number(metric.sampleCount)} · Unresolved: ${number(metric.unknownCount)} · Excluded: ${number(metric.excludedCount)}`,
        )
      : undefined;
  };
  const waitAvailable =
    typeof queue.waitSampleCount === "number"
      ? queue.waitSampleCount > 0
      : typeof queue.averageWaitMinutes === "number";
  const waitingMetric = (key: "averageWaitMinutes" | "p95WaitMinutes") => {
    const metric = data?.metricResults?.[`queue.${key}`];
    if (metric)
      return metric.value === null
        ? text("غير متاح", "N/A")
        : number(metric.value, 1);
    return waitAvailable ? number(queue[key], 1) : "—";
  };
  const dose = (row: Row) =>
    typeof row.doseAmount === "number" && Number.isFinite(row.doseAmount)
      ? `${row.doseAmount}${row.doseUnit ? ` ${row.doseUnit}` : ""}`
      : "—";

  return (
    <div
      className="administration-reports reports-workspace"
      aria-busy={!!r.fetching}
    >
      <section
        className="report-period"
        aria-label={text("فترة التقرير", "Report Period")}
      >
        <div
          className="report-presets"
          aria-label={text("فترات جاهزة", "Quick Periods")}
        >
          {reportPresets.map(([key, arabic, english]) => {
            return (
              <button
                key={key}
                type="button"
                aria-pressed={!dirty && preset === key}
                onClick={() => {
                  setPreset(key);
                  apply(reportPresetPeriod(key, reportToday()));
                }}
              >
                {ar ? arabic : english}
              </button>
            );
          })}
        </div>
        <form
          className="report-period-form"
          onSubmit={(event) => {
            event.preventDefault();
            setPreset(null);
            apply(draft);
          }}
        >
          <label className="field">
            <span>
              {text("من", "From")}
              <RequiredMark />
            </span>
            <NumericDateInput
              aria-label={text("من", "From")}
              required
              value={draft.from}
              onValue={(value) => setDraft({ ...draft, from: value })}
            />
          </label>
          <label className="field">
            <span>
              {text("إلى", "To")}
              <RequiredMark />
            </span>
            <NumericDateInput
              aria-label={text("إلى", "To")}
              required
              value={draft.to}
              onValue={(value) => setDraft({ ...draft, to: value })}
            />
          </label>
          <button
            type="submit"
            className="primary"
            disabled={!!error || (!dirty && !!data)}
          >
            <CalendarDays size={17} aria-hidden="true" />
            {text("عرض النتائج", "Apply Period")}
          </button>
        </form>
        {error ? (
          <p className="report-period-error" role="alert">
            {error === "order"
              ? text(
                  "تاريخ البداية يجب أن يسبق تاريخ النهاية أو يساويه.",
                  "The start date must be on or before the end date.",
                )
              : error === "range"
                ? text(
                    "اختر فترة لا تتجاوز 366 يومًا.",
                    "Choose a period of no more than 366 days.",
                  )
                : text(
                    "أدخل تاريخ بداية ونهاية صحيحين.",
                    "Enter valid start and end dates.",
                  )}
          </p>
        ) : (
          dirty && (
            <p className="muted report-period-hint" role="status">
              {text(
                "اضغط عرض النتائج لتطبيق الفترة الجديدة.",
                "Apply the new period to update the report.",
              )}
            </p>
          )
        )}
      </section>
      <div className="report-current-period">
        <div>
          <CalendarDays size={18} aria-hidden="true" />
          <span>
            <bdi dir="ltr">{fileDate(period.from, lang)}</bdi>
            <span aria-hidden="true"> — </span>
            <bdi dir="ltr">{fileDate(period.to, lang)}</bdi>
          </span>
        </div>
        <div>
          {data?.asOf && (
            <small className="muted">
              {text("آخر تحديث: ", "Updated: ")}
              {fileDateTime(data.asOf, lang)}
              {data.metadata &&
                ` · ${data.metadata.timezone} · ${text("لقطة", "Snapshot")} ${data.metadata.sourceEventSequence}`}
            </small>
          )}
          <button
            type="button"
            onClick={r.reload}
            disabled={!!r.fetching || !!r.loading}
          >
            <RefreshCw size={16} aria-hidden="true" />
            {text("تحديث", "Refresh")}
          </button>
        </div>
      </div>
      <State resource={r}>
        {!coherent ? (
          <p role="status">{text("جارٍ تحديث التقرير…", "Updating report…")}</p>
        ) : (
          <div
            className="report-results"
            key={`${view}:${period.from}:${period.to}`}
          >
            {show("visits") && (
              <>
                <div className="report-metrics">
                  <ReportMetric
                    id="visits"
                    label={text("عدد الزيارات", "Visits")}
                    value={number(data?.visits)}
                  />
                  <ReportMetric
                    id="patients"
                    label={text("المرضى الحاضرون", "Attending Patients")}
                    value={number(data?.patientVolume)}
                    help={text(
                      "كل مريض مرة واحدة خلال الفترة",
                      "Each patient counted once in the period",
                    )}
                  />
                  <ReportMetric
                    id="appointments"
                    label={text("المواعيد", "Appointments")}
                    value={number(data?.appointmentCount)}
                    help={
                      typeof data?.cancelledAppointments === "number"
                        ? text(
                            `منها ${number(data.cancelledAppointments)} ملغاة`,
                            `${number(data.cancelledAppointments)} cancelled`,
                          )
                        : undefined
                    }
                  />
                  <ReportMetric
                    id="noShows"
                    label={text(
                      "حجوزات بحالة عدم الحضور",
                      "Bookings Marked No-Show",
                    )}
                    value={number(data?.noShows)}
                    help={
                      typeof data?.lateArrivals === "number"
                        ? text(
                            `منها ${number(data.lateArrivals)} حضروا لاحقًا`,
                            `${number(data.lateArrivals)} subsequently arrived`,
                          )
                        : undefined
                    }
                  />
                  <ReportMetric
                    id="noShowRate"
                    label={text("نسبة عدم الحضور", "No-Show Rate")}
                    value={rate}
                    help={
                      text(
                        data?.metricResults
                          ? "من الحجوزات ذات النتيجة المحسومة"
                          : "من الحجوزات غير الملغاة",
                        data?.metricResults
                          ? "Of bookings with resolved outcomes"
                          : "Of non-cancelled bookings",
                      ) +
                      (provenance("noShowRate")
                        ? ` · ${provenance("noShowRate")}`
                        : "")
                    }
                  />
                  <ReportMetric
                    id="newPatients"
                    label={text("مرضى جدد مسجلون", "New Patient Registrations")}
                    value={number(data?.patientsRegistered)}
                  />
                </div>
                <ReportSection
                  title={text("حركة الزيارات اليومية", "Daily Visit Activity")}
                >
                  <ReportDailyChart rows={list(data?.visitsByDay)} ar={ar} />
                  <details className="report-daily-details">
                    <summary>
                      {text("عرض التفاصيل اليومية", "Show Daily Details")}
                    </summary>
                    <ReportTable
                      title={text(
                        "تفاصيل الزيارات اليومية",
                        "Daily Visit Details",
                      )}
                      rows={list(data?.visitsByDay)}
                      ar={ar}
                      columns={[
                        {
                          key: "date",
                          title: text("التاريخ", "Date"),
                          searchValue: (row) => fileDate(row.date, lang),
                          render: (row) => (
                            <bdi dir="ltr">{fileDate(row.date, lang)}</bdi>
                          ),
                        },
                        {
                          key: "visits",
                          title: text("عدد الزيارات", "Visit Count"),
                          numeric: true,
                        },
                      ]}
                    />
                  </details>
                </ReportSection>
                <div className="report-breakdowns">
                  <ReportSection
                    title={text("حالات الزيارات", "Visit Statuses")}
                  >
                    <ReportBars
                      rows={list(data?.visitsByStatus)}
                      ar={ar}
                      label={(row) =>
                        reportStatusLabel(row.status, ar, t(row.status))
                      }
                    />
                  </ReportSection>
                  <ReportSection title={text("أنواع الزيارات", "Visit Types")}>
                    <ReportBars
                      rows={list(data?.visitsByType)}
                      ar={ar}
                      label={(row) =>
                        row[ar ? "labelAr" : "labelEn"] ||
                        reportTypeLabel(row.visitType, ar, t(row.visitType))
                      }
                    />
                  </ReportSection>
                  <ReportSection
                    title={text("حالات المواعيد", "Appointment Statuses")}
                  >
                    <ReportBars
                      rows={list(data?.appointmentsByStatus)}
                      ar={ar}
                      label={(row) =>
                        reportStatusLabel(row.status, ar, t(row.status))
                      }
                    />
                  </ReportSection>
                </div>
              </>
            )}
            {show("queue") && (
              <>
                <div className="report-metrics">
                  <ReportMetric
                    id="enteredCount"
                    label={text("مرات دخول الغرفة", "Room Entries")}
                    value={number(queue.enteredCount)}
                  />
                  <ReportMetric
                    id="completedCount"
                    label={text("مرات خروج الغرفة", "Room Exits")}
                    value={number(queue.completedCount)}
                  />
                  <ReportMetric
                    id="averageWaitMinutes"
                    label={text("متوسط الانتظار", "Average Wait")}
                    value={waitingMetric("averageWaitMinutes")}
                    unit={text("دقيقة", "min")}
                    help={provenance("queue.averageWaitMinutes")}
                  />
                  <ReportMetric
                    id="p95WaitMinutes"
                    label={text(
                      "انتظار 95% من الحالات",
                      "95th percentile wait",
                    )}
                    value={waitingMetric("p95WaitMinutes")}
                    unit={text("دقيقة", "min")}
                    help={
                      text(
                        "95% من العينات لا تتجاوز هذا الوقت",
                        "95% of samples are at or below this duration",
                      ) +
                      (provenance("queue.p95WaitMinutes")
                        ? ` · ${provenance("queue.p95WaitMinutes")}`
                        : "")
                    }
                  />
                  <ReportMetric
                    id="roomMinutes"
                    label={text("استخدام الغرفة", "Room Occupancy")}
                    value={number(queue.roomMinutes ?? data?.roomMinutes, 1)}
                    unit={text("دقيقة", "min")}
                  />
                  <ReportMetric
                    id="waitingCount"
                    label={text("ما زالوا ينتظرون", "Still Waiting")}
                    value={number(queue.waitingCount)}
                    help={text(
                      "من الزيارات المسجلة خلال الفترة",
                      "From visits recorded in this period",
                    )}
                  />
                </div>
                <ReportSection
                  title={text(
                    "الانتظار واستخدام الغرفة",
                    "Queue and Room Occupancy",
                  )}
                  description={text(
                    "يُحسب الانتظار من تسجيل الحضور إلى أول دخول للغرفة. إعادة الدخول تزيد عدد جلسات الغرفة دون تكرار عينة الانتظار.",
                    "Waiting runs from arrival to the first room entry. Re-entry adds a room session without repeating the waiting sample.",
                  )}
                >
                  <dl className="report-facts">
                    <div>
                      <dt>
                        {text("عينات الانتظار الأول", "First-Wait Samples")}
                      </dt>
                      <dd>{number(queue.waitSampleCount)}</dd>
                    </div>
                    <div>
                      <dt>
                        {text(
                          "إجمالي دقائق الانتظار الأول",
                          "Total First-Wait Minutes",
                        )}
                      </dt>
                      <dd>{number(queue.waitMinutes, 1)}</dd>
                    </div>
                    <div>
                      <dt>
                        {text("عينات زمنية غير صالحة", "Invalid Wait Samples")}
                      </dt>
                      <dd>{number(queue.invalidIntervals)}</dd>
                    </div>
                  </dl>
                </ReportSection>
              </>
            )}
            {show("clinical") && (
              <>
                <div className="report-metrics report-metrics-clinical">
                  <ReportMetric
                    id="activeStaff"
                    label={text(
                      "مستخدمون لهم نشاط سريري",
                      "Staff with Clinical Activity",
                    )}
                    value={number(staff.length)}
                  />
                  <ReportMetric
                    id="savedRecords"
                    label={text("السجلات والتعديلات", "Records and Revisions")}
                    value={number(
                      staff.reduce(
                        (sum, row) => sum + (Number(row.savedRecords) || 0),
                        0,
                      ),
                    )}
                  />
                  <ReportMetric
                    id="clinicAdministrations"
                    label={text(
                      "تطعيمات مسجلة بالعيادة",
                      "Clinic Vaccinations",
                    )}
                    value={number(vaccines.clinicAdministrations)}
                  />
                  <ReportMetric
                    id="historyEntries"
                    label={text(
                      "سجلات تاريخ التطعيم",
                      "Vaccination History Entries",
                    )}
                    value={number(vaccines.historyEntries)}
                    help={
                      typeof vaccines.outsideEntries === "number"
                        ? text(
                            `منها ${number(vaccines.outsideEntries)} مسجلة خارج العيادة`,
                            `${number(vaccines.outsideEntries)} marked outside the clinic`,
                          )
                        : undefined
                    }
                  />
                </div>
                <ReportTable
                  title={text("التشخيصات المسجلة", "Saved Diagnoses")}
                  rows={list(data?.diagnoses)}
                  ar={ar}
                  defaultSort="count"
                  description={text(
                    "كل تشخيص يُحسب مرة واحدة لكل زيارة ومرحلة؛ قد تتضمن الزيارة أكثر من تشخيص.",
                    "Each diagnosis is counted once per visit and stage. A visit may include multiple diagnoses.",
                  )}
                  columns={[
                    {
                      key: "label",
                      title: text("التشخيص", "Diagnosis"),
                      value: (row) => reportDiagnosisLabel(row, ar),
                    },
                    {
                      key: "stage",
                      title: text("المرحلة", "Stage"),
                      value: (row) => reportStageLabel(row.stage, ar),
                    },
                    {
                      key: "count",
                      title: text("عدد الزيارات", "Visit Count"),
                      numeric: true,
                    },
                  ]}
                />
                <ReportTable
                  title={text(
                    "النشاط السريري حسب المستخدم",
                    "Clinical Activity by Staff",
                  )}
                  rows={staff}
                  ar={ar}
                  defaultSort="finishedVisits"
                  columns={[
                    {
                      key: "actorName",
                      title: text("المستخدم", "Staff Member"),
                    },
                    {
                      key: "finishedVisits",
                      title: text("كشوف منتهية", "Finished Consultations"),
                      numeric: true,
                    },
                    {
                      key: "savedRecords",
                      title: text("سجلات وتعديلات", "Records and Revisions"),
                      numeric: true,
                    },
                  ]}
                />
                <ReportTable
                  title={text(
                    "التطعيمات المنفذة في العيادة",
                    "Clinic Vaccinations",
                  )}
                  rows={list(vaccines.byProduct)}
                  ar={ar}
                  defaultSort="administrations"
                  description={text(
                    "حسب تاريخ التسجيل الأول وبأحدث بيانات محفوظة. مقادير الجرعات ووحداتها معروضة دون جمع وحدات مختلفة.",
                    "Grouped by original registration date using the latest saved details. Dose amounts and units are kept separate without combining incompatible units.",
                  )}
                  columns={[
                    {
                      key: "vaccineName",
                      title: text("التطعيم", "Vaccine"),
                      value: (row: Row) =>
                        row.vaccineName || row.productName || "—",
                    },
                    {
                      key: "vaccineType",
                      title: text("الاسم التجاري", "Brand"),
                    },
                    {
                      key: "administrations",
                      title: text("مرات التسجيل", "Registrations"),
                      numeric: true,
                    },
                    {
                      key: "doseAmount",
                      title: text("مقدار الجرعة", "Dose Amount"),
                      numeric: true,
                      searchValue: dose,
                      render: (row: Row) => <bdi>{dose(row)}</bdi>,
                    },
                    {
                      key: "units",
                      title: text("الكمية المسجلة", "Recorded Quantity"),
                      render: (row: Row) =>
                        row.units == null ? (
                          "—"
                        ) : (
                          <bdi>
                            {row.units}
                            {row.legacyUnit ? ` ${row.legacyUnit}` : ""}
                          </bdi>
                        ),
                    },
                  ].filter(
                    (column) =>
                      column.key !== "units" ||
                      list(vaccines.byProduct).some((row) => row.units != null),
                  )}
                />
              </>
            )}
          </div>
        )}
      </State>
      <ReportSection
        title={text("تصدير التقرير", "Export Report")}
        description={text(
          "يشمل التصدير كل بيانات الفترة المعروضة؛ البحث والترتيب داخل الجداول لا يغيّران نطاق الملف.",
          "Exports include all data in the displayed period. Table search and sorting do not change the file scope.",
        )}
        className="report-export"
      >
        <div className="report-export-controls">
          <label className="field">
            <span>{text("التقرير", "Report")}</span>
            <select
              name="report"
              value={selectedReport}
              onChange={(event) => setReport(event.target.value)}
            >
              {options.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{text("صيغة الملف", "File Format")}</span>
            <select
              name="format"
              value={format}
              onChange={(event) => setFormat(event.target.value)}
            >
              <option value="xlsx">Excel (XLSX)</option>
              <option value="csv">CSV (UTF-8)</option>
              <option value="pdf">PDF</option>
              <option value="docx">Word (DOCX)</option>
            </select>
          </label>
          <button
            type="button"
            className="primary"
            disabled={!ready || exporting}
            onClick={exportReport}
          >
            <Download size={17} aria-hidden="true" />
            {exporting
              ? text("جارٍ التنزيل…", "Downloading…")
              : text("تنزيل", "Download")}
          </button>
        </div>
      </ReportSection>
    </div>
  );
}
