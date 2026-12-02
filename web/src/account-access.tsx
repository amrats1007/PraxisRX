import { fieldPlaceholder } from "./field-placeholder";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Users,
} from "lucide-react";
import { ActionButton } from "./action-button";
import { api, ApiError, parse, type Actor, type Row } from "./api";
import { ToastOnlyError } from "./operation-errors";
import { hasOperation, isRetiredPermission } from "./permissions";
import { ApplicationScope, useApplicationMutation } from "./application-access";
import { CredentialReissue } from "./credentials";
import {
  Card,
  CommandForm,
  Field,
  Rows,
  State,
  useApp,
  useResource,
} from "./ui";
import {
  ApplicationLevelMatrix,
  type ApplicationDefinition,
  type ApplicationAccess,
  accessCommand,
} from "./application-levels";
import { staffWorkspaceRole, workflowMode } from "./workspace-model";
import { SystemRolePermissions } from "./system-role-permissions";
import type { SystemRole } from "./access-roles";
import { seedApplicationScopes } from "./system-role-permission-groups";
import { useListPage } from "./list-page";
import { ReceptionPagination } from "./reception-pagination";
import {
  AdministrationEditorLayout,
  AdministrationSection,
  AdministrationSelectionPrompt,
  AdministrationStatus,
  AdministrationSummary,
  AdministrationToolbar,
  useAdministrationDesign,
} from "./administration-design";
import "./account-access.css";

type WorkspaceRole = string;
type AccountGroup = "team" | "administrators";
type AccountRole = Pick<SystemRole, "id" | "nameAr" | "nameEn" | "baseRole"> &
  Partial<SystemRole>;
const accountDisplayName = (account: Row, ar: boolean) =>
  (ar ? [account.name, account.nameEn] : [account.nameEn, account.name])
    .map((value) => String(value || "").trim())
    .find(Boolean) || String(account.username || "");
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
        assistant: ar ? "استقبال" : "Reception",
        clinician: ar ? "طبيب واستقبال" : "Doctor & Reception",
        admin: ar ? "مدير النظام" : "System Administrator",
      } as Record<string, string>
    )[role] || (ar ? "حساب سابق" : "Legacy Account")
  );
}
// Accounts keep their role when the clinic's workflow mode changes, but only
// the roles of the active mode (and administrators) can sign in.
export function workflowBlocksRole(
  mode: "separate" | "combined",
  role: string,
) {
  if (role === "admin" || role === "guardian") return false;
  return mode === "combined" ? role !== "clinician" : role === "clinician";
}
const accountRole = (account: Row) =>
  staffWorkspaceRole({
    ...account,
    permissions: accountPermissions(account),
  } as Actor);
function WorkspaceField({
  value,
  onChange,
  group,
  legacyRole,
  roles,
  hideLabel = false,
}: {
  value: WorkspaceRole;
  onChange: (role: WorkspaceRole) => void;
  group?: AccountGroup;
  legacyRole?: string;
  roles: AccountRole[];
  /** The surrounding section heading already names the field. */
  hideLabel?: boolean;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const builtinOptions =
    group === "administrators"
      ? ["admin"]
      : group === "team"
        ? ["clinician", "doctor", "assistant"]
        : ["clinician", "doctor", "assistant", "admin"];
  const options = roles.length
    ? roles
        .filter((role) => {
          const kind = role.baseRole || role.id;
          return (
            kind !== "guardian" &&
            (group === "administrators"
              ? kind === "admin"
              : group === "team"
                ? kind !== "admin"
                : true)
          );
        })
        .map((role) => ({
          value: role.id,
          label: ar ? role.nameAr : role.nameEn || role.nameAr,
        }))
    : builtinOptions.map((role) => ({
        value: role,
        label: workspaceLabel(role, ar),
      }));
  if (legacyRole && !value)
    options.unshift({ value: "", label: workspaceLabel(legacyRole, ar) });
  return (
    <label className="field">
      <span className={hideLabel ? "visually-hidden" : undefined}>
        {ar ? "الدور" : "Role"}
      </span>
      <select
        name="workspaceRole"
        value={value}
        onChange={(e) => onChange(e.target.value as WorkspaceRole)}
      >
        {options.map((role) => (
          <option key={role.value} value={role.value}>
            {role.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function InheritedRoleAccess({
  workspace,
  account,
  applications,
  roles,
  toolbarTarget,
}: {
  workspace: string;
  account?: Row;
  applications: ApplicationDefinition[];
  roles: AccountRole[];
  toolbarTarget?: HTMLDivElement | null;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const role = roles.find((value) => value.id === workspace);
  const levels =
    role?.levels ||
    (account && workspace === (account.systemRoleId || accountRole(account))
      ? accountAccess(account).levels
      : undefined);
  return (
    <>
      {!levels && (
        <p className="wide muted">
          {ar
            ? "لا يمكن معاينة صلاحيات الدور المختار هنا. تُطبَّق صلاحيات الدور المشتركة تلقائيًا."
            : "Permissions for the selected role cannot be previewed here. Its shared permissions apply automatically."}
        </p>
      )}
      {levels && applications.length && role?.levels ? (
        <div className="wide account-role-permission-preview">
          <SystemRolePermissions
            key={workspace}
            applications={applications}
            levels={levels}
            onChange={() => {}}
            applicationScopes={seedApplicationScopes(
              levels,
              role.applicationScopes,
              role.applicationScopesConfigured,
            )}
            guardian={(role.baseRole || workspace) === "guardian"}
            showCaption={false}
            disabled
            toolbarTarget={toolbarTarget}
          />
        </div>
      ) : levels && applications.length ? (
        <ApplicationLevelMatrix
          applications={applications}
          levels={levels}
          onChange={() => {}}
          disabled
        />
      ) : null}
    </>
  );
}

export function AccountAccess({
  accountGroup,
  view,
}: { accountGroup?: AccountGroup; view?: "accounts" | "new" } = {}) {
  const { t, lang, actor } = useApp();
  const ar = lang === "ar";
  const administrative = useAdministrationDesign();
  const teamMutable = useApplicationMutation("team");
  const administratorsMutable = useApplicationMutation("administrators");
  const canCreateIn = (app: AccountGroup) =>
    (app === "team" ? teamMutable : administratorsMutable) &&
    (actor?.applicationLevels
      ? (actor.applicationLevels[app] || 0) >= 2
      : hasOperation(actor, "users.create"));
  const canReadIn = (app: AccountGroup) =>
    !actor?.applicationLevels || (actor.applicationLevels[app] || 0) >= 1;
  const creationGroup =
    accountGroup ||
    (!canCreateIn("administrators")
      ? "team"
      : !canCreateIn("team")
        ? "administrators"
        : undefined);
  const resource = useResource<Row[]>(view === "new" ? null : "/staff/users");
  const canReadRoles = actor?.applicationLevels
    ? (actor.applicationLevels.roles || 0) >= 1
    : hasOperation(actor, "users.manage");
  const applications = useResource<ApplicationDefinition[]>(
    "/staff/access-applications",
  );
  const roles = useResource<AccountRole[]>(
    canReadRoles ? "/staff/system-roles" : "/staff/system-role-options",
  );
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<Row | null>(null);
  const accounts = (resource.data || []).filter((account) => {
    if (account.portal !== "staff") return false;
    if (
      !canReadIn(accountRole(account) === "admin" ? "administrators" : "team")
    )
      return false;
    if (accountGroup === "team" && accountRole(account) === "admin")
      return false;
    if (accountGroup === "administrators" && accountRole(account) !== "admin")
      return false;
    if (status && String(!!account.active) !== status) return false;
    return `${account.name} ${account.nameEn || ""} ${account.username} ${account.phone || ""} ${account.email || ""} ${account.roleNameAr || ""} ${account.roleNameEn || ""} ${workspaceLabel(accountRole(account), true)} ${workspaceLabel(accountRole(account), false)}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });
  const pagination = useListPage(
    accounts,
    JSON.stringify([accountGroup, search, status]),
  );
  const refreshSelected = async (id: string) => {
    const rows = await api<Row[]>("/staff/users");
    setSelected(rows.find((row) => row.id === id) || null);
    resource.reload();
    roles.reload();
  };
  const accountNavigation =
    view !== "new" ? (
      <Card className="account-access-sidebar">
        <AdministrationToolbar className="account-search">
          <label className="field">
            <span>{ar ? "بحث الحسابات" : "Search Accounts"}</span>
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
            rows={administrative ? pagination.rows : accounts}
            onSelect={setSelected}
            rowLabel={(row) => accountDisplayName(row, ar)}
            selectedId={administrative ? selected?.id : undefined}
            columns={
              administrative
                ? [
                    {
                      key: "name",
                      title: t("name"),
                      render: (row) => (
                        <span className="admin-account-row-name">
                          <strong>{accountDisplayName(row, ar)}</strong>
                        </span>
                      ),
                    },
                    {
                      key: "active",
                      title: t("status"),
                      render: (row) => (
                        <AdministrationStatus
                          tone={row.active ? "success" : "danger"}
                        >
                          {row.active
                            ? ar
                              ? "نشط"
                              : "Active"
                            : ar
                              ? "موقوف"
                              : "Inactive"}
                        </AdministrationStatus>
                      ),
                    },
                  ]
                : [
                    { key: "name", title: t("name") },
                    ...(accountGroup === "administrators"
                      ? [
                          {
                            key: "nameEn",
                            title: ar ? "الاسم بالانجليزية" : "Name in English",
                          },
                        ]
                      : []),
                    { key: "username", title: t("username") },
                    {
                      key: "workspaceRole",
                      title: ar ? "الدور" : "Role",
                      render: (row) => (
                        <>
                          {(ar ? row.roleNameAr : row.roleNameEn) ||
                            workspaceLabel(accountRole(row), ar)}
                          {workflowBlocksRole(
                            workflowMode(actor),
                            accountRole(row),
                          ) && (
                            <>
                              {" "}
                              <AdministrationStatus tone="warning">
                                {ar
                                  ? "غير متاح في طريقة العمل الحالية"
                                  : "Not available in the current workflow mode"}
                              </AdministrationStatus>
                            </>
                          )}
                        </>
                      ),
                    },
                    {
                      key: "active",
                      title: t("status"),
                      render: (row) => (
                        <AdministrationStatus
                          tone={row.active ? "success" : "danger"}
                        >
                          {row.active
                            ? ar
                              ? "نشط"
                              : "Active"
                            : ar
                              ? "موقوف"
                              : "Inactive"}
                        </AdministrationStatus>
                      ),
                    },
                  ]
            }
          />
          {administrative && pagination.paginated && (
            <ReceptionPagination {...pagination} />
          )}
        </State>
      </Card>
    ) : null;
  const accountEditor =
    view !== "new" && selected ? (
      <ApplicationScope
        id={accountRole(selected) === "admin" ? "administrators" : "team"}
      >
        <AccountDetails
          key={`${selected.id}:${selected.accessVersion ?? accountAccess(selected).version}`}
          selected={selected}
          group={accountRole(selected) === "admin" ? "administrators" : "team"}
          applications={applications.data || []}
          roles={roles.data || []}
          onSaved={refreshSelected}
        />
      </ApplicationScope>
    ) : null;
  return (
    <>
      {view !== "new" &&
        (administrative ? (
          <AdministrationEditorLayout
            compact
            className="account-access-layout"
            navigation={accountNavigation}
          >
            {accountEditor || (
              <Card
                className="account-access-placeholder"
                title={ar ? "تفاصيل الحساب" : "Account Details"}
              >
                <AdministrationSelectionPrompt
                  icon={Users}
                  title={ar ? "اختر حسابًا من القائمة" : "Select an Account"}
                >
                  {ar
                    ? "تظهر بيانات الحساب وصلاحياته هنا."
                    : "Account details and access permissions appear here after you select an account from the list."}
                </AdministrationSelectionPrompt>
              </Card>
            )}
          </AdministrationEditorLayout>
        ) : (
          <>
            {accountNavigation}
            {accountEditor}
          </>
        ))}
      {view !== "accounts" && (
        <NewAccount
          accountGroup={accountGroup}
          creationGroup={creationGroup}
          canCreateIn={canCreateIn}
          applications={applications.data || []}
          roles={roles.data || []}
          onCreated={resource.reload}
        />
      )}
    </>
  );
}

type NewAccountStep = 1 | 2;
type DetailsError = { field?: string; message: string };
/** Mirrors the server's account rules so step 1 rejects what creation would. */
const USERNAME_PATTERN = "[A-Za-z0-9_.@+\\-]{3,100}";
const PASSWORD_MIN_LENGTH = 6;
const usernameRule = (ar: boolean) =>
  ar
    ? "اسم المستخدم يُكتب بأحرف إنجليزية أو أرقام أو الرموز _ . @ + - فقط، من 3 إلى 100 حرف."
    : "Usernames use only English letters, digits or _ . @ + -, from 3 to 100 characters.";
const nameRule = (ar: boolean) =>
  ar
    ? "أدخل الاسم بالعربية أو بالإنجليزية."
    : "Enter the name in Arabic or in English.";
const passwordRule = (ar: boolean) =>
  ar
    ? `كلمة المرور يجب ألا تقل عن ${PASSWORD_MIN_LENGTH} أحرف، أو اتركها فارغة لتوليد كلمة مؤقتة.`
    : `The password must be at least ${PASSWORD_MIN_LENGTH} characters, or leave it empty for a temporary one.`;
function detailsRuleMessage(field: HTMLInputElement, ar: boolean) {
  const v = field.validity;
  if (
    field.name === "username" &&
    (v.patternMismatch || v.tooShort || v.tooLong)
  )
    return usernameRule(ar);
  if (field.name === "password" && (v.tooShort || v.tooLong))
    return passwordRule(ar);
  if ((field.name === "name" || field.name === "nameEn") && v.valueMissing)
    return nameRule(ar);
  return "";
}
function detailsFailure(failure: unknown, ar: boolean): DetailsError | null {
  if (!(failure instanceof ApiError)) return null;
  if (failure.code === "username_unavailable")
    return {
      field: "username",
      message: ar
        ? "اسم المستخدم مستخدم بالفعل. اختر اسمًا آخر."
        : "This username is already taken. Choose another one.",
    };
  if (failure.code === "password_strength")
    return { field: "password", message: passwordRule(ar) };
  if (failure.code === "invalid_input")
    return {
      message: ar
        ? "لم تُقبل بيانات المستخدم. تأكد من اسم المستخدم والبريد الإلكتروني ثم حاول مرة أخرى."
        : "The user data was not accepted. Check the username and email, then try again.",
    };
  return null;
}
type CreatedAccount = {
  name: string;
  username: string;
  role: string;
  temporaryPassword: string;
};

function NewAccount({
  accountGroup,
  creationGroup,
  canCreateIn,
  applications,
  roles,
  onCreated,
}: {
  accountGroup?: AccountGroup;
  creationGroup?: AccountGroup;
  canCreateIn: (app: AccountGroup) => boolean;
  applications: ApplicationDefinition[];
  roles: AccountRole[];
  onCreated: () => void;
}) {
  const { t, lang, navigate } = useApp();
  const ar = lang === "ar";
  const Backward = ar ? ArrowRight : ArrowLeft;
  const [step, setStep] = useState<NewAccountStep>(1);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [created, setCreated] = useState<CreatedAccount | null>(null);
  const [named, setNamed] = useState({ name: false, nameEn: false });
  const [detailsError, setDetailsError] = useState<DetailsError | null>(null);
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const [permissionToolbar, setPermissionToolbar] =
    useState<HTMLDivElement | null>(null);
  const [newRole, setNewRole] = useState<WorkspaceRole>(
    creationGroup === "administrators" ? "admin" : "assistant",
  );
  const container = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    container.current
      ?.querySelector<HTMLElement>(
        created
          ? ".account-create-result h3"
          : step === 1
            ? `input[name="${detailsError?.field || "name"}"]`
            : 'select[name="workspaceRole"]',
      )
      ?.focus();
  }, [step, created]);
  const availableRoles = roles.filter(
    (role) =>
      (role.baseRole || role.id) !== "guardian" &&
      (accountGroup === "administrators"
        ? (role.baseRole || role.id) === "admin"
        : accountGroup === "team"
          ? (role.baseRole || role.id) !== "admin"
          : true) &&
      canCreateIn(
        (role.baseRole || role.id) === "admin" ? "administrators" : "team",
      ),
  );
  const selectedRole =
    availableRoles.find((role) => role.id === newRole) || availableRoles[0];
  const roleId = selectedRole?.id || newRole;
  const workspace = selectedRole?.baseRole || roleId;
  const application = workspace === "admin" ? "administrators" : "team";
  if (!canCreateIn(application)) return null;
  const roleLabel = selectedRole
    ? ar
      ? selectedRole.nameAr
      : selectedRole.nameEn || selectedRole.nameAr
    : workspaceLabel(workspace, ar);
  const go = (next: NewAccountStep) => {
    moved.current = true;
    setStep(next);
  };
  const restart = () => {
    moved.current = true;
    setDraft({});
    setCreated(null);
    setNamed({ name: false, nameEn: false });
    setDetailsError(null);
    setStep(1);
  };
  const steps = [
    ar ? "بيانات المستخدم" : "User Data",
    ar ? "الدور والصلاحيات" : "Role and Access",
  ];
  if (created)
    return (
      <Card className="account-access-new account-create-done">
        <div ref={container}>
          <div className="account-create-result">
            <span className="account-create-result-icon" aria-hidden="true">
              <CheckCircle2 size={28} />
            </span>
            <h3 tabIndex={-1}>{ar ? "تم إنشاء الحساب" : "Account Created"}</h3>
            <dl className="account-create-summary">
              <div>
                <dt>{t("name")}</dt>
                <dd>{created.name}</dd>
              </div>
              <div>
                <dt>{t("username")}</dt>
                <dd>
                  <bdi>{created.username}</bdi>
                </dd>
              </div>
              <div>
                <dt>{ar ? "الدور" : "Role"}</dt>
                <dd>{created.role}</dd>
              </div>
            </dl>
          </div>
          {created.temporaryPassword && (
            <div className="callout account-create-password">
              <strong>
                {ar ? "كلمة المرور المؤقتة" : "Temporary Password"}:{" "}
                <bdi dir="ltr">{created.temporaryPassword}</bdi>
              </strong>
              <p>
                {ar
                  ? "تُعرض مرة واحدة فقط وصالحة لمدة 24 ساعة. انسخها وسلّمها للمستخدم الآن."
                  : "Shown only once and valid for 24 hours. Copy it and give it to the user now."}
              </p>
            </div>
          )}
          <div className="form-actions admin-form-actions account-create-actions">
            <ActionButton
              action="register"
              primary
              type="button"
              onClick={restart}
            >
              {ar ? "إنشاء حساب آخر" : "Create Another Account"}
            </ActionButton>
            {navigate && (
              <ActionButton
                action="open"
                type="button"
                onClick={() => navigate("team?section=accounts")}
              >
                {ar ? "عرض الحسابات" : "View Accounts"}
              </ActionButton>
            )}
          </div>
        </div>
      </Card>
    );
  return (
    <ApplicationScope id={application}>
      <Card className="account-access-new">
        <div ref={container}>
          <ol
            className="account-create-steps"
            aria-label={ar ? "خطوات إنشاء الحساب" : "Account Creation Steps"}
          >
            {steps.map((label, index) => {
              const number = (index + 1) as NewAccountStep;
              return (
                <li
                  key={label}
                  data-state={
                    number < step
                      ? "done"
                      : number === step
                        ? "current"
                        : "upcoming"
                  }
                  aria-current={number === step ? "step" : undefined}
                >
                  <span
                    className="account-create-step-number"
                    aria-hidden="true"
                  >
                    {number < step ? <Check size={15} /> : number}
                  </span>
                  <span>{label}</span>
                </li>
              );
            })}
          </ol>
          {step === 1 ? (
            <form
              className="form-grid admin-form account-create-details"
              aria-label={steps[0]}
              aria-describedby={
                detailsError ? "account-create-details-error" : undefined
              }
              onInvalidCapture={(event) => {
                const field = event.target as HTMLInputElement;
                const message = detailsRuleMessage(field, ar);
                if (message) field.setCustomValidity(message);
              }}
              onInput={(event) => {
                const field = event.target as HTMLInputElement;
                field.setCustomValidity("");
                if (field.name === "name" || field.name === "nameEn") {
                  // Either name satisfies the rule, so both share one message.
                  const form = event.currentTarget;
                  const input = (name: string) =>
                    form.elements.namedItem(name) as HTMLInputElement | null;
                  input("name")?.setCustomValidity("");
                  input("nameEn")?.setCustomValidity("");
                  const filled = (name: string) => !!input(name)?.value.trim();
                  setNamed({ name: filled("name"), nameEn: filled("nameEn") });
                }
                if (
                  detailsError &&
                  (!detailsError.field || detailsError.field === field.name)
                )
                  setDetailsError(null);
              }}
              onSubmit={(event) => {
                event.preventDefault();
                const values: Record<string, string> = {};
                new FormData(event.currentTarget).forEach((value, key) => {
                  values[key] = String(value);
                });
                values.name = values.name?.trim() || "";
                values.nameEn = values.nameEn?.trim() || "";
                setDraft(values);
                setDetailsError(null);
                go(2);
              }}
            >
              {detailsError && (
                <div
                  className="callout error wide"
                  role="alert"
                  id="account-create-details-error"
                >
                  {detailsError.message}
                </div>
              )}
              <AdministrationSection className="wide administration-settings-group account-create-fields">
                <Field
                  name="name"
                  label={ar ? "الاسم بالعربية" : "Name in Arabic"}
                  defaultValue={draft.name}
                  required={!named.nameEn}
                  help={
                    ar
                      ? "أدخل الاسم بالعربية أو بالإنجليزية على الأقل"
                      : "Enter at least the Arabic or the English name"
                  }
                />
                <Field
                  name="nameEn"
                  label={ar ? "الاسم بالانجليزية" : "Name in English"}
                  defaultValue={draft.nameEn}
                  required={!named.name}
                  maxLength={1000}
                />
                <Field
                  name="email"
                  label={ar ? "البريد الإلكتروني" : "Email"}
                  type="email"
                  dir="ltr"
                  maxLength={254}
                  defaultValue={draft.email}
                />
                <Field
                  name="phone"
                  label={ar ? "رقم الهاتف" : "Phone Number"}
                  type="tel"
                  defaultValue={draft.phone}
                />
                <Field
                  name="username"
                  label={t("username")}
                  defaultValue={draft.username}
                  dir="ltr"
                  autoComplete="off"
                  minLength={3}
                  maxLength={100}
                  pattern={USERNAME_PATTERN}
                  required
                  help={
                    ar
                      ? "أحرف إنجليزية أو أرقام أو الرموز _ . @ + - ، 3 أحرف على الأقل. مثال: dr.ahmed"
                      : "English letters, digits or _ . @ + -, at least 3 characters. Example: dr.ahmed"
                  }
                />
                <Field
                  name="password"
                  label={t("password")}
                  type="password"
                  defaultValue={draft.password}
                  autoComplete="new-password"
                  minLength={PASSWORD_MIN_LENGTH}
                  maxLength={256}
                  help={
                    ar
                      ? `${PASSWORD_MIN_LENGTH} أحرف على الأقل، أو اتركها فارغة لتوليد كلمة مؤقتة لمدة 24 ساعة`
                      : `At least ${PASSWORD_MIN_LENGTH} characters, or leave empty for a temporary password valid for 24 hours`
                  }
                />
              </AdministrationSection>
              <div className="wide form-actions admin-form-actions account-create-actions">
                <ActionButton action="continue" primary type="submit">
                  {ar ? "التالي" : "Next"}
                </ActionButton>
              </div>
            </form>
          ) : (
            <>
              <AdministrationSection
                className="wide administration-settings-group account-create-review"
                title={ar ? "مراجعة البيانات" : "Review Details"}
              >
                <dl className="account-create-summary">
                  {[
                    [ar ? "الاسم بالعربية" : "Name in Arabic", draft.name],
                    [
                      ar ? "الاسم بالانجليزية" : "Name in English",
                      draft.nameEn,
                    ],
                    [ar ? "البريد الإلكتروني" : "Email", draft.email],
                    [ar ? "رقم الهاتف" : "Phone Number", draft.phone],
                    [t("username"), draft.username],
                    [
                      t("password"),
                      draft.password
                        ? ar
                          ? "محددة"
                          : "Set"
                        : ar
                          ? "مؤقتة لمدة 24 ساعة"
                          : "Temporary for 24 Hours",
                    ],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd data-empty={value ? undefined : ""}>
                        {value ? (
                          <bdi>{value}</bdi>
                        ) : ar ? (
                          "غير مُدخل"
                        ) : (
                          "Not Entered"
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </AdministrationSection>
              <CommandForm
                reset={false}
                actionsTarget={actionsTarget}
                submitAction="register"
                submitLabel={ar ? "إنشاء الحساب" : "Create Account"}
                actionControls={
                  <ActionButton
                    action="cancel"
                    type="button"
                    icon={<Backward size={17} aria-hidden="true" />}
                    onClick={() => go(1)}
                  >
                    {ar ? "السابق" : "Back"}
                  </ActionButton>
                }
                onSubmit={async () => {
                  let result: Row;
                  try {
                    result = await accessCommand(
                      applications,
                      ar,
                      "/staff/users",
                      "POST",
                      {
                        portal: "staff",
                        workspaceRole: workspace,
                        ...(roleId !== workspace
                          ? { systemRoleId: roleId }
                          : {}),
                        username: draft.username,
                        name: draft.name,
                        nameEn: draft.nameEn,
                        phone: draft.phone,
                        email: draft.email,
                        password: draft.password || undefined,
                        temporary: !draft.password,
                      },
                    );
                  } catch (failure) {
                    const error = detailsFailure(failure, ar);
                    if (!error) throw failure;
                    // The rejected value belongs to step 1, so show it there.
                    setDetailsError(error);
                    go(1);
                    throw new ToastOnlyError(error.message);
                  }
                  onCreated();
                  moved.current = true;
                  setCreated({
                    name:
                      (ar ? draft.name : draft.nameEn) ||
                      draft.name ||
                      draft.nameEn ||
                      draft.username,
                    username: draft.username,
                    role: roleLabel,
                    temporaryPassword: result.temporaryPassword || "",
                  });
                  setDraft({});
                  setStep(1);
                }}
              >
                <AdministrationSection
                  className="wide administration-settings-group"
                  title={ar ? "الدور" : "Role"}
                >
                  <WorkspaceField
                    group={creationGroup}
                    value={roleId}
                    onChange={setNewRole}
                    roles={availableRoles}
                    hideLabel
                  />
                </AdministrationSection>
              </CommandForm>
              <AdministrationSection
                className="wide administration-settings-group account-role-access"
                title={
                  ar
                    ? "الدور ومستويات التطبيقات"
                    : "Role and Application Levels"
                }
                actions={
                  <div
                    className="account-role-access-toolbar"
                    ref={setPermissionToolbar}
                  />
                }
              >
                <InheritedRoleAccess
                  workspace={roleId}
                  applications={applications}
                  roles={roles}
                  toolbarTarget={permissionToolbar}
                />
              </AdministrationSection>
              <div
                className="account-access-actions account-access-new-actions"
                ref={setActionsTarget}
              />
            </>
          )}
        </div>
      </Card>
    </ApplicationScope>
  );
}

function AccountDetails({
  selected,
  group,
  applications,
  roles,
  onSaved,
}: {
  selected: Row;
  group?: AccountGroup;
  applications: ApplicationDefinition[];
  roles: AccountRole[];
  onSaved: (id: string) => Promise<void>;
}) {
  const { t, lang, actor } = useApp();
  const ar = lang === "ar";
  const app = accountRole(selected) === "admin" ? "administrators" : "team";
  const applicationMutable = useApplicationMutation(app);
  const saved = accountAccess(selected);
  const [workspace, setWorkspace] = useState<WorkspaceRole>(
    selected.systemRoleId || selected.workspaceRole || "",
  );
  const assignedRoleId = selected.systemRoleId || selected.workspaceRole;
  const assignedRole: AccountRole = {
    id: assignedRoleId,
    nameAr: selected.roleNameAr || workspaceLabel(accountRole(selected), true),
    nameEn: selected.roleNameEn || workspaceLabel(accountRole(selected), false),
    baseRole: selected.workspaceRole,
  };
  const roleOptions =
    !assignedRoleId || roles.some((role) => role.id === assignedRoleId)
      ? roles
      : [...roles, assignedRole];
  const chosenWorkspace =
    roleOptions.find((role) => role.id === workspace)?.baseRole || workspace;
  const [formKey, setFormKey] = useState(0);
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const [permissionToolbar, setPermissionToolbar] =
    useState<HTMLDivElement | null>(null);
  const level = actor?.applicationLevels?.[app];
  const grantable =
    typeof selected.canManage === "boolean"
      ? selected.canManage
      : saved.managed
        ? Object.entries(saved.levels || {}).every(
            ([id, level]) =>
              !actor?.applicationLevels ||
              level <= (actor.applicationLevels[id] || 0),
          )
        : accountPermissions(selected).every(
            (permission) =>
              isRetiredPermission(permission) ||
              hasOperation(actor, permission),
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
    setWorkspace(selected.systemRoleId || selected.workspaceRole || "");
    setFormKey((value) => value + 1);
  };
  return (
    <Card
      className="account-access-details"
      title={ar ? "تفاصيل الحساب" : "Account Details"}
    >
      {selected.id === actor?.id && (
        <p className="callout">
          {ar
            ? "لا يمكنك تغيير صلاحيات حسابك أو إيقافه من هنا."
            : "You cannot change or disable your own account access here."}
        </p>
      )}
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
          {ar ? "إصدار الوصول" : "Access Version"}:{" "}
          <strong>{selected.accessVersion ?? saved.version}</strong>
        </span>
      </AdministrationSummary>
      <CommandForm
        key={`${selected.id}-${formKey}`}
        editFirst
        reset={false}
        disabled={!canEdit}
        actionsTarget={actionsTarget}
        onCancel={reset}
        onSubmit={async (values) => {
          await accessCommand(
            applications,
            ar,
            `/staff/users/${selected.id}/access`,
            "POST",
            {
              name: values.name,
              nameEn: values.nameEn,
              username: values.username,
              phone: values.phone,
              email: values.email,
              active: values.active === "true",
              workspaceRole: chosenWorkspace,
              ...(workspace !== chosenWorkspace ||
              (selected.systemRoleId &&
                selected.systemRoleId !== selected.workspaceRole)
                ? { systemRoleId: workspace }
                : {}),
              accessVersion: selected.accessVersion ?? saved.version,
            },
          );
          await onSaved(selected.id);
          setFormKey((value) => value + 1);
        }}
      >
        <AdministrationSection className="wide administration-settings-group">
          <Field
            name="name"
            label={ar ? "الاسم بالعربية" : "Name in Arabic"}
            defaultValue={selected.name}
            required
          />
          <Field
            name="nameEn"
            label={ar ? "الاسم بالانجليزية" : "Name in English"}
            defaultValue={selected.nameEn || ""}
            maxLength={1000}
          />
          <Field
            name="email"
            label={ar ? "البريد الإلكتروني" : "Email"}
            type="email"
            dir="ltr"
            maxLength={254}
            defaultValue={selected.email || ""}
          />
          <Field
            name="phone"
            label={ar ? "رقم الهاتف" : "Phone Number"}
            type="tel"
            defaultValue={selected.phone || ""}
          />
          <Field
            name="username"
            label={t("username")}
            defaultValue={selected.username}
            required
          />
          <WorkspaceField
            group={group}
            value={workspace}
            onChange={setWorkspace}
            legacyRole={accountRole(selected)}
            roles={roleOptions}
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
      </CommandForm>
      <AdministrationSection
        className="wide administration-settings-group account-role-access"
        title={ar ? "الدور ومستويات التطبيقات" : "Role and Application Levels"}
        actions={
          <div
            className="account-role-access-toolbar"
            ref={setPermissionToolbar}
          />
        }
      >
        <InheritedRoleAccess
          workspace={workspace || accountRole(selected)}
          account={selected}
          applications={applications}
          roles={roles}
          toolbarTarget={permissionToolbar}
        />
      </AdministrationSection>
      <div className="account-access-actions" ref={setActionsTarget} />
      {canDelete && selected.active && (
        <CommandForm
          submitAction="deactivate"
          submitLabel={ar ? "إيقاف الحساب" : "Deactivate Account"}
          onSubmit={async () => {
            await accessCommand(
              applications,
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
      {canEdit && (
        <CredentialReissue key={selected.id} user={selected} />
      )}
    </Card>
  );
}
