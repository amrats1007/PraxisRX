import { NumericDateInput } from "../shared/numeric-date-input";
import { displayLocale } from "../shared/i18n";
import { emptyDataText } from "../shared/i18n";
import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  ChartNoAxesCombined,
  CheckCircle2,
  Clock3,
  Download,
  Eye,
  FileText,
  Printer,
  RotateCcw,
  Search,
  Stethoscope,
  Wallet,
} from "lucide-react";
import { download, list, type Row } from "../shared/api";
import { day, date, money, State, useApp, useResource } from "../shared/ui";
import Modal from "../shared/modal";
import { PatientName } from "../patients/patient-name";
import { PageHeading } from "../shared/page-heading";
import { hasPermission } from "../workspaces/workspace-model";
import { ReceptionPagination } from "../reception/reception-pagination";
import {
  collectionFilter,
  collectionPeriod,
  collectionPeriodValid,
  collectionSum,
  collectionTotals,
  type CollectionFilters,
  type CollectionReport,
  type CollectionVisit,
} from "./doctor-collections-model";
import { printCollections } from "./doctor-collections-print";
import "./doctor-collections.css";

export function DoctorCollections({
  clinic,
  showHeading = true,
}: {
  clinic: Row;
  showHeading?: boolean;
}) {
  const { actor, lang, notify } = useApp(),
    ar = lang === "ar",
    text = (a: string, b: string) => (ar ? a : b);
  const today = day(),
    [from, setFrom] = useState(today),
    [to, setTo] = useState(today),
    [period, setPeriod] = useState<[string, string]>([today, today]),
    [preset, setPreset] = useState("today"),
    [periodError, setPeriodError] = useState("");
  const [filters, setFilters] = useState<CollectionFilters>({
      search: "",
      type: "",
      status: "",
      method: "",
    }),
    [tab, setTab] = useState("all"),
    [page, setPage] = useState(1),
    [selected, setSelected] = useState<CollectionVisit | null>(null),
    [exporting, setExporting] = useState(false);
  const can = hasPermission(actor, "reports.read"),
    query = `from=${period[0]}&to=${period[1]}`;
  const resource = useResource<CollectionReport>(
    can ? "/staff/reports/collections?" + query : null,
  );
  const report = resource.data,
    visits = useMemo(
      () =>
        collectionFilter(report?.visits || [], filters) as CollectionVisit[],
      [report, filters],
    ),
    totals = useMemo(() => collectionTotals(visits), [visits]);
  const scopes = new Set(visits.map((v) => v.scopeId));
  const refunds = (report?.refunds || []).filter((r) => scopes.has(r.scopeId));
  const movements = collectionFilter(report?.movements || [], filters, true);
  const shownVisits = visits
    .filter((v) => tab !== "unpaid" || v.unpaidMinor > 0)
    .filter((v) => tab !== "paid" || v.paidMinor > 0);
  const rows =
    tab === "refunds" ? refunds : tab === "movements" ? movements : shownVisits;
  const hasFilters = Object.values(filters).some((value) => !!value.trim());
  const detailEmptyContext =
    tab === "refunds"
      ? hasFilters
        ? "collectionRefundMatches"
        : "collectionRefunds"
      : tab === "movements"
        ? hasFilters
          ? "collectionMovementMatches"
          : "collectionMovements"
        : tab === "paid"
          ? hasFilters
            ? "collectionPaidVisitMatches"
            : "collectionPaidVisits"
          : tab === "unpaid"
            ? hasFilters
              ? "collectionUnpaidVisitMatches"
              : "collectionUnpaidVisits"
            : hasFilters
              ? "collectionVisitMatches"
              : "collectionVisits";
  const pageCount = Math.max(1, Math.ceil(rows.length / 12)),
    currentPage = Math.min(page, pageCount),
    visible = rows.slice((currentPage - 1) * 12, currentPage * 12);
  useEffect(() => {
    setPage(1);
    setSelected(null);
  }, [filters, tab, report]);
  const statusName = (value: string) =>
    ({
      waiting: text("ينتظر", "Waiting"),
      in_room: text("بالغرفة", "In Room"),
      post_consultation: text("تم الكشف", "Consulted"),
      cancelled: text("ملغى", "Cancelled"),
    })[value] ||
    value ||
    "—";
  const methodName = (value: string, row?: Row) => {
    const recorded =
      row ||
      [
        ...(report?.visits || []),
        ...(report?.refunds || []),
        ...(report?.movements || []),
      ].find(
        (item) =>
          (item.paymentMethod || item.transferType || item.method) === value,
      );
    const snapshot = recorded?.[ar ? "paymentLabelAr" : "paymentLabelEn"];
    if (snapshot) return String(snapshot);
    return (
      {
        cash: text("نقدي", "Cash"),
        transfer: text("تحويل إلكتروني", "Transfer"),
        instapay: text("إنستاباي", "InstaPay"),
        wallet: text("محفظة إلكترونية", "Electronic Wallet"),
        later: text("لم يُدفع", "Unpaid"),
        mixed: text("أكثر من طريقة", "Mixed"),
      }[value] ||
      value ||
      text("غير مسجل", "Not Recorded")
    );
  };
  const basisName = (value: string) =>
    ({
      registration: text("التسجيل في الاستقبال", "Reception Registration"),
      ledger: text("السجل المالي", "Financial Ledger"),
      unknown: text("غير مسجل", "Not Recorded"),
    })[value] || value;
  const typeName = (id: string) => {
    const v = list(report?.visitTypes || clinic.visitTypes).find(
      (t) => t.id === id,
    );
    return (
      (ar ? v?.nameAr : v?.nameEn) ||
      {
        consultation: text("كشف", "Consultation"),
        consult: text("كشف", "Consultation"),
        exam: text("كشف", "Examination"),
        followup: text("متابعة", "Follow-Up"),
        review: text("متابعة", "Review"),
      }[id] ||
      id
    );
  };
  const formatDay = (value: string) =>
    new Intl.DateTimeFormat(displayLocale(lang), {
      dateStyle: "long",
      timeZone: "Africa/Cairo",
    }).format(new Date(value + "T12:00:00Z"));
  const periodLabel =
    period[0] === period[1]
      ? formatDay(period[0])
      : formatDay(period[0]) + " — " + formatDay(period[1]);
  const ready = can && !!report && !resource.loading && !resource.error;
  const setFilter = (key: keyof CollectionFilters, value: string) =>
    setFilters((f) => ({ ...f, [key]: value }));
  const choosePeriod = (value: string) => {
    setPreset(value);
    setPeriodError("");
    if (value === "custom") return;
    const p = collectionPeriod(value, today);
    setFrom(p[0]);
    setTo(p[1]);
    setPeriod(p);
  };
  const applyPeriod = () => {
    if (!collectionPeriodValid(from, to)) {
      setPeriodError(
        text(
          "راجع الفترة: تاريخ النهاية بعد البداية أو يساويها، وبحد أقصى 367 يومًا.",
          "Check the period: end must be on or after start, up to 367 days.",
        ),
      );
      return;
    }
    setPeriodError("");
    setPreset("custom");
    setPeriod([from, to]);
  };
  const exportReport = async () => {
    setExporting(true);
    try {
      const params = new URLSearchParams({
        from: period[0],
        to: period[1],
        lang,
        ...filters,
      });
      if (tab === "unpaid" || tab === "paid") params.set("payment", tab);
      await download(
        "/staff/reports/collections/export?" + params,
        `PraxisRX-collections-${period[0]}-${period[1]}.xlsx`,
      );
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), true);
    } finally {
      setExporting(false);
    }
  };
  const visitHeads = [
    text("المريض", "Patient"),
    text("رقم الملف", "File Number"),
    text("الحضور", "Arrival"),
    text("نوع الزيارة", "Visit Type"),
    text("الحالة", "Status"),
    text("القيمة", "Fee"),
    text("المدفوع", "Paid"),
    text("المسترد", "Refunded"),
    text("غير المدفوع", "Unpaid"),
    text("الطريقة", "Method"),
  ];
  const movementHeads = [
    text("التاريخ", "Date"),
    text("المريض", "Patient"),
    text("المبلغ", "Amount"),
    text("الطريقة", "Method"),
    text("المصدر", "Source"),
    text("المستخدم", "Recorded by"),
    text("السبب / المرجع", "Reason / Reference"),
  ];
  const printReport = () => {
    const values =
      tab === "refunds" || tab === "movements"
        ? rows.map((r) => [
            date(r.occurredAt, lang),
            r.patientName,
            money(r.amountMinor, lang),
            methodName(r.paymentMethod || r.transferType || r.method, r),
            basisName(r.source),
            r.actorName,
            r.reason || r.reference,
          ])
        : shownVisits.map((r) => [
            r.patientName,
            r.patientNumber,
            date(r.arrivedAt, lang),
            typeName(r.visitType),
            statusName(r.status),
            r.feeKnown ? money(r.feeMinor, lang) : "—",
            money(r.paidMinor, lang),
            money(r.refundedMinor, lang),
            money(r.unpaidMinor, lang),
            methodName(r.paymentMethod, r),
          ]);
    const context = [
      filters.search,
      filters.type && typeName(filters.type),
      filters.status && statusName(filters.status),
      filters.method && methodName(filters.method),
    ]
      .filter(Boolean)
      .join(" · ");
    const printTotals = collectionTotals(shownVisits);
    const summary =
      tab === "movements"
        ? {
            [text("عدد الحركات", "Movement Count")]: movements.length,
            [text("إيصالات الفترة", "Period Receipts")]: money(
              collectionSum(
                movements.filter((r) => r.amountMinor > 0),
                "amountMinor",
              ),
              lang,
            ),
            [text("استردادات الفترة", "Period Refunds")]: money(
              -collectionSum(
                movements.filter((r) => r.amountMinor < 0),
                "amountMinor",
              ),
              lang,
            ),
            [text("صافي حركة الفترة", "Net Period Movements")]: money(
              collectionSum(movements, "amountMinor"),
              lang,
            ),
          }
        : tab === "refunds"
          ? {
              [text("عدد الاستردادات", "Refund Count")]: refunds.length,
              [text("إجمالي المسترد", "Total Refunded")]: money(
                collectionSum(refunds, "amountMinor"),
                lang,
              ),
            }
          : {
              [text("الزيارات", "Visits")]: shownVisits.length,
              [text("المدفوع", "Paid")]: money(printTotals.paidMinor, lang),
              [text("المسترد", "Refunded")]: money(
                printTotals.refundedMinor,
                lang,
              ),
              [text("غير المدفوع", "Unpaid")]: money(
                printTotals.unpaidMinor,
                lang,
              ),
              [text("الصافي", "Net")]: money(printTotals.netMinor, lang),
            };
    if (
      !printCollections(
        text("التحصيل والزيارات", "Collections and Visits"),
        periodLabel +
          " · " +
          (report ? date(report.asOf, lang) : "") +
          (context ? " · " + context : "") +
          (tab !== "all" ? " · " + tabLabel(tab) : ""),
        tab === "refunds" || tab === "movements" ? movementHeads : visitHeads,
        values,
        summary,
        ar,
      )
    )
      notify(
        text(
          "اسمح بفتح نافذة الطباعة ثم أعد المحاولة.",
          "Allow the print window and try again.",
        ),
        true,
      );
  };
  const tabLabel = (value: string) =>
    ({
      all: text("تفاصيل الزيارات", "Visit Details"),
      paid: text("المدفوع", "Paid"),
      unpaid: text("غير المدفوع", "Unpaid"),
      refunds: text("الاستردادات", "Refunds"),
      movements: text("حركة التحصيل", "Collection Movements"),
    })[value] || value;
  const groups = [...new Set(visits.map((v) => v.visitType))]
    .map((id) => ({ id, rows: visits.filter((v) => v.visitType === id) }))
    .sort((a, b) => b.rows.length - a.rows.length);
  const methods = [
    ...new Set(
      visits.filter((v) => v.paidMinor > 0).map((v) => v.paymentMethod),
    ),
  ]
    .map((id) => ({
      id,
      amount: collectionSum(
        visits.filter((v) => v.paymentMethod === id),
        "paidMinor",
      ),
    }))
    .sort((a, b) => b.amount - a.amount);
  const allTypes = [
      ...new Set(
        [...(report?.visits || []), ...(report?.movements || [])]
          .map((v) => v.visitType)
          .filter(Boolean),
      ),
    ],
    allMethods = [
      ...new Set(
        [
          ...(report?.visits || []).map((v) => v.paymentMethod),
          ...(report?.movements || []).map((v) => v.paymentMethod),
        ].filter(Boolean),
      ),
    ];
  if (!can) return null;
  return (
    <section
      className="collections-report"
      aria-label={text(
        "تقرير التحصيل والزيارات",
        "Collections and Visits Report",
      )}
    >
      {showHeading && (
        <PageHeading
          className="collections-heading"
          Icon={ChartNoAxesCombined}
          title={text("التحصيل والزيارات", "Collections and Visits")}
          description={text(
            "نظرة شاملة على زيارات العيادة والمدفوعات والمبالغ المستردة.",
            "A clear overview of clinic visits, payments and refunds.",
          )}
        />
      )}
      <div className="collections-actions">
        <button disabled={!ready} onClick={printReport}>
          <Printer size={17} />
          {text("طباعة التقرير", "Print Report")}
        </button>
        <button disabled={!ready || exporting} onClick={exportReport}>
          <Download size={17} />
          {exporting
            ? text("جارٍ التصدير…", "Exporting…")
            : text("تصدير Excel", "Export Excel")}
        </button>
      </div>
      <div className="collections-period">
        <div className="collections-presets">
          {[
            ["today", text("اليوم", "Today")],
            ["yesterday", text("أمس", "Yesterday")],
            ["week", text("آخر 7 أيام", "Last 7 Days")],
            ["month", text("هذا الشهر", "This Month")],
            ["custom", text("فترة مخصصة", "Custom Period")],
          ].map(([value, label]) => (
            <button
              key={value}
              aria-pressed={preset === value}
              onClick={() => choosePeriod(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <form
          className="collections-dates"
          onSubmit={(e) => {
            e.preventDefault();
            applyPeriod();
          }}
        >
          <label>
            {text("من", "From")}
            <NumericDateInput
              aria-label={text("من", "From")}
              value={from}
              onValue={(value) => {
                setFrom(value);
                setPreset("custom");
              }}
            />
          </label>
          <label>
            {text("إلى", "To")}
            <NumericDateInput
              aria-label={text("إلى", "To")}
              value={to}
              onValue={(value) => {
                setTo(value);
                setPreset("custom");
              }}
            />
          </label>
          <button type="submit">{text("تطبيق الفترة", "Apply Period")}</button>
        </form>
      </div>
      {periodError && (
        <p className="callout error" role="alert">
          {periodError}
        </p>
      )}
      <State resource={resource}>
        {report && (
          <>
            <div className="collections-basis">
              <span>
                <CalendarDays size={15} />
                <strong>{periodLabel}</strong>
                <span>{text("حسب تاريخ الحضور", "By Arrival Date")}</span>
              </span>
              <span>
                {text("آخر تحديث: ", "Updated: ")}
                {date(report.asOf, lang)}
              </span>
            </div>
            <div className="collections-metrics">
              {[
                {
                  id: "net",
                  label: text("صافي المدفوع", "Net Paid"),
                  value: totals.netMinor,
                  icon: Wallet,
                  help: text("المدفوع − المسترد", "Paid − Refunded"),
                  tab: "all",
                  hero: true,
                },
                {
                  id: "visits",
                  label: text("إجمالي الزيارات", "Total Visits"),
                  value: totals.visitCount,
                  icon: Stethoscope,
                  help: text(
                    `${totals.patientCount} مريض · ${visits.filter((v) => v.status === "cancelled").length} ملغاة`,
                    `${totals.patientCount} patients · ${visits.filter((v) => v.status === "cancelled").length} cancelled`,
                  ),
                  tab: "all",
                  count: true,
                },
                {
                  id: "fee",
                  label: text("إجمالي قيمة الزيارات", "Total Visit Fees"),
                  value: totals.feeMinor,
                  icon: FileText,
                  help: text(
                    "السعر المسجل لكل زيارة",
                    "Recorded fee for each visit",
                  ),
                  tab: "all",
                },
                {
                  id: "paid",
                  label: text("المدفوع", "Paid"),
                  value: totals.paidMinor,
                  icon: CheckCircle2,
                  help: text(
                    `${totals.paidCount} زيارات بها مبالغ مدفوعة`,
                    `${totals.paidCount} visits with paid amounts`,
                  ),
                  tab: "paid",
                },
                {
                  id: "unpaid",
                  label: text("غير المدفوع", "Unpaid"),
                  value: totals.unpaidMinor,
                  icon: Clock3,
                  help: text(
                    `${totals.unpaidCount} زيارات تحتاج متابعة السداد`,
                    `${totals.unpaidCount} visits need payment`,
                  ),
                  tab: "unpaid",
                },
                {
                  id: "refunded",
                  label: text("المسترد", "Refunded"),
                  value: totals.refundedMinor,
                  icon: RotateCcw,
                  help: text(
                    `${totals.refundedCount} زيارات بها استرداد`,
                    `${totals.refundedCount} refunded visits`,
                  ),
                  tab: "refunds",
                },
              ].map((m) => (
                <button
                  key={m.id}
                  className={`collections-metric${m.hero ? " collections-metric-primary" : ""}`}
                  onClick={() => setTab(m.tab)}
                >
                  <span className="collections-metric-label">
                    {m.label}
                    <m.icon size={18} />
                  </span>
                  <strong data-testid={`collections-${m.id}`}>
                    {m.count ? m.value : money(m.value, lang)}
                  </strong>
                  <small>{m.help}</small>
                </button>
              ))}
            </div>
            <div className="collections-notes">
              <span>
                {text(
                  "المدفوعات حسب التسجيل في الاستقبال أو السجل المالي عند غياب حالة التسجيل.",
                  "Payment status follows reception registration, or the financial ledger when registration status is absent.",
                )}
              </span>
              {totals.unknownCount > 0 && (
                <span className="collections-data-note">
                  {text(
                    `${totals.unknownCount} زيارات لم يُسجّل سعرها؛ لا تدخل مبالغها في الإجمالي.`,
                    `${totals.unknownCount} visits have no recorded fee; their fees are excluded.`,
                  )}
                </span>
              )}
            </div>
            <div className="collections-overview">
              <div className="collections-panel">
                <div className="collections-panel-heading">
                  <h2>{text("الزيارات حسب النوع", "Visits by Type")}</h2>
                  <small>
                    {text(
                      "الأعداد والقيمة المالية في مكان واحد",
                      "Volume and financial value together",
                    )}
                  </small>
                </div>
                <div className="collections-table-scroll">
                  <table className="collections-types">
                    <thead>
                      <tr>
                        {[
                          text("نوع الزيارة", "Visit Type"),
                          text("العدد", "Count"),
                          text("القيمة", "Fees"),
                          text("المدفوع", "Paid"),
                          text("غير المدفوع", "Unpaid"),
                          text("الصافي", "Net"),
                        ].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {groups.map((g) => (
                        <tr key={g.id}>
                          <td>
                            <button
                              type="button"
                              className="collections-type-filter"
                              aria-pressed={filters.type === g.id}
                              onClick={() => setFilter("type", g.id)}
                            >
                              <Stethoscope size={15} aria-hidden="true" />
                              <bdi>{typeName(g.id)}</bdi>
                            </button>
                          </td>
                          <td>{g.rows.length}</td>
                          {[
                            "feeMinor",
                            "paidMinor",
                            "unpaidMinor",
                            "netMinor",
                          ].map((k) => (
                            <td key={k}>
                              {money(collectionSum(g.rows, k), lang)}
                            </td>
                          ))}
                        </tr>
                      ))}
                      {groups.length === 0 && (
                        <tr>
                          <td data-empty-state="true" colSpan={6}>
                            {emptyDataText(
                              ar,
                              hasFilters
                                ? "collectionVisitMatches"
                                : "collectionVisits",
                            )}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="collections-panel">
                <div className="collections-panel-heading">
                  <h2>{text("توزيع المدفوع حسب الطريقة", "Paid by Method")}</h2>
                </div>
                <div className="collections-methods">
                  {methods.map((m) => (
                    <div key={m.id} className="collections-method">
                      <div>
                        <span>{methodName(m.id)}</span>
                        <strong>{money(m.amount, lang)}</strong>
                      </div>
                      <div
                        className="collections-bar"
                        role="img"
                        aria-label={`${methodName(m.id)}: ${money(m.amount, lang)}`}
                      >
                        <span
                          style={{
                            width:
                              Math.min(
                                100,
                                totals.paidMinor
                                  ? (m.amount / totals.paidMinor) * 100
                                  : 0,
                              ) + "%",
                          }}
                        />
                      </div>
                    </div>
                  ))}
                  {methods.length === 0 && (
                    <p data-empty-state="true">
                      {emptyDataText(
                        ar,
                        hasFilters
                          ? "collectionPaymentMatches"
                          : "collectionPaymentsByMethod",
                      )}
                    </p>
                  )}
                </div>
                <div className="collections-panel-bottom">
                  <span>
                    {text(
                      "الإيصالات الفعلية والاستردادات حسب تاريخها",
                      "Dated receipts and executed refunds",
                    )}
                  </span>
                  <button className="link" onClick={() => setTab("movements")}>
                    {text("عرض حركة التحصيل", "View Movements")}
                  </button>
                </div>
              </div>
            </div>
            <div className="collections-panel collections-detail">
              <div className="collections-detail-heading">
                <div
                  className="collections-tabs"
                  role="tablist"
                  aria-label={text("تفاصيل التقرير", "Report Details")}
                >
                  {["all", "paid", "unpaid", "refunds", "movements"].map(
                    (value) => (
                      <button
                        role="tab"
                        key={value}
                        aria-selected={tab === value}
                        onClick={() => setTab(value)}
                      >
                        {tabLabel(value)}
                        <small>
                          {value === "all"
                            ? visits.length
                            : value === "paid"
                              ? totals.paidCount
                              : value === "unpaid"
                                ? totals.unpaidCount
                                : value === "refunds"
                                  ? refunds.length
                                  : movements.length}
                        </small>
                      </button>
                    ),
                  )}
                </div>
                <div className="collections-filters">
                  <label className="collections-search">
                    <Search size={15} />
                    <input
                      type="search"
                      aria-label={text("البحث في التقرير", "Search Report")}
                      placeholder={text(
                        "ابحث بالاسم أو رقم الملف",
                        "Patient Name or File Number",
                      )}
                      value={filters.search}
                      onChange={(e) => setFilter("search", e.target.value)}
                    />
                  </label>
                  <select
                    aria-label={text("نوع الزيارة", "Visit Type")}
                    value={filters.type}
                    onChange={(e) => setFilter("type", e.target.value)}
                  >
                    <option value="">
                      {text("كل أنواع الزيارات", "All Visit Types")}
                    </option>
                    {allTypes.map((id) => (
                      <option key={id} value={id}>
                        {typeName(id)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={text("حالة الزيارة", "Visit Status")}
                    value={filters.status}
                    onChange={(e) => setFilter("status", e.target.value)}
                  >
                    <option value="">
                      {text("كل الحالات", "All Statuses")}
                    </option>
                    {[
                      "waiting",
                      "in_room",
                      "post_consultation",
                      "cancelled",
                    ].map((id) => (
                      <option key={id} value={id}>
                        {statusName(id)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={text("طريقة الدفع", "Payment Method")}
                    value={filters.method}
                    onChange={(e) => setFilter("method", e.target.value)}
                  >
                    <option value="">
                      {text("كل طرق الدفع", "All Methods")}
                    </option>
                    {allMethods.map((id) => (
                      <option key={id} value={id}>
                        {methodName(id)}
                      </option>
                    ))}
                  </select>
                  {Object.values(filters).some(Boolean) && (
                    <button
                      onClick={() =>
                        setFilters({
                          search: "",
                          type: "",
                          status: "",
                          method: "",
                        })
                      }
                    >
                      {text("مسح الفلاتر", "Clear Filters")}
                    </button>
                  )}
                </div>
              </div>
              {tab === "movements" && (
                <div className="collections-movement-summary">
                  <span>
                    {text("إيصالات الفترة", "Period Receipts")}:{" "}
                    <strong>
                      {money(
                        collectionSum(
                          movements.filter((r) => r.amountMinor > 0),
                          "amountMinor",
                        ),
                        lang,
                      )}
                    </strong>
                  </span>
                  <span>
                    {text(
                      "استردادات الفترة المنفذة",
                      "Executed Period Refunds",
                    )}
                    :{" "}
                    <strong>
                      {money(
                        -collectionSum(
                          movements.filter((r) => r.amountMinor < 0),
                          "amountMinor",
                        ),
                        lang,
                      )}
                    </strong>
                  </span>
                  <span>
                    {text("صافي حركة الفترة", "Net Period Movements")}:{" "}
                    <strong>
                      {money(collectionSum(movements, "amountMinor"), lang)}
                    </strong>
                  </span>
                  <small>
                    {text(
                      "قد تشمل زيارات خارج الفترة أو دفعات مقدمة. استردادات الاستقبال المنفذة مشمولة، حتى عند عدم وجود إيصال تحصيل سابق.",
                      "May include visits outside the period or advance payments. Executed reception refunds are included even without a previous receipt.",
                    )}
                  </small>
                </div>
              )}
              <div className="collections-table-scroll">
                <table className="collections-detail-table">
                  <thead>
                    <tr>
                      {(tab === "refunds" || tab === "movements"
                        ? movementHeads
                        : [
                            ...visitHeads.filter(
                              (h) =>
                                h !== text("رقم الملف", "File Number") &&
                                h !== text("الحضور", "Arrival"),
                            ),
                            "",
                          ]
                      ).map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((r) =>
                      tab === "refunds" || tab === "movements" ? (
                        <tr
                          className={
                            tab === "refunds"
                              ? "collections-refund-row"
                              : "collections-movement-row"
                          }
                          key={r.id}
                        >
                          <td>{date(r.occurredAt, lang)}</td>
                          <td>
                            <PatientName>{r.patientName}</PatientName>
                            <small>{r.patientNumber}</small>
                          </td>
                          <td
                            className={
                              r.amountMinor < 0 ? "collections-refunded" : ""
                            }
                          >
                            {money(r.amountMinor, lang)}
                          </td>
                          <td>
                            {methodName(
                              r.paymentMethod || r.transferType || r.method,
                              r,
                            )}
                          </td>
                          <td>
                            {basisName(r.source)}
                            {r.kind && (
                              <small>
                                {r.kind === "receipt"
                                  ? text("إيصال", "Receipt")
                                  : text("استرداد", "Refund")}
                              </small>
                            )}
                          </td>
                          <td>{r.actorName || "—"}</td>
                          <td className="collections-reason">
                            {r.reason || r.reference || "—"}
                          </td>
                        </tr>
                      ) : (
                        <tr className="collections-visit-row" key={r.id}>
                          <td>
                            <PatientName>{r.patientName}</PatientName>
                            <small>
                              {text("ملف ", "File ")}
                              {r.patientNumber || "—"} ·{" "}
                              {date(r.arrivedAt, lang)}
                            </small>
                          </td>
                          <td>{typeName(r.visitType)}</td>
                          <td>
                            <span
                              className="collections-status"
                              data-status={r.status}
                            >
                              {statusName(r.status)}
                            </span>
                          </td>
                          <td>
                            {r.feeKnown
                              ? money(r.feeMinor, lang)
                              : text("غير مسجل", "Not Recorded")}
                          </td>
                          <td>{money(r.paidMinor, lang)}</td>
                          <td
                            className={
                              r.refundedMinor ? "collections-refunded" : ""
                            }
                          >
                            {r.refundedMinor
                              ? money(r.refundedMinor, lang)
                              : "—"}
                          </td>
                          <td
                            className={
                              r.unpaidMinor ? "collections-unpaid" : ""
                            }
                          >
                            {r.unpaidMinor ? money(r.unpaidMinor, lang) : "—"}
                          </td>
                          <td>{methodName(r.paymentMethod, r)}</td>
                          <td className="collections-row-action">
                            <button
                              type="button"
                              className="collections-view-details"
                              onClick={() => setSelected(r as CollectionVisit)}
                            >
                              <Eye size={16} aria-hidden="true" />
                              {text("التفاصيل", "Details")}
                            </button>
                          </td>
                        </tr>
                      ),
                    )}
                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={10}>
                          <p
                            data-empty-state="true"
                            className="collections-empty"
                          >
                            {emptyDataText(ar, detailEmptyContext)}
                          </p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="collections-pagination">
                <span>
                  {text(
                    `عرض ${rows.length ? (currentPage - 1) * 12 + 1 : 0}–${Math.min(currentPage * 12, rows.length)} من ${rows.length}`,
                    `Showing ${rows.length ? (currentPage - 1) * 12 + 1 : 0}–${Math.min(currentPage * 12, rows.length)} of ${rows.length}`,
                  )}
                </span>
                {pageCount > 1 && (
                  <ReceptionPagination
                    page={currentPage}
                    hasPrevious={currentPage > 1}
                    hasMore={currentPage < pageCount}
                    loading={false}
                    onPrevious={() => setPage((p) => p - 1)}
                    onNext={() => setPage((p) => p + 1)}
                  />
                )}
              </div>
            </div>
            <p className="collections-footnote">
              {text(
                "حالة السداد والأرصدة هي الحالة الحالية للزيارات ضمن الفترة، بما فيها الملغاة. الزيارة الملغاة لا تُحتسب دينًا جديدًا. الاسترداد مستقل عن غير المدفوع. الصافي لا يمثل الربح ولا يشمل المصروفات.",
                "Balances reflect the current state of visits in the period, including cancellations. Cancelled visits do not create new debt. Refunds are separate from unpaid fees. Net paid is not profit and excludes expenses.",
              )}
            </p>
          </>
        )}
      </State>
      {selected && ready && (
        <Modal
          title={text("تفاصيل الزيارة والتحصيل", "Visit and Payment Details")}
          subtitle={text(
            "بيانات الزيارة والمبالغ المحصلة والمستردة",
            "Visit details, collected and refunded amounts",
          )}
          closeLabel={text("إغلاق", "Close")}
          onClose={() => setSelected(null)}
          className="collections-modal"
        >
          <dl className="collections-identity">
            {[
              [text("رقم الملف", "File Number"), selected.patientNumber],
              [text("نوع الزيارة", "Visit Type"), typeName(selected.visitType)],
              [text("الحضور", "Arrival"), date(selected.arrivedAt, lang)],
              [text("الحالة", "Status"), statusName(selected.status)],
              [
                text("طريقة الدفع", "Payment Method"),
                methodName(selected.paymentMethod, selected),
              ],
              [
                text("مصدر حالة الدفع", "Payment Basis"),
                basisName(selected.paymentBasis),
              ],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v || "—"}</dd>
              </div>
            ))}
          </dl>
          <div className="collections-money-details">
            {[
              [
                text("قيمة الزيارة", "Visit Fee"),
                selected.feeKnown ? money(selected.feeMinor, lang) : "—",
              ],
              [text("المدفوع", "Paid"), money(selected.paidMinor, lang)],
              [
                text("المسترد", "Refunded"),
                money(selected.refundedMinor, lang),
              ],
              [
                text("غير المدفوع", "Unpaid"),
                money(selected.unpaidMinor, lang),
              ],
              [
                text("صافي المدفوع", "Net Paid"),
                money(selected.netMinor, lang),
              ],
            ].map(([k, v]) => (
              <div key={k}>
                <span>{k}</span>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <h3>{text("سجل الاستردادات", "Refund History")}</h3>
          {(report?.refunds || [])
            .filter((r) => r.scopeId === selected.scopeId)
            .map((r) => (
              <article className="collections-refund-detail" key={r.id}>
                <strong>{money(r.amountMinor, lang)}</strong>
                <span>
                  {date(r.occurredAt, lang)} · {r.actorName}
                </span>
                <p>{r.reason}</p>
              </article>
            ))}
          {!(report?.refunds || []).some(
            (r) => r.scopeId === selected.scopeId,
          ) && (
            <p data-empty-state="true">
              {emptyDataText(ar, "collectionVisitRefundHistory")}
            </p>
          )}
          <p className="collections-footnote">
            {text(
              "حالة الدفع بالاستقبال ليست إيصالًا ماليًا. راجع حركة التحصيل للاطلاع على الإيصالات والاستردادات المؤيدة بسجلات مالية.",
              "Reception payment status is not a receipt. View collection movements for dated receipts and executed refunds.",
            )}
          </p>
        </Modal>
      )}
    </section>
  );
}
