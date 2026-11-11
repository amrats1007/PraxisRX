import { useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Layers3,
  LockKeyhole,
  Settings2,
  Stethoscope,
  UserRound,
  Users,
} from "lucide-react";
import type { Actor } from "./api";
import type { ApplicationDefinition } from "./application-levels";
import {
  applicationScopeResources,
  systemRolePermissionGroups,
} from "./system-role-permission-groups";
import { workspacePageTitle } from "./workspace-model";
import { useApp } from "./ui";

const workspaceIcons: Record<string, typeof Layers3> = {
  doctor: Stethoscope,
  reception: Users,
  administration: Settings2,
  family: UserRound,
};

export function SystemRolePermissions({
  applications,
  levels,
  onChange,
  applicationScopes = {},
  onScopeChange = () => {},
  disabled = false,
  guardian = false,
  showCaption = true,
  toolbarTarget,
  note,
}: {
  applications: ApplicationDefinition[];
  levels: Record<string, number>;
  onChange: (levels: Record<string, number>) => void;
  applicationScopes?: Record<string, Record<string, number>>;
  onScopeChange?: (scopes: Record<string, Record<string, number>>) => void;
  disabled?: boolean;
  guardian?: boolean;
  showCaption?: boolean;
  toolbarTarget?: HTMLDivElement | null;
  note?: ReactNode;
}) {
  const { actor, lang, t } = useApp();
  const ar = lang === "ar";
  const headingId = useId();
  const previousScopes = useRef<Record<string, Record<string, number>>>({});
  const [expandedWorkspaces, setExpandedWorkspaces] = useState<
    Record<string, boolean>
  >({});
  const [expandedApplications, setExpandedApplications] = useState<
    Record<string, boolean>
  >({});
  const groups = systemRolePermissionGroups(applications, {
    ar,
    applicationTitle: (id) => workspacePageTitle(id, lang, t),
  });
  const changeLevel = (id: string, value: number) =>
    onChange({ ...levels, [id]: value });
  const rowProps = { levels, guardian, onChange: changeLevel, disabled };
  const changeExpansion = (open: boolean) => {
    setExpandedWorkspaces(
      Object.fromEntries(groups.map((group) => [group.id, open])),
    );
    setExpandedApplications(
      Object.fromEntries(
        groups.flatMap((group) =>
          group.applications.map((app) => [`${group.id}-${app.id}`, open]),
        ),
      ),
    );
  };
  const anythingExpanded = Object.values(expandedWorkspaces).some(Boolean);
  const everythingExpanded = groups.every(
    (group) =>
      expandedWorkspaces[group.id] &&
      group.applications.every(
        (app) => expandedApplications[`${group.id}-${app.id}`],
      ),
  );
  const toolbar = (
    <div className="system-role-permissions-toolbar">
      {showCaption && (
        <span className="system-role-permissions-caption">
          <Layers3 size={17} aria-hidden="true" />
          {ar ? "الصلاحيات حسب مساحة العمل" : "Permissions by workspace"}
        </span>
      )}
      {note && <p className="system-role-permissions-note">{note}</p>}
      <div className="system-role-disclosure-actions">
        <button
          type="button"
          disabled={everythingExpanded}
          onClick={() => changeExpansion(true)}
        >
          <ChevronsUpDown size={16} aria-hidden="true" />
          {ar ? "توسيع الكل" : "Expand all"}
        </button>
        <button
          type="button"
          disabled={!anythingExpanded}
          onClick={() => changeExpansion(false)}
        >
          <ChevronsDownUp size={16} aria-hidden="true" />
          {ar ? "طي الكل" : "Collapse all"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="system-role-permissions">
      {toolbarTarget ? createPortal(toolbar, toolbarTarget) : toolbar}
      {groups.map((workspace) => {
        const WorkspaceIcon = workspaceIcons[workspace.id] || Layers3;
        const total =
          workspace.applications.length || workspace.permissions.length;
        const active = workspace.applications.length
          ? workspace.applications.filter((app) =>
              app.permissions.some(
                (permission) =>
                  (applicationScopes[`${workspace.id}/${app.id}`]?.[
                    permission.id
                  ] || 0) > 0,
              ),
            ).length
          : workspace.permissions.filter(
              (permission) => (levels[permission.id] || 0) > 0,
            ).length;
        return (
          <section
            className="system-role-workspace"
            key={workspace.id}
            aria-labelledby={`${headingId}-${workspace.id}`}
          >
            <details
              className="system-role-workspace-disclosure"
              open={expandedWorkspaces[workspace.id] ?? false}
              onToggle={(event) => {
                const open = event.currentTarget.open;
                setExpandedWorkspaces((current) =>
                  current[workspace.id] === open
                    ? current
                    : { ...current, [workspace.id]: open },
                );
              }}
            >
              <summary
                aria-expanded={expandedWorkspaces[workspace.id] ?? false}
                aria-controls={`${headingId}-${workspace.id}-applications`}
              >
                <span className="system-role-workspace-icon" aria-hidden="true">
                  <WorkspaceIcon size={21} />
                </span>
                <div className="system-role-workspace-heading">
                  <h4 id={`${headingId}-${workspace.id}`}>{workspace.title}</h4>
                  <small>
                    {workspace.applications.length
                      ? ar
                        ? "التطبيقات ومستويات الوصول"
                        : "Applications and access levels"
                      : ar
                        ? "الخدمات المتاحة لهذا الدور"
                        : "Features available to this role"}
                  </small>
                </div>
                <span className="system-role-workspace-count">
                  <bdi>
                    {active} / {total}
                  </bdi>
                  <span>{ar ? "فعّال" : "enabled"}</span>
                </span>
                <ChevronDown
                  className="system-role-workspace-chevron"
                  size={20}
                  aria-hidden="true"
                />
              </summary>
              <div id={`${headingId}-${workspace.id}-applications`}>
                {workspace.applications.length > 0 ? (
                  <div className="system-role-application-list">
                    {workspace.applications.map((app) => {
                      const applicationKey = `${workspace.id}-${app.id}`;
                      const scope = `${workspace.id}/${app.id}`;
                      const scopeLevels = applicationScopes[scope] || {};
                      const selected = app.permissions.some(
                        (permission) => (scopeLevels[permission.id] || 0) > 0,
                      );
                      const canSelect = app.permissions.some(
                        (permission) =>
                          permissionLimit(actor, permission, guardian, scope) >
                          0,
                      );
                      const expanded =
                        expandedApplications[applicationKey] ?? false;
                      return (
                        <section
                          className="system-role-application"
                          key={app.id}
                          aria-labelledby={`${headingId}-${workspace.id}-${app.id}`}
                        >
                          <details
                            className="system-role-application-disclosure"
                            open={expanded}
                            onToggle={(event) => {
                              const open = event.currentTarget.open;
                              setExpandedApplications((current) =>
                                current[applicationKey] === open
                                  ? current
                                  : { ...current, [applicationKey]: open },
                              );
                            }}
                          >
                            <summary
                              aria-expanded={expanded}
                              aria-controls={`${headingId}-${applicationKey}-permissions`}
                            >
                              <ApplicationSelection
                                compact
                                name={app.title}
                                checked={selected}
                                disabled={disabled || !canSelect}
                                onChange={(checked) => {
                                  if (!checked)
                                    previousScopes.current[scope] = {
                                      ...scopeLevels,
                                    };
                                  const previous =
                                    previousScopes.current[scope];
                                  const next = Object.fromEntries(
                                    (
                                      applicationScopeResources[scope] || []
                                    ).map((id) => {
                                      const permission = app.permissions.find(
                                        (permission) => permission.id === id,
                                      );
                                      return [
                                        id,
                                        checked && permission
                                          ? Math.min(
                                              previous ? previous[id] || 0 : 1,
                                              permissionLimit(
                                                actor,
                                                permission,
                                                guardian,
                                                scope,
                                              ),
                                            )
                                          : 0,
                                      ];
                                    }),
                                  );
                                  onScopeChange({
                                    ...applicationScopes,
                                    [scope]: next,
                                  });
                                }}
                              />
                              <h5 id={`${headingId}-${workspace.id}-${app.id}`}>
                                {app.title}
                              </h5>
                              <span
                                className="system-role-application-state"
                                data-enabled={selected}
                              >
                                {selected
                                  ? ar
                                    ? "فعّال"
                                    : "Enabled"
                                  : ar
                                    ? "غير فعّال"
                                    : "Disabled"}
                              </span>
                              <ChevronDown
                                className="system-role-application-chevron"
                                size={18}
                                aria-hidden="true"
                              />
                            </summary>
                            <div
                              id={`${headingId}-${applicationKey}-permissions`}
                            >
                              <PermissionRows
                                applications={app.permissions}
                                {...rowProps}
                                disabled={disabled || !selected}
                                scope={scope}
                                levels={scopeLevels}
                                onChange={(id, value) => {
                                  onScopeChange({
                                    ...applicationScopes,
                                    [scope]: {
                                      ...applicationScopes[scope],
                                      [id]: value,
                                    },
                                  });
                                }}
                              />
                            </div>
                          </details>
                        </section>
                      );
                    })}
                  </div>
                ) : (
                  <PermissionRows
                    applications={workspace.permissions}
                    {...rowProps}
                  />
                )}
              </div>
            </details>
          </section>
        );
      })}
    </div>
  );
}

function PermissionRows({
  applications,
  levels,
  onChange,
  guardian,
  scope,
  disabled,
}: {
  applications: ApplicationDefinition[];
  levels: Record<string, number>;
  onChange: (id: string, value: number) => void;
  guardian: boolean;
  scope?: string;
  disabled: boolean;
}) {
  const { actor, lang } = useApp();
  const previousLevels = useRef<Record<string, number>>({});
  const ar = lang === "ar";
  const labels = ar
    ? ["الاطلاع فقط", "إدخال", "تعديل", "فتح", "حذف"]
    : ["Read only", "Create", "Edit", "Reopen", "Delete"];
  return (
    <div className="system-role-permission-rows">
      {applications.map((app) => {
        const name = ar ? app.nameAr : app.nameEn;
        const limit = permissionLimit(actor, app, guardian, scope);
        return (
          <div className="system-role-permission-row" key={app.id}>
            <div className="system-role-permission-name">
              <strong>
                {scope ? (
                  name
                ) : (
                  <ApplicationSelection
                    name={name}
                    checked={(levels[app.id] || 0) > 0}
                    disabled={disabled || limit < 1}
                    onChange={(checked) => {
                      if (!checked)
                        previousLevels.current[app.id] = levels[app.id];
                      onChange(
                        app.id,
                        checked
                          ? Math.min(previousLevels.current[app.id] || 1, limit)
                          : 0,
                      );
                    }}
                  />
                )}
              </strong>
            </div>
            <label
              className="field system-role-permission-field"
              data-fixed={disabled}
            >
              {disabled && (
                <LockKeyhole
                  className="system-role-permission-lock"
                  size={14}
                  aria-hidden="true"
                />
              )}
              <select
                aria-label={name}
                value={levels[app.id] || ""}
                disabled={disabled || limit < 1 || (!scope && !levels[app.id])}
                onChange={(event) =>
                  onChange(app.id, Number(event.target.value))
                }
              >
                {!levels[app.id] && (
                  <option value="" disabled hidden>
                    {ar ? "اختر الصلاحية" : "Choose permission"}
                  </option>
                )}
                {labels.map((label, index) => (
                  <option
                    key={index + 1}
                    value={index + 1}
                    disabled={index + 1 > limit}
                  >
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        );
      })}
    </div>
  );
}

function permissionLimit(
  actor: Actor | null,
  app: ApplicationDefinition,
  guardian: boolean,
  scope?: string,
) {
  if (guardian) return 1;
  return Math.min(
    app.readOnly ? 1 : 5,
    scope && actor?.applicationScopesConfigured
      ? actor.applicationScopes?.[scope]?.[app.id] || 0
      : actor?.applicationLevels
        ? actor.applicationLevels[app.id] || 0
        : 5,
  );
}

function ApplicationSelection({
  name,
  compact = false,
  checked,
  disabled,
  onChange,
}: {
  name: string;
  compact?: boolean;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className="system-role-application-selection"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <input
        type="checkbox"
        aria-label={name}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {!compact && <span>{name}</span>}
    </label>
  );
}
