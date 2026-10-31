import { fieldPlaceholder } from "./field-placeholder";
import { useState } from "react";
import { useApp, useResource, State } from "./ui";
import { api, ApiError, type Row } from "./api";
import "./account-levels.css";

export type ApplicationDefinition = {
  id: string;
  nameAr: string;
  nameEn: string;
  readOnly?: boolean;
};
export async function accessCommand<T = any>(
  applications: ApplicationDefinition[],
  ar: boolean,
  path: string,
  method: string,
  body: unknown,
): Promise<T> {
  try {
    return await api<T>(path, method, body);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const app = applications.find(
      (app) => app.id === error.details?.applicationId,
    );
    const accounts = error.details?.lockedAccounts;
    const context = [
      app ? (ar ? app.nameAr : app.nameEn) : error.details?.applicationId,
      Array.isArray(accounts)
        ? accounts
            .map((account) => `${account.name} (${account.username})`)
            .join(", ")
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
    if (context) error.message += ` — ${context}`;
    throw error;
  }
}
export type ApplicationAccess = {
  managed: boolean;
  version: number;
  roleId: string;
  roleName?: string;
  overrides: Record<string, number>;
  levels: Record<string, number>;
};
export type AccessRole = {
  id: string;
  nameAr: string;
  nameEn: string;
  description: string;
  version: number;
  levels: Record<string, number>;
  assignedAccounts: Row[];
};
export function useAccessCatalog() {
  const { actor } = useApp();
  const canReadRoles =
    !actor?.applicationLevels || (actor.applicationLevels.roles || 0) >= 1;
  const applications = useResource<ApplicationDefinition[]>(
    "/staff/access-applications",
  );
  const roles = useResource<AccessRole[]>(
    canReadRoles ? "/staff/access-roles" : null,
  );
  return { applications, roles, canReadRoles };
}
export const accessLevelLabel = (level: number, ar: boolean) =>
  (ar
    ? ["غير مسموح", "اطلاع فقط", "إدخال", "تعديل", "فتح", "حذف"]
    : ["Not allowed", "Read only", "Create", "Edit", "Reopen", "Delete"])[
    level
  ];

export function AccessRoleField({
  roles,
  value,
  onChange,
  disabled = false,
}: {
  roles: AccessRole[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  return (
    <label className="field">
      <span>{ar ? "الدور المرتبط" : "Access role"}</span>
      <select
        name="accessRole"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
      >
        <option value="">{ar ? "بدون دور" : "No role"}</option>
        {roles.map((role) => (
          <option key={role.id} value={role.id}>
            {ar ? role.nameAr : role.nameEn || role.nameAr}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ApplicationLevelMatrix({
  applications,
  levels,
  inherited,
  onChange,
  disabled = false,
}: {
  applications: ApplicationDefinition[];
  levels: Record<string, number>;
  inherited?: Record<string, number>;
  onChange: (levels: Record<string, number>) => void;
  disabled?: boolean;
}) {
  const { actor, lang } = useApp();
  const ar = lang === "ar";
  const [search, setSearch] = useState("");
  const effective = { ...inherited, ...levels };
  const permissionApplications = applications.filter(
    (app) => app.id !== "chat" && app.id !== "guardian-chat",
  );
  const selected = permissionApplications.filter(
    (app) => effective[app.id] > 0,
  ).length;
  return (
    <div className="wide application-level-matrix">
      <label className="field">
        <span>{ar ? "بحث التطبيقات" : "Search applications"}</span>
        <input
          placeholder={fieldPlaceholder(
            ar ? "بحث التطبيقات" : "Search applications",
            "search",
          )}
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <p className="muted">
        {ar
          ? `${selected} تطبيقات مسموحة. كل مستوى يشمل ما قبله داخل التطبيق نفسه.`
          : `${selected} applications allowed. Each level includes lower levels within that application.`}
      </p>
      <div className="application-level-rows">
        {permissionApplications
          .filter((app) =>
            `${app.nameAr} ${app.nameEn}`
              .toLowerCase()
              .includes(search.toLowerCase()),
          )
          .map((app) => {
            const value = Object.hasOwn(levels, app.id)
              ? String(levels[app.id])
              : inherited
                ? "inherit"
                : "0";
            const limit = actor?.applicationLevels
              ? actor.applicationLevels[app.id] || 0
              : 5;
            return (
              <div className="application-level-row" key={app.id}>
                <label className="field">
                  <span>{ar ? app.nameAr : app.nameEn}</span>
                  <select
                    aria-label={ar ? app.nameAr : app.nameEn}
                    value={value}
                    disabled={disabled}
                    onChange={(e) => {
                      const next = { ...levels };
                      if (e.target.value === "inherit") delete next[app.id];
                      else next[app.id] = Number(e.target.value);
                      onChange(next);
                    }}
                  >
                    {inherited && (
                      <option value="inherit">
                        {ar ? "اتباع الدور" : "Follow role"} —{" "}
                        {accessLevelLabel(inherited[app.id] || 0, ar)}
                      </option>
                    )}
                    {[0, 1, ...(app.readOnly ? [] : [2, 3, 4, 5])].map(
                      (level) => (
                        <option
                          key={level}
                          value={level}
                          disabled={level > limit}
                        >
                          {accessLevelLabel(level, ar)}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <small className="application-level-capabilities">
                  {accessLevelLabel(effective[app.id] || 0, ar)}
                  {(effective[app.id] || 0) >= 3 && !app.readOnly
                    ? ar
                      ? " · إغلاق البيانات"
                      : " · Close data"
                    : ""}
                </small>
              </div>
            );
          })}
      </div>
    </div>
  );
}

export function AccessCatalogState({
  catalog,
  children,
}: {
  catalog: ReturnType<typeof useAccessCatalog>;
  children: React.ReactNode;
}) {
  return (
    <State resource={catalog.applications}>
      {catalog.canReadRoles ? (
        <State resource={catalog.roles}>{children}</State>
      ) : (
        children
      )}
    </State>
  );
}
