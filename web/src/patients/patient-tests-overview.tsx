import { useState } from "react";
import { Search } from "lucide-react";
import { type Row } from "../shared/api";
import { emptyValueProps } from "../shared/empty-value";
import { Badge, State, useApp, useResource } from "../shared/ui";
import { hasPermission } from "../workspaces/workspace-model";
import { ClinicalDetailsModal } from "../clinical/clinical-details-modal";
import { GuardianReportedTestResult } from "../clinical/clinical-test-order";
import { Attachments } from "../messages/communication";
import { ResultAttachment } from "../investigations/result-attachment";
import { investigationCategoryLabel } from "../investigations/investigation-categories";
import { fileDate } from "./patient-file-date";
import { ReceptionPagination } from "../reception/reception-pagination";
import {
  filterPatientTests,
  patientTestPeriodLabel,
  patientTestPeriods,
  patientTestPeriodStart,
  patientTests,
  patientTestStatusLabel,
  type PatientTest,
  type PatientTestFilters,
  type PatientTestPeriod,
  type PatientTestStatus,
} from "./patient-tests-model";
import "./patient-tests-overview.css";

type Filter = "all" | "requested" | "external";

const pageSize = 10;

/** Every test of the patient in one table, each result readable in full. */
export function PatientTestsOverview({ patientId }: { patientId: string }) {
  const { actor, lang } = useApp(),
    ar = lang === "ar";
  const can = (permission: string) => hasPermission(actor, permission);
  const query = "?patientId=" + encodeURIComponent(patientId);
  const orders = useResource<Row[]>(
    ["clinical.read", "clinical.write", "results.capture"].some(can)
      ? "/staff/test-orders" + query
      : null,
    "all",
  );
  const external = useResource<Row[]>(
    ["clinical.read", "results.capture"].some(can)
      ? "/staff/external-results" + query
      : null,
    "all",
  );
  // The clinic's day, so "last month" agrees with the rest of the clinic.
  const catalog = useResource<Row>("/staff/clinical-master-data");
  const today = String(
    catalog.data?.today || new Date().toISOString().slice(0, 10),
  );
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<PatientTestPeriod>("all");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState<"all" | PatientTestStatus>("all");
  const [open, setOpen] = useState<PatientTest | null>(null);
  const [page, setPage] = useState(1);
  const tests = patientTests(orders.data || [], external.data || []);
  const counts = {
    all: tests.length,
    requested: tests.filter((test) => test.source === "requested").length,
    external: tests.filter((test) => test.source === "external").length,
  };
  const filters: PatientTestFilters = {
    source: filter,
    from: patientTestPeriodStart(period, today),
    category,
    status,
    search,
  };
  const matching = filterPatientTests(tests, filters);
  // Only the categories this patient has, laboratory and imaging first.
  const categories = [...new Set(tests.map((test) => test.category))].sort(
    (a, b) =>
      categoryOrder(a) - categoryOrder(b) ||
      investigationCategoryLabel(a, ar).localeCompare(
        investigationCategoryLabel(b, ar),
      ),
  );
  const statuses: PatientTestStatus[] = ["saved", "awaiting", "guardian"];
  const select = <T extends string>(
    label: string,
    value: T,
    onValue: (value: T) => void,
    options: [T, string][],
  ) => (
    <label className="patient-tests-select">
      <span className="visually-hidden">{label}</span>
      <select
        value={value}
        aria-label={label}
        data-active={value !== "all" || undefined}
        onChange={(event) => {
          onValue(event.currentTarget.value as T);
          setPage(1);
        }}
      >
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  const pages = Math.max(1, Math.ceil(matching.length / pageSize));
  // A narrower filter can leave fewer pages than the one being read.
  const current = Math.min(page, pages);
  const shown = matching.slice((current - 1) * pageSize, current * pageSize);
  const loading = (resource: typeof orders) => ({
    ...resource,
    loading:
      resource.loading ||
      (!resource.error && (resource.hasMore || resource.loadingMore)),
    hasMore: false,
  });
  const sources: [Filter, string][] = [
    ["all", ar ? "الكل" : "All"],
    ["requested", ar ? "مطلوبة" : "Requested"],
    ["external", ar ? "خارجية" : "External"],
  ];
  const sourceLabel = (test: PatientTest) =>
    test.source === "requested"
      ? ar
        ? "مطلوب"
        : "Requested"
      : ar
        ? "خارجي"
        : "External";
  return (
    <div className="patient-tests">
      <div className="patient-tests-toolbar">
        <div
          className="patient-tests-filters"
          role="group"
          aria-label={ar ? "نوع الفحوصات" : "Test Type"}
        >
          {sources.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => {
                setFilter(key);
                setPage(1);
              }}
            >
              {label}
              <span className="patient-tests-count">{counts[key]}</span>
            </button>
          ))}
        </div>
        <div
          className="patient-tests-query"
          role="group"
          aria-label={ar ? "تصفية الفحوصات" : "Filter Tests"}
        >
          <label className="patient-tests-search">
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.currentTarget.value);
                setPage(1);
              }}
              placeholder={
                ar ? "ابحث باسم الفحص أو النتيجة" : "Search by test or result"
              }
              aria-label={ar ? "بحث في الفحوصات" : "Search Tests"}
            />
          </label>
          {select(
            ar ? "التاريخ" : "Date",
            period,
            setPeriod,
            patientTestPeriods.map((key) => [
              key,
              patientTestPeriodLabel(key, ar),
            ]),
          )}
          {select(ar ? "الفئة" : "Category", category, setCategory, [
            ["all", ar ? "كل الفئات" : "All Categories"],
            ...categories.map((key): [string, string] => [
              key,
              investigationCategoryLabel(key, ar),
            ]),
          ])}
          {select(ar ? "الحالة" : "Status", status, setStatus, [
            ["all", ar ? "كل الحالات" : "All Statuses"],
            ...statuses.map((key): ["all" | PatientTestStatus, string] => [
              key,
              patientTestStatusLabel(key, ar),
            ]),
          ])}
        </div>
      </div>
      <State resource={loading(orders)}>{null}</State>
      <State resource={loading(external)}>{null}</State>
      {!orders.loading && !external.loading && !shown.length ? (
        <p className="patient-tests-empty" data-empty-state="true">
          {tests.length
            ? ar
              ? "لا توجد فحوصات مطابقة."
              : "No matching tests."
            : ar
              ? "لا توجد فحوصات مسجلة للمريض."
              : "No tests have been recorded for this patient."}
        </p>
      ) : (
        !!shown.length && (
          <div
            className="patient-tests-table"
            // Has its own narrow card layout (labels from data-label).
            data-touch-table="keep"
            role="region"
            aria-label={ar ? "جدول الفحوصات" : "Tests Table"}
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th>{ar ? "التاريخ" : "Date"}</th>
                  <th>{ar ? "الفحص" : "Test"}</th>
                  <th>{ar ? "النوع" : "Type"}</th>
                  <th>{ar ? "الحالة" : "Status"}</th>
                  <th>
                    <span className="visually-hidden">
                      {ar ? "الإجراءات" : "Actions"}
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((test) => (
                  <tr
                    key={test.id}
                    data-test-id={test.id}
                    data-status={test.status}
                  >
                    <td data-label={ar ? "التاريخ" : "Date"}>
                      <bdi dir="ltr">{fileDate(test.date, lang)}</bdi>
                    </td>
                    <td data-label={ar ? "الفحص" : "Test"}>
                      {/* The table's side; <bdi> keeps a Latin or numeric
                          name reading in its own direction. */}
                      <strong>
                        <bdi>{test.name || "—"}</bdi>
                      </strong>
                      <small>
                        {investigationCategoryLabel(test.category, ar)}
                      </small>
                    </td>
                    <td data-label={ar ? "النوع" : "Type"}>
                      {sourceLabel(test)}
                    </td>
                    <td data-label={ar ? "الحالة" : "Status"}>
                      <Badge
                        status={
                          test.status === "saved"
                            ? "completed"
                            : test.status === "guardian"
                              ? "guardian"
                              : "pending"
                        }
                      >
                        {patientTestStatusLabel(test.status, ar)}
                      </Badge>
                    </td>
                    <td className="patient-tests-action">
                      {/* Awaiting: no result and nothing from the guardian,
                          so there is nothing to open. */}
                      {test.status !== "awaiting" && (
                        <button
                          type="button"
                          className="clinical-summary-view"
                          onClick={() => setOpen(test)}
                          aria-label={
                            (ar ? "عرض تفاصيل " : "View details of ") +
                            (test.name || "—")
                          }
                        >
                          {ar ? "عرض" : "View"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      {pages > 1 && (
        <ReceptionPagination
          page={current}
          hasMore={current < pages}
          onPrevious={() => setPage(current - 1)}
          onNext={() => setPage(current + 1)}
        />
      )}
      {open && (
        <PatientTestDetails
          test={open}
          patientId={patientId}
          sourceLabel={sourceLabel(open)}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function PatientTestDetails({
  test,
  patientId,
  sourceLabel,
  onClose,
}: {
  test: PatientTest;
  patientId: string;
  sourceLabel: string;
  onClose: () => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const row = test.row;
  const requested = test.source === "requested";
  const fields: [string, string][] = [
    [ar ? "النوع" : "Type", sourceLabel],
    [ar ? "الفئة" : "Category", investigationCategoryLabel(test.category, ar)],
    [
      requested
        ? ar
          ? "تاريخ الطلب"
          : "Requested On"
        : ar
          ? "تاريخ الفحص"
          : "Test Date",
      fileDate(test.date, lang),
    ],
    ...(requested
      ? ([
          [ar ? "ملاحظات الطبيب" : "Doctor's Notes", text(row.instructions)],
        ] as [string, string][])
      : ([[ar ? "جهة الفحص" : "Provider", text(row.provider)]] as [
          string,
          string,
        ][])),
    [ar ? "الحالة" : "Status", patientTestStatusLabel(test.status, ar)],
  ];
  const savedResult = test.status === "saved" ? test.result : "";
  return (
    <ClinicalDetailsModal
      title={test.name || "—"}
      subtitle={`${sourceLabel} · ${fileDate(test.date, lang)}`}
      closeLabel={ar ? "إغلاق" : "Close"}
      className="patient-test-dialog"
      onClose={onClose}
    >
      <dl className="patient-test-fields">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd {...emptyValueProps(value, lang)}>
              <bdi>{value || "—"}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      {test.status === "saved" && (
        <section className="patient-test-result">
          <h3>{ar ? "النتيجة" : "Result"}</h3>
          <p
            dir="auto"
            className="preserve-lines"
            {...emptyValueProps(savedResult, lang)}
          >
            {savedResult || "—"}
          </p>
        </section>
      )}
      {requested && test.status !== "saved" && (
        // The status already says the guardian sent it.
        <GuardianReportedTestResult
          order={row}
          label={ar ? "النتيجة" : "Result"}
        />
      )}
      {requested && test.status === "awaiting" && (
        <p className="muted">
          {ar
            ? "لم تُسجل نتيجة لهذا الفحص بعد."
            : "No result has been recorded for this test yet."}
        </p>
      )}
      {requested ? (
        <Attachments
          patientId={row.patientId || patientId}
          testOrderId={row.id}
          readOnly
          hideWhenEmpty
        />
      ) : (
        !!row.attachmentIds?.length && (
          <section className="patient-test-files">
            <h3>{ar ? "تقرير النتيجة" : "Result Report"}</h3>
            <ul>
              {row.attachmentIds.map((file: string, index: number) => (
                <li key={file}>
                  <ResultAttachment
                    path={`/staff/attachments/${encodeURIComponent(file)}`}
                    label={
                      (ar ? "المستند الأصلي" : "Original Document") +
                      (row.attachmentIds.length > 1 ? ` ${index + 1}` : "")
                    }
                    filename={"PraxisRX-result-" + file}
                  />
                </li>
              ))}
            </ul>
          </section>
        )
      )}
    </ClinicalDetailsModal>
  );
}

const text = (value: unknown) => String(value ?? "").trim();

const categoryOrder = (category: string) =>
  category === "laboratory"
    ? 0
    : category === "imaging"
      ? 1
      : category === "other"
        ? 3
        : 2;
