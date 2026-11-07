import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
  Search,
  SearchX,
  ChartNoAxesColumn,
} from "lucide-react";
import type { Row } from "./api";
import { reportNumber, reportSearchText } from "./report-model";
import { ReportSection } from "./report-components";

export type ReportColumn = {
  key: string;
  title: string;
  numeric?: boolean;
  value?: (row: Row) => unknown;
  searchValue?: (row: Row) => unknown;
  render?: (row: Row) => ReactNode;
};

export function ReportTable({
  title,
  rows,
  columns,
  ar,
  defaultSort,
  description,
}: {
  title: string;
  rows: Row[];
  columns: ReportColumn[];
  ar: boolean;
  defaultSort?: string;
  description?: string;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState({
    key: defaultSort || columns[0].key,
    descending: !!defaultSort,
  });
  useEffect(() => setPage(0), [query, rows, sort.key, sort.descending]);
  const value = (row: Row, column: ReportColumn) =>
    column.value ? column.value(row) : row[column.key];
  const filtered = rows.filter((row) =>
    columns.some((column) =>
      reportSearchText(
        `${String(value(row, column) ?? "")} ${String(column.searchValue?.(row) ?? "")}`,
      ).includes(reportSearchText(query)),
    ),
  );
  const column = columns.find((item) => item.key === sort.key) || columns[0];
  const collator = new Intl.Collator(ar ? "ar" : "en", {
    numeric: true,
    sensitivity: "base",
  });
  filtered.sort((a, b) => {
    const av = value(a, column),
      bv = value(b, column);
    const result = column.numeric
      ? Number(av ?? 0) - Number(bv ?? 0)
      : collator.compare(String(av ?? ""), String(bv ?? ""));
    return sort.descending ? -result : result;
  });
  const last = Math.max(0, Math.ceil(filtered.length / 10) - 1),
    current = Math.min(page, last);
  const visible = filtered.slice(current * 10, current * 10 + 10);
  return (
    <ReportSection
      title={title}
      description={description}
      className="report-table-section"
    >
      <div className="report-table-tools">
        <label className="report-search">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            aria-label={
              ar ? "البحث في " + title : "Search " + title.toLowerCase()
            }
            placeholder={ar ? "بحث في النتائج" : "Search results"}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <span className="muted" role="status">
          {reportNumber(filtered.length, ar)} {ar ? "نتيجة" : "results"}
        </span>
      </div>
      {!visible.length ? (
        <div className="report-empty" data-empty-state="true">
          {query ? (
            <SearchX size={28} aria-hidden="true" />
          ) : (
            <ChartNoAxesColumn size={28} aria-hidden="true" />
          )}
          <p>
            {query
              ? ar
                ? "لا توجد نتائج مطابقة للبحث."
                : "No matching results."
              : ar
                ? "لا توجد بيانات لهذه الفترة."
                : "No data for this period."}
          </p>
          {query && (
            <button type="button" onClick={() => setQuery("")}>
              {ar ? "مسح البحث" : "Clear search"}
            </button>
          )}
        </div>
      ) : (
        <div className="report-table-scroll">
          <table aria-label={title}>
            <thead>
              <tr>
                {columns.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={
                      sort.key === column.key
                        ? sort.descending
                          ? "descending"
                          : "ascending"
                        : undefined
                    }
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSort({
                          key: column.key,
                          descending:
                            sort.key === column.key
                              ? !sort.descending
                              : !!column.numeric,
                        })
                      }
                    >
                      {column.title}
                      {sort.key === column.key ? (
                        sort.descending ? (
                          <ArrowDown size={14} aria-hidden="true" />
                        ) : (
                          <ArrowUp size={14} aria-hidden="true" />
                        )
                      ) : (
                        <ChevronsUpDown size={14} aria-hidden="true" />
                      )}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row, index) => (
                <tr key={index}>
                  {columns.map((column) => (
                    <td key={column.key} data-label={column.title}>
                      {column.render
                        ? column.render(row)
                        : column.numeric
                          ? reportNumber(value(row, column), ar, 1)
                          : String(value(row, column) ?? "—")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {filtered.length > 10 && (
        <nav
          className="report-pagination"
          aria-label={ar ? "صفحات " + title : title + " pages"}
        >
          <button
            type="button"
            disabled={!current}
            onClick={() => setPage(current - 1)}
          >
            {ar ? "السابق" : "Previous"}
          </button>
          <span>
            <bdi>
              {current * 10 + 1}–{Math.min((current + 1) * 10, filtered.length)}
            </bdi>{" "}
            {ar ? "من" : "of"} {reportNumber(filtered.length, ar)}
          </span>
          <button
            type="button"
            disabled={current === last}
            onClick={() => setPage(current + 1)}
          >
            {ar ? "التالي" : "Next"}
          </button>
        </nav>
      )}
    </ReportSection>
  );
}
