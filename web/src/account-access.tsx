import { useEffect, useState } from "react";
import { api, parse, type Row } from "./api";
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

type WorkspaceRole = "" | "doctor" | "assistant" | "admin";
type AccountGroup = "team" | "administrators";
const doctorPermissions = [
  "patients.read",
  "appointments.manage",
  "visits.manage",
  "visits.intake",
  "clinical.read",
  "clinical.write",
  "clinical.sign",
  "clinical.restrict",
  "results.capture",
  "vaccinations.administer",
  "records.read",
  "records.print",
  "tasks.manage",
  "chat.use",
  "attachments.upload",
];
const assistantPermissions = [
  "patients.read",
  "patients.register",
  "guardians.manage",
  "appointments.manage",
  "visits.manage",
  "visits.intake",
  "results.capture",
  "tasks.manage",
  "payments.record",
  "payments.verify",
  "refunds.request",
  "chat.use",
  "attachments.upload",
];
const clinicalAssistantPermissions = [
  ...assistantPermissions,
  "vaccinations.administer",
];
const permissionLabels: Record<string, [string, string]> = {
  "patients.read": ["عرض ملفات المرضى", "View patient files"],
  "patients.register": [
    "تسجيل وتعديل بيانات المرضى",
    "Register and edit patients",
  ],
  "patients.merge": [
    "دمج ملفات المرضى المكررة",
    "Merge duplicate patient files",
  ],
  "guardians.manage": [
    "التحقق من أولياء الأمر وربط حساباتهم",
    "Verify and link guardian accounts",
  ],
  "appointments.manage": [
    "إدارة المواعيد والحجوزات",
    "Manage appointments and bookings",
  ],
  "visits.manage": [
    "إدارة الحضور والانتظار والغرفة",
    "Manage attendance, queue and room",
  ],
  "visits.intake": [
    "تسجيل القياسات عند الاستقبال",
    "Record intake measurements",
  ],
  "clinical.read": [
    "عرض السجل السريري والنمو",
    "View clinical records and growth",
  ],
  "clinical.write": [
    "كتابة التوثيق والوصفات وطلبات الفحوص",
    "Write notes, prescriptions and test orders",
  ],
  "clinical.sign": [
    "توقيع السجلات وإنهاء الزيارة سريرياً",
    "Sign records and finalize visits",
  ],
  "clinical.restrict": [
    "تقييد ظهور السجلات لولي الأمر",
    "Restrict guardian record visibility",
  ],
  "results.capture": ["تسجيل نتائج الفحوص", "Capture test results"],
  "vaccinations.administer": [
    "تنفيذ مهام التطعيم",
    "Complete vaccination tasks",
  ],
  "records.read": ["عرض مستندات السجل", "View record documents"],
  "records.print": ["طباعة السجلات الطبية", "Print medical records"],
  "tasks.manage": ["تنفيذ مهام المساعد", "Complete assistant tasks"],
  "stock.manage": ["إدارة المخزون وحركاته", "Manage inventory and movements"],
  "payments.record": [
    "تسجيل المدفوعات وإدارة الخزنة",
    "Record payments and manage the register",
  ],
  "payments.verify": [
    "مراجعة التحويلات وإثبات الدفع",
    "Review transfers and payment evidence",
  ],
  "refunds.request": ["طلب الاسترداد", "Request refunds"],
  "refunds.approve": ["اعتماد الاسترداد", "Approve refunds"],
  "refunds.execute": ["تنفيذ الاسترداد", "Execute refunds"],
  "chat.use": [
    "التواصل مع فريق العيادة وأولياء الأمر",
    "Chat with staff and guardians",
  ],
  "reports.read": ["عرض التقارير وتصديرها", "View and export reports"],
  "settings.manage": [
    "إدارة إعدادات العيادة والسياسات",
    "Manage clinic settings and policies",
  ],
  "users.manage": [
    "إدارة الحسابات وتفويض الصلاحيات",
    "Manage accounts and delegate access",
  ],
  "attachments.upload": [
    "رفع الملفات والمرفقات",
    "Upload files and attachments",
  ],
  "printing.manage": ["إدارة قوالب الطباعة", "Manage print layouts"],
  "backup.manage": [
    "إدارة النسخ الاحتياطية والاسترداد",
    "Manage backups and recovery",
  ],
  "growth.manage": [
    "إدارة المراجع المعتمدة للنمو",
    "Manage approved growth references",
  ],
};
const permissionGroups = [
  {
    ar: "المرضى والاستقبال",
    en: "Patients and reception",
    domains: ["patients", "guardians", "appointments", "visits"],
  },
  {
    ar: "الرعاية والسجل الطبي",
    en: "Care and medical records",
    domains: ["clinical", "results", "vaccinations", "records", "tasks"],
  },
  {
    ar: "المدفوعات والاسترداد",
    en: "Payments and refunds",
    domains: ["payments", "refunds"],
  },
  {
    ar: "التواصل والملفات",
    en: "Communication and files",
    domains: ["chat", "attachments"],
  },
  {
    ar: "الإدارة وإعدادات النظام",
    en: "Administration and configuration",
    domains: [
      "users",
      "settings",
      "printing",
      "growth",
      "backup",
      "reports",
      "stock",
    ],
  },
];
function roleLabel(role: WorkspaceRole, ar: boolean) {
  return {
    doctor: ar ? "طبيب" : "Doctor",
    assistant: ar ? "استقبال ومساعد" : "Reception and assistant",
    admin: ar ? "مدير النظام" : "System administrator",
    "": ar
      ? "حساب سابق؛ تحدد الصلاحيات مساحة العمل"
      : "Legacy account; workspace follows permissions",
  }[role];
}
function accountRole(account: Row): WorkspaceRole {
  return ["doctor", "assistant", "admin"].includes(account.workspaceRole)
    ? account.workspaceRole
    : "";
}
function accountPermissions(account: Row): string[] {
  const raw = parse(account.permissions);
  return Array.isArray(raw)
    ? raw.filter(
        (permission): permission is string => typeof permission === "string",
      )
    : [];
}
function PermissionFields({
  catalog,
  selected,
  onChange,
  disabled = false,
}: {
  catalog: string[];
  selected: string[];
  onChange: (permissions: string[]) => void;
  disabled?: boolean;
}) {
  const { actor, lang } = useApp();
  const ar = lang === "ar";
  return (
    <div className="wide account-permission-groups">
      {permissionGroups.map((group) => {
        const permissions = catalog.filter((p) =>
          group.domains.includes(p.split(".")[0]),
        );
        return permissions.length ? (
          <fieldset key={group.en} className="permission-group">
            <legend>{ar ? group.ar : group.en}</legend>
            <div className="permission-grid">
              {permissions.map((permission) => {
                const grantable = actor?.permissions.some(
                  (p) => p === "*" || p === permission,
                );
                return (
                  <label className="check" key={permission}>
                    <input
                      type="checkbox"
                      name="permissions"
                      value={permission}
                      checked={
                        selected.includes("*") || selected.includes(permission)
                      }
                      disabled={disabled || !grantable}
                      onChange={(event) => {
                        const finite = selected.includes("*")
                          ? catalog
                          : selected;
                        onChange(
                          event.target.checked
                            ? [...finite, permission]
                            : finite.filter((p) => p !== permission),
                        );
                      }}
                    />
                    <span>
                      {permissionLabels[permission]?.[ar ? 0 : 1] || permission}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null;
      })}
    </div>
  );
}
function RoleField({
  value,
  onChange,
  legacy = false,
  disabled = false,
  accountGroup,
}: {
  value: WorkspaceRole;
  onChange: (role: WorkspaceRole) => void;
  legacy?: boolean;
  disabled?: boolean;
  accountGroup?: AccountGroup;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  return (
    <label className="field">
      <span>{ar ? "مساحة عمل الحساب" : "Account workspace"}</span>
      <select
        name="workspaceRole"
        value={value}
        onChange={(event) => onChange(event.target.value as WorkspaceRole)}
        disabled={disabled}
      >
        {(accountGroup === "administrators"
          ? ["admin"]
          : accountGroup === "team"
            ? legacy
              ? ["", "doctor", "assistant"]
              : ["doctor", "assistant"]
            : legacy
              ? ["", "doctor", "assistant", "admin"]
              : ["doctor", "assistant", "admin"]
        ).map((role) => (
          <option key={role} value={role}>
            {roleLabel(role as WorkspaceRole, ar)}
          </option>
        ))}
      </select>
    </label>
  );
}
export function AccountAccess({
  accountGroup,
  view,
}: {
  accountGroup?: AccountGroup;
  view?: "accounts" | "new";
} = {}) {
  const { t, lang, actor, notify } = useApp();
  const ar = lang === "ar";
  const resource = useResource<Row[]>(view === "new" ? null : "/staff/users");
  const catalogResource = useResource<string[]>("/staff/permissions");
  const catalog = catalogResource.data || [];
  const [selected, setSelected] = useState<Row | null>(null);
  const [editRole, setEditRole] = useState<WorkspaceRole>("");
  const [editPermissions, setEditPermissions] = useState<string[]>([]);
  const [newRole, setNewRole] = useState<WorkspaceRole>(
    accountGroup === "administrators" ? "admin" : "assistant",
  );
  const [newPermissions, setNewPermissions] = useState<string[]>(
    accountGroup === "administrators" ? [] : assistantPermissions,
  );
  const [temporary, setTemporary] = useState("");
  useEffect(() => {
    setSelected(null);
    setTemporary("");
    setNewRole(accountGroup === "administrators" ? "admin" : "assistant");
    setNewPermissions(
      accountGroup === "administrators" ? [] : assistantPermissions,
    );
  }, [accountGroup, view]);
  const allowed = (p: string) =>
    actor?.permissions.some((own) => own === "*" || own === p);
  const preset = (role: WorkspaceRole | "clinicalAssistant") =>
    (role === "admin"
      ? catalog
      : role === "doctor"
        ? doctorPermissions
        : role === "clinicalAssistant"
          ? clinicalAssistantPermissions
          : assistantPermissions
    ).filter(
      (permission) => catalog.includes(permission) && allowed(permission),
    );
  const choose = (account: Row) => {
    if (!catalogResource.data) {
      notify(
        ar
          ? "انتظر تحميل صلاحيات الحساب."
          : "Wait for account permissions to load.",
        true,
      );
      return;
    }
    setSelected(account);
    setEditRole(accountRole(account));
    const permissions = accountPermissions(account);
    setEditPermissions(permissions);
  };
  const canEdit =
    !!selected &&
    selected.id !== actor?.id &&
    accountPermissions(selected).every(allowed);
  const team = (resource.data || []).filter(
    (account) => account.portal === "staff" && accountRole(account) !== "admin",
  );
  const administrators = (resource.data || []).filter(
    (account) => account.portal === "staff" && accountRole(account) === "admin",
  );
  const columns = [
    { key: "name", title: t("name") },
    { key: "username", title: t("username") },
    {
      key: "workspaceRole",
      title: ar ? "مساحة العمل" : "Workspace",
      render: (account: Row) => {
        const role = accountRole(account);
        return role
          ? roleLabel(role, ar)
          : roleLabel(
              accountPermissions(account).some(
                (p) => p === "*" || p === "clinical.write",
              )
                ? "doctor"
                : "assistant",
              ar,
            );
      },
    },
    {
      key: "active",
      title: t("status"),
      render: (account: Row) => (
        <Badge>{account.active ? "open" : "closed"}</Badge>
      ),
    },
  ];
  const roleNotice = (role: WorkspaceRole) =>
    role === "admin"
      ? ar
        ? "هذا الحساب مخصص لبوابة الإدارة. الصلاحيات الكاملة تتيح تفويض الفريق؛ المسمى وحده لا يمنح صلاحية."
        : "This account uses the administration portal. Full permissions allow team delegation; the role itself grants no access."
      : ar
        ? "مساحة العمل تحدد واجهة التشغيل. الوصول إلى الإدارة يحتاج صلاحياتها، وكل إجراء يخضع للصلاحيات المحددة أدناه."
        : "The workspace selects the operational interface. Administration requires its permissions, and every action follows the access selected below.";
  return (
    <>
      {view !== "new" && accountGroup !== "administrators" && (
        <Card title={ar ? "فريق العيادة" : "Clinic team"}>
          <State resource={resource}>
            <Rows rows={team} onSelect={choose} columns={columns} />
          </State>
        </Card>
      )}
      {view !== "new" && accountGroup !== "team" && (
        <Card
          title={ar ? "حسابات إدارة النظام" : "System administrator accounts"}
        >
          <p className="muted">
            {ar
              ? "حسابات مستقلة لإدارة العيادة والنظام."
              : "Separate accounts for clinic and system administration."}
          </p>
          <State resource={resource}>
            <Rows rows={administrators} onSelect={choose} columns={columns} />
          </State>
        </Card>
      )}
      {view !== "new" && selected && (
        <Card
          title={(ar ? "صلاحيات الحساب: " : "Account access: ") + selected.name}
        >
          {canEdit ? (
            <CommandForm
              editFirst
              editKey={selected.id}
              key={selected.id}
              reset={false}
              onSubmit={async (values) => {
                const access = {
                  permissions: editPermissions,
                  active: values.active === "true",
                  workspaceRole: editRole,
                };
                await api(
                  "/staff/users/" + selected.id + "/access",
                  "POST",
                  access,
                );
                setSelected({ ...selected, ...access });
              }}
            >
              <RoleField
                value={editRole}
                onChange={setEditRole}
                legacy
                accountGroup={accountGroup}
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
              <p className="wide callout">{roleNotice(editRole)}</p>
              {accountPermissions(selected).includes("*") && (
                <div className="wide callout">
                  {editPermissions.includes("*") ? (
                    <p>
                      {ar
                        ? "هذا الحساب القديم يحمل صلاحية شاملة. تغيير مساحة العمل أو الحالة يحافظ عليها. تعديل صلاحية أو تطبيق إعداد مقترح يستبدلها بالصلاحيات المحددة المعروضة."
                        : "This legacy account has wildcard access. Changing its workspace or status preserves it. Editing a permission or applying a preset replaces it with the listed permissions."}
                    </p>
                  ) : (
                    <>
                      <p>
                        {ar
                          ? "الحفظ سيستبدل الصلاحية الشاملة القديمة بالصلاحيات المحددة المختارة."
                          : "Saving will replace legacy wildcard access with the selected permissions."}
                      </p>
                      <p>
                        {ar
                          ? "لن يتمكن الحساب من إدارة حسابات أخرى لا تزال تحمل الصلاحية الشاملة."
                          : "The account will no longer be able to manage other accounts that still have wildcard access."}
                      </p>
                    </>
                  )}
                </div>
              )}
              <div className="wide">
                <button
                  type="button"
                  disabled={!editRole || !catalog.length}
                  onClick={() => setEditPermissions(preset(editRole))}
                >
                  {ar
                    ? "تطبيق الصلاحيات المقترحة لهذا الحساب"
                    : "Apply suggested permissions for this account"}
                </button>
                {editRole === "assistant" && (
                  <button
                    type="button"
                    disabled={!catalog.length}
                    onClick={() =>
                      setEditPermissions(preset("clinicalAssistant"))
                    }
                  >
                    {ar ? "مساعد سريري" : "Clinical assistant"}
                  </button>
                )}
              </div>
              <State resource={catalogResource}>
                <PermissionFields
                  catalog={catalog}
                  selected={editPermissions}
                  onChange={setEditPermissions}
                />
              </State>
            </CommandForm>
          ) : (
            <p className="callout">
              {selected.id === actor?.id
                ? ar
                  ? "لا يمكنك تغيير صلاحيات حسابك أو إيقافه من هنا."
                  : "You cannot change or disable your own account access here."
                : ar
                  ? "إدارة هذا الحساب تتطلب جميع الصلاحيات التي يحملها حالياً."
                  : "Managing this account requires every permission it currently holds."}
            </p>
          )}
          {canEdit && <CredentialReissue key={selected.id} user={selected} />}
        </Card>
      )}
      {view !== "accounts" && (
        <Card title={ar ? "حساب جديد" : "New account"}>
          <CommandForm
            onSubmit={async (values) => {
              if (!catalogResource.data)
                throw new Error(
                  ar
                    ? "انتظر تحميل صلاحيات الحساب."
                    : "Wait for account permissions to load.",
                );
              const result = await api("/staff/users", "POST", {
                portal: "staff",
                workspaceRole: newRole,
                username: values.username,
                name: values.name,
                phone: values.phone,
                password: values.password || undefined,
                temporary: !values.password,
                permissions: newPermissions.filter(
                  (permission) =>
                    catalog.includes(permission) && allowed(permission),
                ),
              });
              setTemporary(result.temporaryPassword || "");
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
                ? "أنشئ حساباً منفصلاً لكل فرد. تُنشأ حسابات أولياء الأمر من صفحة المرضى مع بيانات التحقق الفعلية."
                : "Create a separate account for each person. Guardian accounts are created on the patients page with actual verification details."}
            </p>
            <RoleField
              value={newRole}
              accountGroup={accountGroup}
              onChange={(role) => {
                setNewRole(role);
                setNewPermissions(preset(role));
              }}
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
            <p className="wide callout">{roleNotice(newRole)}</p>
            <div className="wide">
              <button
                type="button"
                disabled={!catalog.length}
                onClick={() => setNewPermissions(preset(newRole))}
              >
                {ar
                  ? "تطبيق الصلاحيات المقترحة لهذا الحساب"
                  : "Apply suggested permissions for this account"}
              </button>
              {newRole === "assistant" && (
                <button
                  type="button"
                  disabled={!catalog.length}
                  onClick={() => setNewPermissions(preset("clinicalAssistant"))}
                >
                  {ar ? "مساعد سريري" : "Clinical assistant"}
                </button>
              )}
            </div>
            <State resource={catalogResource}>
              <PermissionFields
                catalog={catalog}
                selected={newPermissions}
                onChange={setNewPermissions}
              />
            </State>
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
