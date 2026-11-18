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
  applicationScopeLevel,
  systemRolePermissionGroups,
  uniformApplicationScope,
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
  const [expandedWorkspaces, setExpandedWorkspaces] = useState<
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
  };
  const anythingExpanded = Object.values(expandedWorkspaces).some(Boolean);
  const everythingExpanded = groups.every(
    (group) => expandedWorkspaces[group.id],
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
          ? workspace.applications.filter(
              (app) =>
                applicationScopeLevel(
                  applicationScopes[`${workspace.id}/${app.id}`],
                ) > 0,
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
                  // Each application is granted as a whole with one level.
                  <PermissionRows
                    {...rowProps}
                    applications={workspace.applications.map((app) => ({
                      id: app.id,
                      nameAr: app.title,
                      nameEn: app.title,
                    }))}
                    levels={Object.fromEntries(
                      workspace.applications.map((app) => [
                        app.id,
                        applicationScopeLevel(
                          applicationScopes[`${workspace.id}/${app.id}`],
                        ),
                      ]),
                    )}
                    limits={Object.fromEntries(
                      workspace.applications.map((app) => [
                        app.id,
                        Math.min(
                          ...app.permissions.map((permission) =>
                            permissionLimit(
                              actor,
                              permission,
                              guardian,
                              `${workspace.id}/${app.id}`,
                            ),
                          ),
                        ),
                      ]),
                    )}
                    onChange={(id, value) => {
                      const scope = `${workspace.id}/${id}`;
                      onScopeChange({
                        ...applicationScopes,
                        [scope]: uniformApplicationScope(scope, value),
                      });
                    }}
                  />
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
  limits,
  disabled,
}: {
  applications: ApplicationDefinition[];
  levels: Record<string, number>;
  onChange: (id: string, value: number) => void;
  guardian: boolean;
  /** Overrides the delegation limit, as for whole workspace applications. */
  limits?: Record<string, number>;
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
        const limit = limits?.[app.id] ?? permissionLimit(actor, app, guardian);
        return (
          <div className="system-role-permission-row" key={app.id}>
            <div className="system-role-permission-name">
              <strong>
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
                disabled={disabled || limit < 1 || !levels[app.id]}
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
