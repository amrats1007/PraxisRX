import {
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { ActionButton } from "./action-button";
import {
  AdministrationDisclosureActions,
  AdministrationEditorLayout,
  AdministrationStatus,
  AdministrationToolbar,
} from "./administration-design";
import { AdministrationListSearch } from "./administration-record-list";
import { api, ApiError, list, type Row } from "./api";
import {
  useApplicationMutation,
  useApplicationOperation,
} from "./application-access";
import {
  diagnosisDuplicates,
  diagnosisMatchesStatus,
  diagnosisNeedsEnglishName,
  disabledDiagnosisParent,
  type DiagnosisStatusFilter,
} from "./diagnosis-catalog-model";
import {
  diagnosisName,
  diagnosisOptionLabel,
  diagnosisTree,
} from "./diagnosis-tree";
import { fieldPlaceholder } from "./field-placeholder";
import { useListPage } from "./list-page";
import Modal from "./modal";
import { operationErrorMessage } from "./operation-errors";
import { ReceptionPagination } from "./reception-pagination";
import { RequiredMark } from "./required-mark";
import { ToggleState } from "./toggle-state";
import { toggleStateText } from "./toggle-state-text";
import { Card, Empty, Rows, useApp } from "./ui";
import "./diagnosis-catalog-settings.css";

type CatalogSnapshot = { value: Row; version: number };
type DiagnosisDialog = {
  mode: "create" | "edit" | "delete";
  item: Row;
  version: number;
};

export function DiagnosisCatalogSettings({
  values,
  refreshing,
  readError,
  reload,
}: {
  values: Row;
  refreshing: boolean;
  readError: string;
  reload: () => void;
}) {
  const { lang, online, changed, notify, t } = useApp();
  const ar = lang === "ar";
  const writable = useApplicationMutation();
  const canAdd = useApplicationOperation("settings.create");
  const canEdit = useApplicationOperation("settings.manage");
  const canDelete = useApplicationOperation("settings.delete");
  const incoming = {
    value: values.clinicalMasterData || {},
    version: values._versions?.clinicalMasterData ?? 0,
  };
  const [confirmed, setConfirmed] = useState<CatalogSnapshot | null>(null);
  const snapshot =
    confirmed && confirmed.version >= incoming.version ? confirmed : incoming;
  const diagnoses = snapshot.value.diagnoses as Row[] | undefined;
  const items = useMemo(() => list(diagnoses), [diagnoses]);
  const entries = useMemo(() => diagnosisTree(items), [items]);
  const byId = useMemo(
    () => new Map(entries.map((entry) => [entry.item.id, entry])),
    [entries],
  );
  const duplicates = useMemo(() => diagnosisDuplicates(items), [items]);
  const [branchId, setBranchId] = useState("");
  const [focusedId, setFocusedId] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<DiagnosisStatusFilter>("all");
  const [dialog, setDialog] = useState<DiagnosisDialog | null>(null);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const blocked = busy || !online || !writable || refreshing || !!readError;
  const stale = !!dialog && (conflict || dialog.version !== snapshot.version);
  const maySave =
    dialog?.mode === "create"
      ? canAdd
      : dialog?.mode === "edit"
        ? canEdit
        : canDelete;
  const branch = byId.get(branchId);
  const query = search.trim().toLocaleLowerCase();
  const filtering = !!query || status !== "all";
  const name = (item: Row) =>
    diagnosisName(item, ar) || (ar ? "تشخيص" : "Diagnosis");
  const allLabel = ar ? "كل التشخيصات" : "All Diagnoses";
  const addLabel = ar ? "إضافة تشخيص" : "Add Diagnosis";
  const breadcrumb = [
    { id: "", label: allLabel },
    ...(branch
      ? [...branch.ancestors, branch.item.id].map((id) => ({
          id,
          label: name(byId.get(id)!.item),
        }))
      : []),
  ];
  const fields = [
    ["nameAr", ar ? "الاسم بالعربية" : "Arabic Name", "rtl", true],
    ["nameEn", ar ? "الاسم بالإنجليزية" : "English Name", "ltr", true],
    ["code", ar ? "الرمز الاختياري" : "Optional Code", "ltr", false],
    ["category", ar ? "التصنيف الاختياري" : "Optional Category", "auto", false],
  ] as const;
  const statuses: [DiagnosisStatusFilter, string][] = [
    ["all", ar ? "كل البنود" : "All Entries"],
    ["enabled", ar ? "الفعّالة" : "Enabled"],
    ["disabled", ar ? "غير الفعّالة" : "Disabled"],
    ["incomplete", ar ? "تحتاج اسمًا بالإنجليزية" : "Needs English name"],
    ["uncoded", ar ? "بدون رمز" : "Without Code"],
    ["duplicates", ar ? "المكررة" : "Duplicates"],
  ];
  const matchingIds = new Set(
    entries
      .filter(
        ({ item }) =>
          !item.nameAr?.trim() ||
          !item.nameEn?.trim() ||
          (diagnosisMatchesStatus(item, status, duplicates) &&
            [item.nameAr, item.nameEn, item.code, item.category].some((value) =>
              String(value || "")
                .toLocaleLowerCase()
                .includes(query),
            )),
      )
      .flatMap(({ item, ancestors }) => [item.id, ...ancestors]),
  );
  const parents = entries.filter(({ childCount }) => childCount > 0);
  const rows = entries.filter(
    ({ item, ancestors }) =>
      matchingIds.has(item.id) &&
      (!branch || item.id === branchId || ancestors.includes(branchId)),
  );
  const focusIndex = rows.findIndex(({ item }) => item.id === focusedId);
  const pagination = useListPage(
    rows,
    JSON.stringify([branch?.item.id, query, status]),
    focusIndex >= 0 ? { id: focusedId, index: focusIndex } : undefined,
  );

  function selectBranch(id: string) {
    setBranchId(id);
    setFocusedId("");
    setSearch("");
    setStatus("all");
    const entry = byId.get(id);
    if (entry) {
      setCollapsed((current) => {
        const next = new Set(current);
        for (const ancestor of [...entry.ancestors, id]) next.delete(ancestor);
        return next.size === current.size ? current : next;
      });
    }
  }

  function openDialog(mode: DiagnosisDialog["mode"], item: Row) {
    setError("");
    setConflict(false);
    setDialog({ mode, item, version: snapshot.version });
  }

  function closeDialog() {
    if (!submitting.current) setDialog(null);
  }

  function updateDraft(key: string, value: string | boolean | undefined) {
    setError("");
    setDialog(
      (current) =>
        current && { ...current, item: { ...current.item, [key]: value } },
    );
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!dialog || stale || blocked || !maySave || submitting.current) return;
    const { mode, item } = dialog;
    const nameAr = String(item.nameAr ?? "").trim();
    const nameEn = String(item.nameEn ?? "").trim();
    if (mode !== "delete" && (!nameAr || !nameEn)) {
      setError(
        ar
          ? "أدخل اسم التشخيص بالعربية والإنجليزية."
          : "Enter the diagnosis name in Arabic and English.",
      );
      return;
    }
    let next: Row[];
    if (mode === "delete") {
      // Promote direct children. Their own descendants keep their existing parent.
      next = items
        .filter(({ id }) => id !== item.id)
        .map((entry) =>
          entry.parentId === item.id
            ? { ...entry, parentId: item.parentId || undefined }
            : entry,
        );
    } else {
      const updated = { ...item, nameAr, nameEn };
      const original = byId.get(item.id)?.item;
      next =
        original && (original.parentId || "") === (item.parentId || "")
          ? items.map((entry) => (entry.id === item.id ? updated : entry))
          : [...items.filter(({ id }) => id !== item.id), updated];
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = await api<CatalogSnapshot>(
        "/staff/settings/clinicalMasterData",
        "PUT",
        {
          version: snapshot.version,
          value: { ...snapshot.value, diagnoses: next },
        },
      );
      if (
        !saved ||
        (saved.version !== snapshot.version + 1 &&
          !(mode === "edit" && saved.version === snapshot.version)) ||
        !Array.isArray(saved.value?.diagnoses)
      ) {
        setConflict(true);
        reload();
        return;
      }
      setConfirmed(saved);
      setDialog(null);
      if (mode === "create") {
        selectBranch(item.parentId || "");
        setFocusedId(item.id);
      } else if (mode === "delete" && branchId === item.id) {
        selectBranch(item.parentId || "");
      }
      notify(t("success"));
      changed();
    } catch (failure) {
      setError(operationErrorMessage(failure));
      if (
        failure instanceof ApiError &&
        (failure.httpStatus === 409 || failure.code === "conflict")
      ) {
        setConflict(true);
        reload();
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="diagnosis-catalog-settings">
      {readError && (
        <div role="alert" className="callout">
          <p>{readError}</p>
          <button type="button" disabled={refreshing} onClick={reload}>
            {ar ? "إعادة المحاولة" : "Retry"}
          </button>
        </div>
      )}
      <AdministrationEditorLayout
        compact
        navigation={
          <Card className="diagnosis-catalog-sidebar">
            <AdministrationToolbar>
              <AdministrationListSearch
                label={ar ? "البحث في القائمة" : "Search Catalog"}
                value={search}
                onChange={setSearch}
              />
              <label className="field">
                <span>{ar ? "عرض البنود" : "Show Entries"}</span>
                <select
                  value={status}
                  onChange={(event) =>
                    setStatus(event.target.value as DiagnosisStatusFilter)
                  }
                >
                  {statuses.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </AdministrationToolbar>
            <nav aria-label={ar ? "مستويات التشخيصات" : "Diagnosis Levels"}>
              {parents.length > 0 && (
                <AdministrationDisclosureActions
                  ar={ar}
                  expandDisabled={
                    filtering ||
                    !parents.some(({ item }) => collapsed.has(item.id))
                  }
                  collapseDisabled={
                    filtering ||
                    parents.every(({ item }) => collapsed.has(item.id))
                  }
                  onExpand={() => setCollapsed(new Set())}
                  onCollapse={() =>
                    setCollapsed(new Set(parents.map(({ item }) => item.id)))
                  }
                />
              )}
              <ul className="diagnosis-catalog-levels">
                {entries
                  .filter(
                    ({ item, ancestors }) =>
                      matchingIds.has(item.id) &&
                      (filtering || !ancestors.some((id) => collapsed.has(id))),
                  )
                  .map(({ item, depth, number, childCount }) => {
                    const expanded = filtering || !collapsed.has(item.id);
                    const selected = item.id === branchId;
                    const code = String(item.code ?? "").trim();
                    return (
                      <li
                        key={item.id}
                        data-depth={depth}
                        data-selected={selected}
                        style={
                          {
                            "--diagnosis-depth": Math.min(depth, 6),
                          } as CSSProperties
                        }
                      >
                        {childCount > 0 ? (
                          <button
                            type="button"
                            className="diagnosis-branch-toggle"
                            aria-expanded={expanded}
                            disabled={filtering}
                            aria-label={
                              ar
                                ? `${expanded ? "إخفاء" : "عرض"} فروع ${name(item)}`
                                : `${expanded ? "Hide" : "Show"} branches of ${name(item)}`
                            }
                            onClick={() =>
                              setCollapsed((current) => {
                                const next = new Set(current);
                                if (!next.delete(item.id)) next.add(item.id);
                                return next;
                              })
                            }
                          >
                            <ChevronDown size={16} aria-hidden="true" />
                          </button>
                        ) : (
                          <span
                            className="diagnosis-branch-leaf"
                            aria-hidden="true"
                          />
                        )}
                        <button
                          type="button"
                          className="diagnosis-branch-select"
                          aria-pressed={selected}
                          aria-label={[`${number}.`, code, name(item)]
                            .filter(Boolean)
                            .join(" ")}
                          onClick={() => selectBranch(item.id)}
                        >
                          <span className="diagnosis-branch-label">
                            <bdi>{number}.</bdi>
                            {" · "}
                            {code && (
                              <>
                                <bdi>{code}</bdi>
                                {" · "}
                              </>
                            )}
                            <bdi>{name(item)}</bdi>
                          </span>
                          {childCount > 0 && (
                            <span
                              className="diagnosis-branch-count"
                              aria-hidden="true"
                            >
                              {childCount}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
              </ul>
            </nav>
          </Card>
        }
      >
        <Card className="diagnosis-catalog-results">
          <header className="card-title">
            <nav
              className="diagnosis-catalog-breadcrumb"
              aria-label={ar ? "مسار التشخيص" : "Diagnosis Breadcrumb"}
            >
              <ol>
                {breadcrumb.map(({ id, label }, index) => (
                  <li key={id}>
                    {index > 0 && <ChevronRight size={16} aria-hidden="true" />}
                    {index === breadcrumb.length - 1 ? (
                      <h2 aria-current="page" dir="auto">
                        {label}
                      </h2>
                    ) : (
                      <button type="button" onClick={() => selectBranch(id)}>
                        <bdi>{label}</bdi>
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            </nav>
            {canAdd && (
              <button
                type="button"
                className="primary diagnosis-catalog-add"
                disabled={blocked}
                onClick={() =>
                  openDialog("create", {
                    id: crypto.randomUUID(),
                    nameAr: "",
                    nameEn: "",
                    enabled: true,
                    ...(branch ? { parentId: branch.item.id } : {}),
                  })
                }
              >
                <Plus size={18} aria-hidden="true" />
                {addLabel}
              </button>
            )}
          </header>
          {rows.length ? (
            <Rows
              rows={pagination.rows.map((entry) => ({
                ...entry,
                id: entry.item.id,
              }))}
              scrollLabel={ar ? "جدول التشخيصات" : "Diagnoses Table"}
              emptyContext="diagnosisCatalog"
              columns={[
                {
                  key: "name",
                  title: ar ? "التشخيص" : "Diagnosis",
                  render: ({ item, number }) => {
                    const parent = disabledDiagnosisParent(item, items);
                    const otherName = ar ? item.nameEn : item.nameAr;
                    const duplicateNames = [
                      ...(duplicates.get(item.id) || []),
                    ].map((id) => name(byId.get(id)!.item));
                    return (
                      <div className="admin-record-name">
                        <strong>
                          <bdi>{number}.</bdi> <bdi>{name(item)}</bdi>
                        </strong>
                        {otherName && otherName !== name(item) && (
                          <small dir="auto">{otherName}</small>
                        )}
                        {!!item.nameAr?.trim() &&
                          diagnosisNeedsEnglishName(item) && (
                            <small>
                              {ar
                                ? "يحتاج اسمًا بالإنجليزية"
                                : "Needs English name"}
                            </small>
                          )}
                        {duplicateNames.length > 0 && (
                          <small>
                            {ar
                              ? "الاسم أو الرمز مستخدم أيضًا في: "
                              : "Name or Code Also Used by: "}
                            {duplicateNames.join(ar ? "، " : ", ")}
                          </small>
                        )}
                        {parent && item.enabled && (
                          <small>
                            {ar
                              ? `يظهر للأطباء كتشخيص رئيسي لأن «${name(parent)}» غير فعّال.`
                              : `“${name(parent)}” is disabled, so clinicians see this entry as a main diagnosis.`}
                          </small>
                        )}
                      </div>
                    );
                  },
                },
                {
                  key: "code",
                  title: ar ? "الرمز" : "Code",
                  render: ({ item }) => <bdi>{item.code || "—"}</bdi>,
                },
                {
                  key: "category",
                  title: ar ? "التصنيف" : "Category",
                  render: ({ item }) => <bdi>{item.category || "—"}</bdi>,
                },
                {
                  key: "status",
                  title: t("status"),
                  render: ({ item }) => (
                    <AdministrationStatus
                      tone={item.enabled ? "success" : "neutral"}
                    >
                      {toggleStateText(ar, !!item.enabled)}
                    </AdministrationStatus>
                  ),
                },
                ...(canEdit || canDelete
                  ? [
                      {
                        key: "actions",
                        title: ar ? "الإجراءات" : "Actions",
                        render: ({ item }: Row) => (
                          <div className="diagnosis-catalog-row-actions">
                            {canEdit && (
                              <ActionButton
                                action="edit"
                                type="button"
                                iconOnly
                                disabled={blocked}
                                aria-label={
                                  ar
                                    ? `تعديل ${name(item)}`
                                    : `Edit ${name(item)}`
                                }
                                onClick={() => openDialog("edit", item)}
                              />
                            )}
                            {canDelete && (
                              <ActionButton
                                action="delete"
                                type="button"
                                iconOnly
                                disabled={blocked}
                                aria-label={
                                  ar
                                    ? `حذف ${name(item)}`
                                    : `Remove ${name(item)}`
                                }
                                onClick={() => openDialog("delete", item)}
                              />
                            )}
                          </div>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          ) : (
            <Empty
              context={
                items.length ? "diagnosisCatalogSearch" : "diagnosisCatalog"
              }
            />
          )}
          {pagination.paginated && <ReceptionPagination {...pagination} />}
        </Card>
      </AdministrationEditorLayout>
      {dialog && (
        <Modal
          title={
            dialog.mode === "create"
              ? addLabel
              : dialog.mode === "edit"
                ? ar
                  ? "تعديل التشخيص"
                  : "Edit Diagnosis"
                : ar
                  ? "حذف التشخيص"
                  : "Remove Diagnosis"
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={closeDialog}
        >
          <form className="form-grid diagnosis-catalog-form" onSubmit={save}>
            {stale && (
              <p role="alert" className="wide callout">
                {ar
                  ? "لم يتم تأكيد النسخة الحالية للدليل. أغلق النافذة وافتحها من جديد قبل الحفظ."
                  : "The current catalog version could not be confirmed. Close and reopen this dialog before saving."}
              </p>
            )}
            {error && (
              <p role="alert" className="wide error">
                {error}
              </p>
            )}
            {dialog.mode === "delete" ? (
              <p className="wide">
                {ar ? "هل تريد حذف" : "Remove"}{" "}
                <strong dir="auto">{name(dialog.item)}</strong>
                {ar
                  ? "؟ تنتقل التشخيصات الفرعية إلى المستوى الأعلى."
                  : "? Its direct sub-diagnoses move up one level."}
              </p>
            ) : (
              <>
                <label className="field wide">
                  <span>{ar ? "يندرج تحت التشخيص" : "Parent Diagnosis"}</span>
                  <select
                    value={dialog.item.parentId || ""}
                    disabled={busy}
                    onChange={(event) =>
                      updateDraft("parentId", event.target.value || undefined)
                    }
                  >
                    <option value="">
                      {ar
                        ? "تشخيص رئيسي (المستوى الأول)"
                        : "Main Diagnosis (Top Level)"}
                    </option>
                    {entries
                      .filter(
                        ({ item, ancestors }) =>
                          item.id !== dialog.item.id &&
                          !ancestors.includes(dialog.item.id),
                      )
                      .map((entry) => (
                        <option key={entry.item.id} value={entry.item.id}>
                          {diagnosisOptionLabel(
                            entry,
                            `${entry.number}. ${name(entry.item)}`,
                          )}
                        </option>
                      ))}
                  </select>
                </label>
                {fields.map(([key, label, dir, required]) => (
                  <label className="field" key={key}>
                    <span>
                      {label}
                      <RequiredMark required={required} />
                    </span>
                    <input
                      aria-label={label}
                      dir={dir}
                      required={required}
                      disabled={busy}
                      value={dialog.item[key] || ""}
                      placeholder={fieldPlaceholder(label, "text")}
                      onChange={(event) => updateDraft(key, event.target.value)}
                    />
                  </label>
                ))}
                <label className="check system-toggle wide">
                  <input
                    type="checkbox"
                    checked={!!dialog.item.enabled}
                    disabled={busy}
                    onChange={(event) =>
                      updateDraft("enabled", event.target.checked)
                    }
                  />
                  <ToggleState ar={ar} enabled={!!dialog.item.enabled} />
                </label>
              </>
            )}
            <div className="form-actions wide">
              <ActionButton
                action="cancel"
                type="button"
                disabled={busy}
                onClick={closeDialog}
              >
                {ar ? "إلغاء" : "Cancel"}
              </ActionButton>
              <ActionButton
                action={dialog.mode === "delete" ? "delete" : "save"}
                type="submit"
                busy={busy}
                disabled={blocked || stale || !maySave}
              >
                {dialog.mode === "delete"
                  ? ar
                    ? "حذف"
                    : "Remove"
                  : ar
                    ? "حفظ"
                    : "Save"}
              </ActionButton>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
