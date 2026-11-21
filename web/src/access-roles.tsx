import { useId, useState } from "react";
import {
  ChevronRight,
  LockKeyhole,
  Plus,
  ShieldCheck,
  Stethoscope,
  UserRound,
  Users,
} from "lucide-react";
import { type Row } from "./api";
import { hasOperation } from "./permissions";
import { useApplicationMutation } from "./application-access";
import {
  accessCommand,
  type ApplicationDefinition,
} from "./application-levels";
import { DataLockControl, useDataLock } from "./data-lock";
import { AdministrationEditorLayout } from "./administration-design";
import { Card, CommandForm, Field, State, useApp, useResource } from "./ui";
import { SystemRolePermissions } from "./system-role-permissions";
import { seedApplicationScopes } from "./system-role-permission-groups";
import { ActionButton } from "./action-button";
import Modal from "./modal";
import "./system-roles.css";

export type SystemRole = {
  id: string;
  baseRole?: "doctor" | "assistant" | "admin" | "guardian";
  protected?: boolean;
  inUse?: boolean;
  nameAr: string;
  nameEn: string;
  description: string;
  version: number;
  configured: boolean;
  levels: Record<string, number>;
  applicationScopes?: Record<string, Record<string, number>>;
  applicationScopesConfigured?: boolean;
  applications: ApplicationDefinition[];
  assignedAccounts: Row[];
};

const roleOrder = ["admin", "guardian", "doctor", "assistant"];
const roleIcons = {
  doctor: Stethoscope,
  assistant: Users,
  admin: ShieldCheck,
  guardian: UserRound,
};
const roleDescriptions = {
  doctor: [
    "الكشف والسجلات الطبية ومتابعة المرضى",
    "Consultations, medical records and patient follow-up",
  ],
  assistant: [
    "الحجز والاستقبال وخدمة المرضى",
    "Booking, reception and patient services",
  ],
  admin: [
    "إدارة النظام والحسابات والإعدادات",
    "System, account and settings administration",
  ],
  guardian: [
    "بوابة ولي الأمر والأطفال المرتبطون بالحساب",
    "Guardian portal and children linked to the account",
  ],
};

export function AccessRoles() {
  const { actor, lang } = useApp();
  const ar = lang === "ar";
  const resource = useResource<SystemRole[]>("/staff/system-roles");
  const [selectedId, setSelectedId] = useState<SystemRole["id"]>("admin");
  const [creating, setCreating] = useState(false);
  const mutable = useApplicationMutation("roles");
  const canCreate =
    mutable &&
    (actor?.applicationLevels
      ? (actor.applicationLevels.roles || 0) >= 2
      : hasOperation(actor, "users.create"));
  const rank = (role: SystemRole) =>
    roleOrder.includes(role.id) ? roleOrder.indexOf(role.id) : roleOrder.length;
  const roles = [...(resource.data || [])].sort((a, b) => rank(a) - rank(b));
  const selected = roles.find((role) => role.id === selectedId);
  const saved = async (id?: string) => {
    if (id) setSelectedId(id);
    setCreating(false);
    resource.reload();
  };
  return (
    <State resource={resource}>
      <AdministrationEditorLayout
        className="system-roles"
        navigation={
          <Card className="system-role-sidebar">
            {canCreate && (
              <button
                className="system-role-create"
                type="button"
                onClick={() => setCreating(true)}
              >
                <Plus size={18} aria-hidden="true" />
                {ar ? "دور جديد" : "New Role"}
              </button>
            )}
            <div
              className="system-role-navigation"
              role="group"
              aria-label={ar ? "أدوار النظام" : "System Roles"}
            >
              {roles.map((role) => {
                const kind = (role.baseRole ||
                  role.id) as keyof typeof roleIcons;
                const Icon = roleIcons[kind] || Users;
                const name = ar ? role.nameAr : role.nameEn;
                return (
                  <button
                    type="button"
                    key={role.id}
                    aria-label={name}
                    aria-pressed={!creating && selected?.id === role.id}
                    onClick={() => {
                      setSelectedId(role.id);
                      setCreating(false);
                    }}
                  >
                    <span className="system-role-navigation-icon">
                      <Icon size={22} aria-hidden="true" />
                    </span>
                    <span className="system-role-navigation-copy">
                      <strong>{name}</strong>
                      <small>
                        {
                          (roleDescriptions[kind] ||
                            roleDescriptions.assistant)[ar ? 0 : 1]
                        }
                      </small>
                    </span>
                    <ChevronRight
                      className="system-role-navigation-chevron"
                      size={17}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </Card>
        }
      >
        {creating ? (
          <NewRole
            applications={
              roles.find((role) => role.id !== "guardian")?.applications || []
            }
            onSaved={saved}
            onCancel={() => setCreating(false)}
          />
        ) : selected ? (
          <RoleDetails
            key={`${selected.id}:${selected.version}`}
            role={selected}
            onSaved={saved}
            onDeleted={() => saved("admin")}
          />
        ) : (
          <Card className="system-role-empty">
            <ShieldCheck size={36} aria-hidden="true" />
            <h2>
              {ar
                ? "اختر دورًا لعرض صلاحياته"
                : "Select a Role to View Its Permissions"}
            </h2>
            <p className="muted">
              {ar
                ? "اختر أحد الأدوار من القائمة لعرض التطبيقات المتاحة له ومستويات الوصول."
                : "Choose a role from the list to view its available applications and access levels."}
            </p>
          </Card>
        )}
      </AdministrationEditorLayout>
    </State>
  );
}

function RoleDetails({
  role,
  onSaved,
  onDeleted,
}: {
  role: SystemRole;
  onSaved: () => Promise<void>;
  onDeleted: () => Promise<void>;
}) {
  const { actor, lang, online } = useApp();
  const ar = lang === "ar";
  const [levels, setLevels] = useState(role.levels);
  const fixedRole = role.id === "admin";
  const [applicationScopes, setApplicationScopes] = useState(() =>
    seedApplicationScopes(
      role.levels,
      role.applicationScopes,
      role.applicationScopesConfigured,
    ),
  );
  const [formKey, setFormKey] = useState(0);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const accountsDialogId = useId();
  const accountsLabel = ar ? "الحسابات المرتبطة" : "Linked Accounts";
  const mutable = useApplicationMutation("roles");
  const canEdit =
    mutable &&
    (role.id !== "guardian" ||
      (actor?.applicationLevels
        ? (actor.applicationLevels.guardians || 0) >= 3
        : hasOperation(actor, "guardians.manage"))) &&
    (actor?.applicationLevels
      ? (actor.applicationLevels.roles || 0) >= 3
      : hasOperation(actor, "users.manage"));
  const lock = useDataLock(
    fixedRole || role.id === "guardian"
      ? null
      : {
          applicationId: "roles",
          resourceType: "system-role",
          resourceId: role.id,
        },
  );
  const guardian = role.id === "guardian";
  const RoleIcon =
    roleIcons[(role.baseRole || role.id) as keyof typeof roleIcons] || Users;
  const protectedRole = role.id === "admin" || guardian || role.protected;
  const workspace = role.baseRole || role.id;
  const workspaceLabel =
    workspace === "doctor"
      ? ar
        ? "مساحة الطبيب"
        : "Doctor Workspace"
      : workspace === "assistant"
        ? ar
          ? "مساحة الاستقبال"
          : "Reception Workspace"
        : workspace === "guardian"
          ? ar
            ? "بوابة ولي الأمر"
            : "Guardian Portal"
          : ar
            ? "مساحة الإدارة"
            : "Administration Workspace";
  const inUse = role.inUse ?? role.assignedAccounts.length > 0;
  const canDelete =
    mutable &&
    (actor?.applicationLevels
      ? (actor.applicationLevels.roles || 0) >= 5
      : hasOperation(actor, "users.delete"));
  const identityFields = (
    <>
      <Field
        name="nameAr"
        label={ar ? "اسم الدور بالعربية" : "Arabic Role Name"}
        defaultValue={role.nameAr}
        readOnly={protectedRole}
        required={!protectedRole}
        maxLength={80}
      />
      <Field
        name="nameEn"
        label={ar ? "اسم الدور بالإنجليزية" : "English Role Name"}
        defaultValue={role.nameEn}
        readOnly={protectedRole}
        maxLength={250}
      />
      <div className="wide system-role-workspace-field">
        <Field
          name="roleWorkspace"
          label={ar ? "مساحة العمل" : "Workspace"}
          defaultValue={workspaceLabel}
          readOnly
        />
      </div>
    </>
  );
  const permissions = (
    <fieldset
      key={`permissions-${formKey}`}
      disabled={fixedRole || !editing || !online || !canEdit || !lock.writable}
    >
      <div className="wide admin-section">
        {/* Shared role permissions are explained where they are managed. */}
        <div className="callout system-role-shared-note">
          <p>
            {ar
              ? "تُطبَّق صلاحيات هذا الدور المشتركة تلقائيًا على جميع حساباته، الحالية والجديدة."
              : "This role's shared permissions apply automatically to all its current and future accounts."}
          </p>
        </div>
        <SystemRolePermissions
          applications={role.applications}
          levels={levels}
          onChange={setLevels}
          applicationScopes={applicationScopes}
          onScopeChange={setApplicationScopes}
          guardian={guardian}
          disabled={fixedRole}
        />
      </div>
    </fieldset>
  );
  return (
    <Card
      className="system-role-details"
      title={
        <span className="system-role-heading">
          <span className="system-role-heading-icon" aria-hidden="true">
            <RoleIcon size={24} />
          </span>
          <span>{`${ar ? "صلاحيات الدور" : "Role Permissions"}: ${ar ? role.nameAr : role.nameEn}`}</span>
        </span>
      }
      aside={
        <ActionButton
          action="open"
          className="system-role-accounts-button"
          icon={<Users size={20} aria-hidden="true" />}
          type="button"
          aria-label={accountsLabel}
          data-tooltip={accountsLabel}
          aria-haspopup="dialog"
          aria-expanded={accountsOpen}
          aria-controls={accountsOpen ? accountsDialogId : undefined}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            setAccountsOpen(true);
          }}
        >
          <span>{accountsLabel}</span>
          <span className="system-role-account-count" aria-hidden="true">
            {role.assignedAccounts.length}
          </span>
        </ActionButton>
      }
    >
      <div className="system-role-context" data-fixed={fixedRole}>
        <span className="system-role-kind">
          {fixedRole ? (
            <LockKeyhole size={15} aria-hidden="true" />
          ) : (
            <ShieldCheck size={15} aria-hidden="true" />
          )}
          {fixedRole
            ? ar
              ? "دور ثابت"
              : "Fixed Role"
            : roleOrder.includes(role.id)
              ? ar
                ? "دور أساسي"
                : "Built-in Role"
              : ar
                ? "دور مخصص"
                : "Custom Role"}
        </span>
        <p>
          {guardian
            ? ar
              ? "حدد التطبيقات المتاحة لولي الأمر للاطلاع على بيانات الأطفال المرتبطين بالحساب."
              : "Choose the guardian's available applications for children linked to the account."
            : fixedRole
              ? ar
                ? "صلاحيات ثابتة بأعلى مستوى متاح لكل تطبيق."
                : "Fixed permissions at the highest available level for each application."
              : ar
                ? "حدد التطبيقات المتاحة ومستوى الوصول داخل كل مساحة عمل."
                : "Choose available applications and access levels in each workspace."}
        </p>
      </div>
      {accountsOpen && (
        <Modal
          id={accountsDialogId}
          className="system-role-accounts-dialog"
          title={`${accountsLabel}: ${ar ? role.nameAr : role.nameEn}`}
          titleIcon={<Users size={20} aria-hidden="true" />}
          titleBadge={
            <span className="system-role-accounts-total" aria-hidden="true">
              <bdi>{role.assignedAccounts.length}</bdi>
            </span>
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setAccountsOpen(false)}
        >
          {role.assignedAccounts.length ? (
            <div className="system-role-accounts-list">
              <table className="system-role-accounts-table">
                <thead>
                  <tr>
                    <th scope="col">
                      {ar ? "الاسم بالعربية" : "Name in Arabic"}
                    </th>
                    <th scope="col">
                      {ar ? "الاسم بالانجليزية" : "Name in English"}
                    </th>
                    <th scope="col">{ar ? "البريد الإلكتروني" : "Email"}</th>
                    <th scope="col">{ar ? "رقم الهاتف" : "Phone Number"}</th>
                  </tr>
                </thead>
                <tbody>
                  {role.assignedAccounts.map((account) => (
                    <tr key={account.id}>
                      <td>
                        <span className="system-role-account-identity">
                          <bdi>{account.name}</bdi>
                        </span>
                      </td>
                      <td>
                        <bdi>{account.nameEn || "—"}</bdi>
                      </td>
                      <td>
                        <bdi className="system-role-account-latin" dir="ltr">
                          {account.email || "—"}
                        </bdi>
                      </td>
                      <td>
                        <bdi className="system-role-account-latin" dir="ltr">
                          {account.phone || "—"}
                        </bdi>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="system-role-accounts-empty">
              <span
                className="system-role-accounts-empty-icon"
                aria-hidden="true"
              >
                <Users size={28} />
              </span>
              <p className="muted">
                {ar
                  ? "لا توجد حسابات مرتبطة يمكنك عرضها."
                  : "No linked accounts are available to view."}
              </p>
            </div>
          )}
        </Modal>
      )}
      {fixedRole ? (
        <div className="form-grid">
          <fieldset>{identityFields}</fieldset>
        </div>
      ) : (
        <CommandForm
          key={formKey}
          editFirst
          reset={false}
          minimumLevel={3}
          recordClosed={lock.state?.closed}
          actionControls={
            guardian ? undefined : <DataLockControl lock={lock} />
          }
          actionsTarget={actionsTarget}
          disabled={!canEdit || !lock.writable}
          onEditingChange={setEditing}
          onCancel={() => {
            setLevels(role.levels);
            setApplicationScopes(
              seedApplicationScopes(
                role.levels,
                role.applicationScopes,
                role.applicationScopesConfigured,
              ),
            );
            setFormKey((value) => value + 1);
          }}
          onSubmit={async (values) => {
            await accessCommand(
              role.applications,
              ar,
              `/staff/system-roles/${role.id}`,
              "PUT",
              {
                version: role.version,
                levels,
                ...(!protectedRole
                  ? { nameAr: values.nameAr, nameEn: values.nameEn }
                  : {}),
                ...(guardian ? {} : { applicationScopes }),
              },
            );
            await onSaved();
          }}
        >
          {identityFields}
        </CommandForm>
      )}
      {permissions}
      {!protectedRole && canDelete && (
        <CommandForm
          submitAction="delete"
          actionsTarget={actionsTarget}
          minimumLevel={5}
          disabled={!lock.writable || inUse}
          submitLabel={ar ? "حذف" : "Delete"}
          onSubmit={async () => {
            await accessCommand(
              role.applications,
              ar,
              `/staff/system-roles/${role.id}`,
              "DELETE",
              { version: role.version },
            );
            await onDeleted();
          }}
        >
          {inUse && (
            <p className="muted wide">
              {ar
                ? "انقل الحسابات المرتبطة إلى دور آخر قبل حذف هذا الدور."
                : "Reassign linked accounts to another role before deleting this role."}
            </p>
          )}
        </CommandForm>
      )}
      {!fixedRole && (
        <div className="system-role-actions" ref={setActionsTarget} />
      )}
    </Card>
  );
}

function NewRole({
  applications,
  onSaved,
  onCancel,
}: {
  applications: ApplicationDefinition[];
  onSaved: (id: string) => Promise<void>;
  onCancel: () => void;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [scopes, setScopes] = useState(() => seedApplicationScopes({}));
  return (
    <Card
      title={ar ? "دور جديد" : "New Role"}
      className="system-role-details system-role-new"
      aside={
        <p className="system-role-intro">
          {ar
            ? "حدد اسم الدور ومساحة العمل، ثم اختر التطبيقات وصلاحياتها."
            : "Name the role and choose a workspace, then set its applications and permissions."}
        </p>
      }
    >
      <CommandForm
        submitAction="save"
        reset={false}
        minimumLevel={2}
        submitLabel={ar ? "حفظ" : "Save"}
        showCancel
        onCancel={onCancel}
        onSubmit={async (values) => {
          const result = await accessCommand(
            applications,
            ar,
            "/staff/system-roles",
            "POST",
            {
              nameAr: values.nameAr,
              nameEn: values.nameEn,
              baseRole: values.baseRole,
              levels,
              applicationScopes: scopes,
            },
          );
          await onSaved(result.id);
        }}
      >
        <Field
          name="nameAr"
          label={ar ? "اسم الدور بالعربية" : "Arabic Role Name"}
          required
          maxLength={80}
        />
        <Field
          name="nameEn"
          label={ar ? "اسم الدور بالإنجليزية" : "English Role Name"}
          maxLength={250}
        />
        <Field
          name="baseRole"
          label={ar ? "مساحة العمل" : "Workspace"}
          required
          defaultValue="assistant"
          options={[
            {
              value: "doctor",
              label: ar ? "مساحة الطبيب" : "Doctor Workspace",
            },
            {
              value: "assistant",
              label: ar ? "مساحة الاستقبال" : "Reception Workspace",
            },
          ]}
        />
        <div className="wide">
          <SystemRolePermissions
            applications={applications}
            levels={levels}
            onChange={setLevels}
            applicationScopes={scopes}
            onScopeChange={setScopes}
            note={
              ar
                ? "تُطبَّق صلاحيات هذا الدور المشتركة تلقائيًا على جميع حساباته، الحالية والجديدة."
                : "This role's shared permissions apply automatically to all its current and future accounts."
            }
          />
        </div>
      </CommandForm>
    </Card>
  );
}
