import { fieldPlaceholder } from "./field-placeholder";
import { useState } from "react";
import { api, parse, type Row } from "./api";
import { hasOperation, isRetiredPermission } from "./permissions";
import { useApplicationMutation } from "./application-access";
import { CredentialReissue } from "./credentials";
import {
  Badge,
  Card,
  CommandForm,
  Field,
  Rows,
  State,
  useApp,
  useResource,
} from "./ui";
import {
  AccessCatalogState,
  AccessRoleField,
  ApplicationLevelMatrix,
  useAccessCatalog,
  type ApplicationAccess,
  type AccessRole,
  accessCommand,
} from "./application-levels";
import { DataLockControl, useDataLock } from "./data-lock";
import {
  AdministrationEditorLayout,
  AdministrationSection,
  AdministrationStatus,
  AdministrationSummary,
  AdministrationToolbar,
  useAdministrationDesign,
} from "./administration-design";

type WorkspaceRole = "" | "doctor" | "assistant" | "admin";
type AccountGroup = "team" | "administrators";
const accountPermissions = (account: Row): string[] => {
  const value = parse(account.permissions);
  return Array.isArray(value)
    ? value.filter((p) => typeof p === "string" && p !== "clinical.sign")
    : [];
};
const accountAccess = (account: Row): ApplicationAccess =>
  account.applicationAccess || {
    managed: false,
    version: account.accessVersion || 0,
    roleId: "",
    overrides: {},
    levels: {},
  };
function workspaceLabel(role: string, ar: boolean) {
  return (
    (
      {
        doctor: ar ? "طبيب" : "Doctor",
        assistant: ar ? "استقبال ومساعد" : "Reception and assistant",
        admin: ar ? "مدير النظام" : "System administrator",
      } as Record<string, string>
    )[role] || (ar ? "حساب سابق" : "Legacy account")
  );
}
function WorkspaceField({
  value,
  onChange,
  group,
  legacy = false,
}: {
  value: WorkspaceRole;
  onChange: (role: WorkspaceRole) => void;
  group?: AccountGroup;
  legacy?: boolean;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const options =
    group === "administrators"
      ? ["admin"]
      : group === "team"
        ? ["doctor", "assistant"]
        : ["doctor", "assistant", "admin"];
  if (legacy && !value) options.unshift("");
  return (
    <label className="field">
      <span>{ar ? "مساحة عمل الحساب" : "Account workspace"}</span>
      <select
        name="workspaceRole"
        value={value}
        onChange={(e) => onChange(e.target.value as WorkspaceRole)}
      >
        {options.map((role) => (
          <option key={role} value={role}>
            {workspaceLabel(role, ar)}
          </option>
        ))}
      </select>
    </label>
  );
}
const roleLevels = (roles: AccessRole[], roleId: string) =>
  roles.find((role) => role.id === roleId)?.levels || {};

export function AccountAccess({
  accountGroup,
  view,
}: { accountGroup?: AccountGroup; view?: "accounts" | "new" } = {}) {
  const { t, lang, actor, notify } = useApp();
  const ar = lang === "ar";
  const administrative = useAdministrationDesign();
  const app = accountGroup === "administrators" ? "administrators" : "team";
  const applicationMutable = useApplicationMutation(app);
  const resource = useResource<Row[]>(view === "new" ? null : "/staff/users");
  const catalog = useAccessCatalog();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<Row | null>(null);
  const [temporary, setTemporary] = useState("");
  const [newRole, setNewRole] = useState<WorkspaceRole>(
    accountGroup === "administrators" ? "admin" : "assistant",
  );
  const [roleId, setRoleId] = useState("");
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const level = actor?.applicationLevels?.[app];
  const canCreate =
    applicationMutable &&
    (level === undefined && !actor?.applicationLevels
      ? hasOperation(actor, "users.create")
      : (level || 0) >= 2);
  const accounts = (resource.data || []).filter((account) => {
    if (account.portal !== "staff") return false;
    if (accountGroup === "team" && account.workspaceRole === "admin")
      return false;
    if (accountGroup === "administrators" && account.workspaceRole !== "admin")
      return false;
    if (status && String(!!account.active) !== status) return false;
    return `${account.name} ${account.nameEn || ""} ${account.username} ${account.phone || ""} ${workspaceLabel(account.workspaceRole, ar)} ${accountAccess(account).roleName || ""}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });
  const refreshSelected = async (id: string) => {
    const rows = await api<Row[]>("/staff/users");
    setSelected(rows.find((row) => row.id === id) || null);
    resource.reload();
  };
  const accountNavigation =
    view !== "new" ? (
      <Card
        title={
          accountGroup === "administrators"
            ? ar
              ? "حسابات إدارة النظام"
              : "System administrator accounts"
            : ar
              ? "فريق العيادة"
              : "Clinic team"
        }
      >
        <AdministrationToolbar className="account-search">
          <label className="field">
            <span>{ar ? "بحث الحسابات" : "Search accounts"}</span>
            <input
              placeholder={fieldPlaceholder(
                ar ? "بحث الحسابات" : "Search accounts",
                "search",
              )}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <label className="field">
            <span>{t("status")}</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">{ar ? "الكل" : "All"}</option>
              <option value="true">{ar ? "نشط" : "Active"}</option>
              <option value="false">{ar ? "موقوف" : "Inactive"}</option>
            </select>
          </label>
        </AdministrationToolbar>
        <State resource={resource}>
          <Rows
            emptyContext={search || status ? "accountSearch" : "accounts"}
            rows={accounts}
            onSelect={setSelected}
            selectedId={administrative ? selected?.id : undefined}
            columns={
              administrative
                ? [
                    {
                      key: "name",
                      title: t("name"),
                      render: (row) => (
                        <span className="admin-account-row-name">
                          <strong>{row.name}</strong>
                          {row.nameEn && row.nameEn !== row.name && (
                            <small dir="auto">{row.nameEn}</small>
                          )}
                          <small dir="auto">{row.username}</small>
                        </span>
                      ),
                    },
                    {
                      key: "active",
                      title: t("status"),
                      render: (row) => (
                        <Badge>{row.active ? "open" : "closed"}</Badge>
                      ),
                    },
                  ]
                : [
                    { key: "name", title: t("name") },
                    ...(accountGroup === "administrators"
                      ? [
                          {
                            key: "nameEn",
                            title: ar ? "الاسم بالإنجليزية" : "Name in English",
                          },
                        ]
                      : []),
                    { key: "username", title: t("username") },
                    {
                      key: "workspaceRole",
                      title: ar ? "مساحة العمل" : "Workspace",
                      render: (row) => workspaceLabel(row.workspaceRole, ar),
                    },
                    {
                      key: "role",
                      title: ar ? "الدور والتطبيقات" : "Role and applications",
                      render: (row) => {
                        const access = accountAccess(row);
                        return access.managed
                          ? `${access.roleName || (ar ? "بدون دور" : "No role")} · ${Object.values(access.levels || {}).filter((level) => level > 0).length}`
                          : ar
                            ? "صلاحيات سابقة مخصصة"
                            : "Legacy custom permissions";
                      },
                    },
                    {
                      key: "active",
                      title: t("status"),
                      render: (row) => (
                        <Badge>{row.active ? "open" : "closed"}</Badge>
                      ),
                    },
                    {
                      key: "lock",
                      title: ar ? "حالة البيانات" : "Data state",
                      render: (row) =>
                        !row.lock
                          ? "—"
                          : row.lock.closed
                            ? ar
                              ? "مغلقة للتعديل"
                              : "Closed for editing"
                            : ar
                              ? "مفتوحة للتعديل"
                              : "Open for editing",
                    },
                  ]
            }
          />
        </State>
      </Card>
    ) : null;
  const accountEditor =
    view !== "new" && selected ? (
      <AccountDetails
        key={`${selected.id}:${selected.accessVersion ?? accountAccess(selected).version}`}
        selected={selected}
        group={accountGroup}
        catalog={catalog}
        onSaved={refreshSelected}
      />
    ) : null;
  return (
    <>
      {view !== "new" &&
        (administrative ? (
          <AdministrationEditorLayout navigation={accountNavigation}>
            {accountEditor || (
              <Card title={ar ? "تفاصيل الحساب" : "Account details"}>
                <p className="muted" role="status">
                  {ar
                    ? "اختر حسابًا من القائمة لعرض بياناته وصلاحياته."
                    : "Select an account from the list to view its details and access."}
                </p>
              </Card>
            )}
          </AdministrationEditorLayout>
        ) : (
          <>
            {accountNavigation}
            {accountEditor}
          </>
        ))}
      {view !== "accounts" && canCreate && (
        <Card title={ar ? "حساب جديد" : "New account"}>
          <CommandForm
            disabled={
              !catalog.applications.data ||
              (catalog.canReadRoles && !catalog.roles.data) ||
              !!catalog.applications.error ||
              (catalog.canReadRoles && !!catalog.roles.error)
            }
            reset={false}
            onSubmit={async (values) => {
              const result = await accessCommand(
                catalog.applications.data || [],
                ar,
                "/staff/users",
                "POST",
                {
                  portal: "staff",
                  workspaceRole: newRole,
                  username: values.username,
                  name: values.name,
                  phone: values.phone,
                  password: values.password || undefined,
                  temporary: !values.password,
                  applicationAccess: { version: 0, roleId, overrides },
                },
              );
              setTemporary(result.temporaryPassword || "");
              resource.reload();
              if (result.temporaryPassword)
                notify(
                  ar
                    ? "كلمة المرور المؤقتة تُعرض مرة واحدة"
                    : "Temporary password is shown once",
                );
            }}
          >
            <p className="wide callout">
              {ar
                ? "مساحة العمل تحدد واجهة الحساب. الدور ومستويات التطبيقات تحدد صلاحياته الفعلية."
                : "The workspace selects the account interface. Its role and application levels determine access."}
            </p>
            <AdministrationSection
              className="wide administration-settings-group"
              title={ar ? "هوية الحساب" : "Account identity"}
            >
              <WorkspaceField
                group={accountGroup}
                value={newRole}
                onChange={setNewRole}
              />
              <Field name="name" label={t("name")} required />
              <Field name="username" label={t("username")} required />
              <Field name="phone" label={t("phone")} />
              <Field
                name="password"
                label={t("password")}
                type="password"
                help={
                  ar
                    ? "اتركها فارغة لتوليد كلمة مؤقتة لمدة 24 ساعة"
                    : "Leave empty for a temporary password valid for 24 hours"
                }
              />
            </AdministrationSection>
            <AdministrationSection
              className="wide administration-settings-group"
              title={ar ? "الصلاحيات والتطبيقات" : "Access and applications"}
            >
              <AccessCatalogState catalog={catalog}>
                {catalog.canReadRoles && (
                  <AccessRoleField
                    roles={catalog.roles.data || []}
                    value={roleId}
                    onChange={setRoleId}
                  />
                )}
                <ApplicationLevelMatrix
                  applications={catalog.applications.data || []}
                  levels={overrides}
                  inherited={roleLevels(catalog.roles.data || [], roleId)}
                  onChange={setOverrides}
                />
              </AccessCatalogState>
            </AdministrationSection>
          </CommandForm>
          {temporary && (
            <div className="callout">
              <strong>
                {ar ? "كلمة المرور المؤقتة" : "Temporary password"}:{" "}
                <bdi>{temporary}</bdi>
              </strong>
              <button onClick={() => setTemporary("")}>
                {ar ? "إخفاء" : "Dismiss"}
              </button>
            </div>
          )}
        </Card>
      )}
    </>
  );
}

function AccountDetails({
  selected,
  group,
  catalog,
  onSaved,
}: {
  selected: Row;
  group?: AccountGroup;
  catalog: ReturnType<typeof useAccessCatalog>;
  onSaved: (id: string) => Promise<void>;
}) {
  const { t, lang, actor, notify, online } = useApp();
  const ar = lang === "ar";
  const app = selected.workspaceRole === "admin" ? "administrators" : "team";
  const applicationMutable = useApplicationMutation(app);
  const saved = accountAccess(selected);
  const [managed, setManaged] = useState(saved.managed);
  const [roleId, setRoleId] = useState(saved.roleId || "");
  const [overrides, setOverrides] = useState(saved.overrides || {});
  const [workspace, setWorkspace] = useState<WorkspaceRole>(
    selected.workspaceRole || "",
  );
  const [formKey, setFormKey] = useState(0);
  const lock = useDataLock({
    applicationId: app,
    resourceType: "user",
    resourceId: selected.id,
  });
  const level = actor?.applicationLevels?.[app];
  const grantable = saved.managed
    ? Object.entries(saved.levels || {}).every(
        ([id, level]) =>
          !actor?.applicationLevels ||
          level <= (actor.applicationLevels[id] || 0),
      )
    : accountPermissions(selected).every(
        (permission) =>
          isRetiredPermission(permission) || hasOperation(actor, permission),
      );
  const allowed = applicationMutable && selected.id !== actor?.id && grantable;
  const canEdit =
    allowed &&
    (actor?.applicationLevels
      ? (level || 0) >= 3
      : hasOperation(actor, "users.manage"));
  const canDelete =
    allowed &&
    (actor?.applicationLevels
      ? (level || 0) >= 5
      : hasOperation(actor, "users.delete"));
  const reset = () => {
    setManaged(saved.managed);
    setRoleId(saved.roleId || "");
    setOverrides(saved.overrides || {});
    setWorkspace(selected.workspaceRole || "");
    setFormKey((value) => value + 1);
  };
  const accessPayload = () =>
    managed
      ? { applicationAccess: { version: saved.version, roleId, overrides } }
      : {};
  return (
    <Card
      title={(ar ? "صلاحيات الحساب: " : "Account access: ") + selected.name}
    >
      <AdministrationToolbar>
        <button
          type="button"
          disabled={!online}
          onClick={async () => {
            try {
              await onSaved(selected.id);
              reset();
            } catch (error) {
              notify((error as Error).message, true);
            }
          }}
        >
          {ar ? "إعادة تحميل القيم المحفوظة" : "Reload saved values"}
        </button>
      </AdministrationToolbar>
      <AdministrationSummary>
        <AdministrationStatus tone={selected.active ? "success" : "warning"}>
          {selected.active
            ? ar
              ? "نشط"
              : "Active"
            : ar
              ? "موقوف"
              : "Inactive"}
        </AdministrationStatus>
        <span>
          {ar ? "إصدار الوصول" : "Access version"}:{" "}
          <strong>{selected.accessVersion ?? saved.version}</strong>
        </span>
      </AdministrationSummary>
      <CommandForm
        key={`${selected.id}-${formKey}`}
        editFirst
        recordClosed={lock.state?.closed}
        actionControls={<DataLockControl lock={lock} />}
        reset={false}
        disabled={
          !canEdit ||
          !lock.writable ||
          !catalog.applications.data ||
          (catalog.canReadRoles && !catalog.roles.data)
        }
        onCancel={reset}
        onSubmit={async (values) => {
          await accessCommand(
            catalog.applications.data || [],
            ar,
            `/staff/users/${selected.id}/access`,
            "POST",
            {
              name: values.name,
              ...(group === "administrators" ? { nameEn: values.nameEn } : {}),
              username: values.username,
              phone: values.phone,
              active: values.active === "true",
              workspaceRole: workspace,
              accessVersion: selected.accessVersion ?? saved.version,
              ...accessPayload(),
            },
          );
          await onSaved(selected.id);
          setFormKey((value) => value + 1);
        }}
      >
        <AdministrationSection
          className="wide administration-settings-group"
          title={
            ar ? "هوية الحساب ومساحة العمل" : "Account identity and workspace"
          }
        >
          <Field
            name="name"
            label={t("name")}
            defaultValue={selected.name}
            required
          />
          {group === "administrators" && (
            <Field
              name="nameEn"
              label={ar ? "الاسم بالإنجليزية" : "Name in English"}
              defaultValue={selected.nameEn || ""}
            />
          )}
          <Field
            name="username"
            label={t("username")}
            defaultValue={selected.username}
            required
          />
          <Field
            name="phone"
            label={t("phone")}
            defaultValue={selected.phone || ""}
          />
          <WorkspaceField
            group={group}
            value={workspace}
            onChange={setWorkspace}
            legacy
          />
          <Field
            name="active"
            label={t("status")}
            defaultValue={String(!!selected.active)}
            options={[
              { value: "true", label: ar ? "نشط" : "Active" },
              { value: "false", label: ar ? "موقوف" : "Inactive" },
            ]}
          />
        </AdministrationSection>
        <AdministrationSection
          className="wide administration-settings-group"
          title={
            ar ? "الدور ومستويات التطبيقات" : "Role and application levels"
          }
        >
          {!managed ? (
            <div className="wide callout">
              <strong>
                {ar ? "صلاحيات سابقة مخصصة" : "Legacy custom permissions"}
              </strong>
              <p>
                {ar
                  ? "حفظ بيانات الهوية ومساحة العمل لا يغير الصلاحيات السابقة. التحويل يستبدلها بمصفوفة التطبيقات المختارة."
                  : "Identity and workspace changes preserve existing permissions. Conversion replaces them with the selected application matrix."}
              </p>
              <p className="account-legacy-grants">
                <bdi>{accountPermissions(selected).join(", ")}</bdi>
              </p>
              <button type="button" onClick={() => setManaged(true)}>
                {ar
                  ? "تحويل إلى مستويات التطبيقات"
                  : "Convert to application levels"}
              </button>
            </div>
          ) : (
            <>
              {!saved.managed && (
                <p className="wide callout">
                  {ar
                    ? "الحفظ سيستبدل الصلاحيات السابقة بالمستويات المعروضة. راجع التطبيقات قبل الحفظ."
                    : "Saving replaces legacy permissions with these levels. Review applications before saving."}
                </p>
              )}
              <AccessCatalogState catalog={catalog}>
                {catalog.canReadRoles ? (
                  <AccessRoleField
                    roles={catalog.roles.data || []}
                    value={roleId}
                    onChange={setRoleId}
                  />
                ) : roleId ? (
                  <p className="wide callout">
                    {ar ? "الدور المرتبط: " : "Access role: "}
                    {saved.roleName || (ar ? "دور محفوظ" : "Saved role")}.{" "}
                    {ar
                      ? "اختيار مستوى يخصص هذا التطبيق فقط مع الاحتفاظ بالدور."
                      : "Changing a level overrides only that application and retains the role."}
                  </p>
                ) : null}
                <ApplicationLevelMatrix
                  applications={catalog.applications.data || []}
                  levels={
                    !catalog.canReadRoles && roleId
                      ? { ...saved.levels, ...overrides }
                      : overrides
                  }
                  inherited={
                    !catalog.canReadRoles && roleId
                      ? undefined
                      : roleLevels(catalog.roles.data || [], roleId)
                  }
                  onChange={(next) => {
                    if (catalog.canReadRoles || !roleId) {
                      setOverrides(next);
                      return;
                    }
                    const effective = { ...saved.levels, ...overrides };
                    const changed = Object.fromEntries(
                      Object.entries(next).filter(
                        ([id, level]) => level !== (effective[id] || 0),
                      ),
                    );
                    setOverrides((current) => ({ ...current, ...changed }));
                  }}
                />
              </AccessCatalogState>
            </>
          )}
        </AdministrationSection>
      </CommandForm>
      {selected.id === actor?.id && (
        <p className="callout">
          {ar
            ? "لا يمكنك تغيير صلاحيات حسابك أو إيقافه من هنا."
            : "You cannot change or disable your own account access here."}
        </p>
      )}
      {canDelete && selected.active && (
        <CommandForm
          submitAction="deactivate"
          disabled={!lock.writable}
          submitLabel={ar ? "إيقاف الحساب" : "Deactivate account"}
          onSubmit={async () => {
            await accessCommand(
              catalog.applications.data || [],
              ar,
              `/staff/users/${selected.id}/access`,
              "POST",
              {
                accessVersion: selected.accessVersion ?? saved.version,
                active: false,
              },
            );
            await onSaved(selected.id);
          }}
        >
          {null}
        </CommandForm>
      )}
      {canEdit && lock.writable && (
        <CredentialReissue key={selected.id} user={selected} />
      )}
    </Card>
  );
}
