import { useState, type ComponentProps, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { Row } from "../shared/api";
import {
  AdministrationSelectionPrompt,
  AdministrationStatus,
  AdministrationToolbar,
} from "./administration-design";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { useListPage } from "../shared/list-page";
import { ReceptionPagination } from "../reception/reception-pagination";
import { toggleStateText } from "../shared/toggle-state-text";
import { Card, Rows, useApp } from "../shared/ui";

type RecordListProps = ComponentProps<typeof Rows> & {
  tableClassName?: string;
  listKey: string;
  filters: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
};

export function AdministrationRecordList({
  tableClassName,
  listKey,
  filters,
  actions,
  children,
  ...table
}: RecordListProps) {
  const selectedIndex = table.selectedId
    ? table.rows.findIndex((row) => row.id === table.selectedId)
    : -1;
  const pagination = useListPage(
    table.rows,
    listKey,
    table.selectedId && selectedIndex >= 0
      ? { id: table.selectedId, index: selectedIndex }
      : undefined,
  );
  return (
    <Card className="admin-record-list">
      <AdministrationToolbar>{filters}</AdministrationToolbar>
      {actions && <div className="admin-record-list-actions">{actions}</div>}
      <div className={tableClassName}>
        <Rows
          {...table}
          rows={pagination.rows}
          selectedId={table.selectedId ?? ""}
        />
      </div>
      {pagination.paginated && <ReceptionPagination {...pagination} />}
      {children}
    </Card>
  );
}

export function useAdministrationCatalogSearch(
  rows: Row[],
  searchFields = ["nameAr", "nameEn"],
) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const query = search.trim().toLocaleLowerCase();
  return {
    search,
    setSearch,
    status,
    setStatus,
    filtering: !!(query || status),
    rows: rows.filter(
      (item) =>
        (!status || String(!!item.enabled) === status) &&
        (!query ||
          searchFields.some((key) =>
            String(item[key] ?? "")
              .toLocaleLowerCase()
              .includes(query),
          )),
    ),
    listKey: JSON.stringify([query, status]),
    reset: () => {
      setSearch("");
      setStatus("");
    },
  };
}

export function AdministrationListSearch({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="search"
        placeholder={fieldPlaceholder(label, "search")}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.preventDefault();
        }}
        disabled={disabled}
      />
    </label>
  );
}

export function AdministrationEnabledFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { lang, t } = useApp();
  const ar = lang === "ar";
  return (
    <label className="field">
      <span>{t("status")}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{ar ? "الكل" : "All"}</option>
        <option value="true">{toggleStateText(ar, true)}</option>
        <option value="false">{toggleStateText(ar, false)}</option>
      </select>
    </label>
  );
}

export function AdministrationEnabledStatus({ enabled }: { enabled: boolean }) {
  const { lang } = useApp();
  return (
    <AdministrationStatus tone={enabled ? "success" : "neutral"}>
      {toggleStateText(lang === "ar", enabled)}
    </AdministrationStatus>
  );
}

export function AdministrationRecordPrompt({
  heading,
  title,
  icon,
  children,
}: {
  heading: string;
  title: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <Card title={heading}>
      <AdministrationSelectionPrompt title={title} icon={icon}>
        {children}
      </AdministrationSelectionPrompt>
    </Card>
  );
}
