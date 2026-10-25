import { useState } from "react";
import { api } from "./api";
import { hasOperation } from "./permissions";
import { useApplicationMutation } from "./application-access";
import {
  ApplicationLevelMatrix,
  useAccessCatalog,
  type AccessRole,
  accessCommand,
} from "./application-levels";
import { DataLockControl, useDataLock } from "./data-lock";
import { Card, CommandForm, Field, Rows, State, useApp } from "./ui";

export function AccessRoles() {
  const { actor, lang } = useApp();
  const ar = lang === "ar";
  const catalog = useAccessCatalog();
  const [selected, setSelected] = useState<AccessRole | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState("");
  const mutable = useApplicationMutation("roles");
  const canCreate =
    mutable &&
    (actor?.applicationLevels
      ? (actor.applicationLevels.roles || 0) >= 2
      : hasOperation(actor, "users.create"));
  const saved = async (id?: string) => {
    const roles = await api<AccessRole[]>("/staff/access-roles");
    setSelected(roles.find((role) => role.id === id) || null);
    setCreating(false);
    catalog.roles.reload();
  };
  return (
    <>
      <Card title={ar ? "إدارة الأدوار" : "Role management"}>
        <label className="field">
          <span>{ar ? "بحث الأدوار" : "Search roles"}</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setCreating(true);
              setSelected(null);
            }}
          >
            {ar ? "دور جديد" : "New role"}
          </button>
        )}
        <State resource={catalog.roles}>
          <Rows
            emptyContext={search ? "accessRoleSearch" : "accessRoles"}
            rows={(catalog.roles.data || [])
              .filter((role) =>
                `${role.nameAr} ${role.nameEn} ${role.description}`
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )
              .map((role) => ({
                ...role,
                name: ar ? role.nameAr : role.nameEn || role.nameAr,
              }))}
            onSelect={(role) => {
              setSelected(role as AccessRole);
              setCreating(false);
            }}
            columns={[
              {
                key: "name",
                title: ar ? "الاسم" : "Name",
                render: (role) =>
                  ar ? role.nameAr : role.nameEn || role.nameAr,
              },
              { key: "description", title: ar ? "الوصف" : "Description" },
              {
                key: "assignedAccounts",
                title: ar ? "الحسابات المرتبطة" : "Linked accounts",
                render: (role) => role.assignedAccounts?.length || 0,
              },
            ]}
          />
        </State>
      </Card>
      {(selected || creating) && (
        <RoleDetails
          key={selected ? `${selected.id}:${selected.version}` : "new"}
          role={selected}
          catalog={catalog}
          onSaved={saved}
          onCancel={() => setCreating(false)}
        />
      )}
    </>
  );
}
function RoleDetails({
  role,
  catalog,
  onSaved,
  onCancel,
}: {
  role: AccessRole | null;
  catalog: ReturnType<typeof useAccessCatalog>;
  onSaved: (id?: string) => Promise<void>;
  onCancel: () => void;
}) {
  const { actor, lang, online, notify } = useApp();
  const ar = lang === "ar";
  const [levels, setLevels] = useState<Record<string, number>>(
    role?.levels || {},
  );
  const [formKey, setFormKey] = useState(0);
  const mutable = useApplicationMutation("roles");
  const lock = useDataLock(
    role
      ? { applicationId: "roles", resourceType: "role", resourceId: role.id }
      : null,
  );
  const may = (minimum: number, legacy: string) =>
    mutable &&
    (actor?.applicationLevels
      ? (actor.applicationLevels.roles || 0) >= minimum
      : hasOperation(actor, legacy));
  const canEdit = role ? may(3, "users.manage") : may(2, "users.create");
  const linked = role?.assignedAccounts || [];
  return (
    <Card
      title={
        role
          ? `${ar ? "الدور" : "Role"}: ${ar ? role.nameAr : role.nameEn || role.nameAr}`
          : ar
            ? "دور جديد"
            : "New role"
      }
    >
      {role && (
        <button
          type="button"
          disabled={!online}
          onClick={async () => {
            try {
              await onSaved(role.id);
              setLevels(role.levels || {});
              setFormKey((value) => value + 1);
            } catch (error) {
              notify((error as Error).message, true);
            }
          }}
        >
          {ar ? "إعادة تحميل القيم المحفوظة" : "Reload saved values"}
        </button>
      )}
      {role && (
        <div className="account-impact">
          <strong>
            {ar
              ? `الحسابات المتأثرة بالحفظ: ${linked.length}`
              : `Accounts affected by saving: ${linked.length}`}
          </strong>
          <p>
            {ar
              ? "تغيير الدور يحدّث وصول الحسابات المرتبطة بعد حفظ ناجح."
              : "Role changes update linked accounts after a successful save."}
          </p>
          {linked.map((account) => (
            <p key={account.id}>
              {account.name} ({account.username})
            </p>
          ))}
        </div>
      )}
      <CommandForm
        key={formKey}
        editFirst={!!role}
        recordClosed={lock.state?.closed}
        actionControls={role && <DataLockControl lock={lock} />}
        reset={false}
        disabled={
          !canEdit ||
          !lock.writable ||
          !catalog.applications.data ||
          !!catalog.applications.error
        }
        onCancel={() => {
          setLevels(role?.levels || {});
          setFormKey((value) => value + 1);
          if (!role) onCancel();
        }}
        onSubmit={async (values) => {
          const result = await accessCommand<AccessRole>(
            catalog.applications.data || [],
            ar,
            role ? `/staff/access-roles/${role.id}` : "/staff/access-roles",
            role ? "PUT" : "POST",
            {
              version: role?.version || 0,
              nameAr: values.nameAr,
              nameEn: values.nameEn,
              description: values.description,
              levels,
            },
          );
          await onSaved(result.id || role?.id);
          setFormKey((value) => value + 1);
        }}
      >
        <Field
          name="nameAr"
          label={ar ? "الاسم العربي" : "Arabic name"}
          defaultValue={role?.nameAr || ""}
          required
        />
        <Field
          name="nameEn"
          label={ar ? "الاسم الإنجليزي" : "English name"}
          defaultValue={role?.nameEn || ""}
        />
        <Field
          name="description"
          label={ar ? "الوصف" : "Description"}
          defaultValue={role?.description || ""}
        />
        <State resource={catalog.applications}>
          <ApplicationLevelMatrix
            applications={catalog.applications.data || []}
            levels={levels}
            onChange={setLevels}
          />
        </State>
      </CommandForm>
      {role && may(5, "users.delete") && (
        <>
          <CommandForm
            disabled={!lock.writable || linked.length > 0}
            submitLabel={ar ? "حذف الدور" : "Delete role"}
            onSubmit={async () => {
              await accessCommand(
                catalog.applications.data || [],
                ar,
                `/staff/access-roles/${role.id}`,
                "DELETE",
                {
                  version: role.version,
                },
              );
              await onSaved();
            }}
          >
            {null}
          </CommandForm>
          {linked.length > 0 && (
            <p className="muted">
              {ar
                ? "غيّر أدوار الحسابات المرتبطة أو افصلها قبل الحذف."
                : "Reassign or unlink these accounts before deleting the role."}
            </p>
          )}
        </>
      )}
    </Card>
  );
}
