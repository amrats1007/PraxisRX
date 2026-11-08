import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { useApp } from "./ui";
import {
  administrationApplication,
  administrationApplicationAllowed,
  administrationApplicationPermissionIds,
} from "./administration-model";
import { Settings } from "./settings";
import { Reports } from "./communication";
import { ApplicationScope } from "./application-access";
import { AccessRoles } from "./access-roles";
import { PageHeading, PageHeadingScope } from "./page-heading";
import { AdministrationDesignScope } from "./administration-design";
import { DoctorCollections } from "./doctor-collections";
import type { Row } from "./api";

export function AdministrationApplication({
  id,
  section,
  clinic,
}: {
  id: string;
  section?: string;
  clinic: Row;
}) {
  const { actor, lang, navigate } = useApp();
  const application = administrationApplication(id);
  if (!application || !administrationApplicationAllowed(actor, application))
    return null;
  const ar = lang === "ar";
  const index = ar ? 0 : 1;
  const Back = ar ? ArrowRight : ArrowLeft;
  const Forward = ar ? ArrowLeft : ArrowRight;
  const Separator = ar ? ChevronLeft : ChevronRight;
  const sections = application.sections.filter(
    (item) =>
      (!item.applicationId ||
        !actor?.applicationLevels ||
        (actor.applicationLevels[item.applicationId] || 0) >= 1) &&
      (item.id !== "new" ||
        !["team", "administrators"].includes(id) ||
        !actor?.applicationLevels ||
        administrationApplicationPermissionIds(id).some(
          (permissionId) => (actor.applicationLevels?.[permissionId] || 0) >= 2,
        )),
  );
  const selected = sections.find((item) => item.id === section);
  const home = application.sections.length > 0 && !selected;
  const view = () => {
    if (id === "collections")
      return <DoctorCollections clinic={clinic} showHeading={false} />;
    if (id === "roles") return <AccessRoles />;
    const reports: Record<string, "visits" | "queue" | "clinical"> = {
      "report-visits": "visits",
      "report-queue": "queue",
      "report-clinical": "clinical",
    };
    if (reports[id]) return <Reports view={reports[id]} />;
    const settingsId = selected?.applicationId || id;
    return (
      <ApplicationScope id={settingsId}>
        <Settings
          applicationId={settingsId}
          applicationSection={
            selected?.applicationId ? undefined : selected?.id
          }
        />
      </ApplicationScope>
    );
  };
  return (
    <ApplicationScope id={id}>
      <AdministrationDesignScope>
        <div
          className="administration-application administration-design"
          data-application-id={id}
        >
          <div className="administration-app-header">
            <div className="administration-app-breadcrumb">
              <button onClick={() => navigate?.("administration")}>
                {ar ? "الإدارة" : "Administration"}
              </button>
              <Separator size={14} aria-hidden="true" />
              <button
                onClick={() => navigate?.(id)}
                aria-current={!selected ? "page" : undefined}
              >
                {application.title[index]}
              </button>
              {selected && (
                <>
                  <Separator size={14} aria-hidden="true" />
                  <span aria-current="page">{selected.title[index]}</span>
                </>
              )}
            </div>
            <PageHeadingScope banner>
              <PageHeading
                className="administration-app-title"
                title={application.title[index]}
                description={application.description[index]}
                Icon={application.icon}
                actions={
                  <button
                    className="administration-back page-heading-home"
                    onClick={() => navigate?.("administration")}
                  >
                    <Back size={19} aria-hidden="true" />
                    {ar ? "العودة إلى الرئيسية" : "Back to home"}
                  </button>
                }
              />
            </PageHeadingScope>
            {application.sections.length > 0 && (
              <nav
                className="administration-app-tabs administration-app-navigation"
                aria-label={`${application.title[index]} ${ar ? "أقسام" : "sections"}`}
              >
                <button
                  className={!selected ? "active" : ""}
                  aria-current={!selected ? "page" : undefined}
                  onClick={() => navigate?.(id)}
                >
                  {ar ? "الرئيسية" : "Home"}
                </button>
                {sections.map((item) => {
                  const Icon = item.icon || application.icon;
                  return (
                    <button
                      key={item.id}
                      className={selected?.id === item.id ? "active" : ""}
                      aria-current={
                        selected?.id === item.id ? "page" : undefined
                      }
                      onClick={() => navigate?.(`${id}?section=${item.id}`)}
                    >
                      <Icon size={18} aria-hidden="true" />
                      <span>{item.title[index]}</span>
                    </button>
                  );
                })}
              </nav>
            )}
          </div>

          {home ? (
            <>
              <section className="workspace-welcome administration-welcome administration-app-welcome">
                <div>
                  <h2>{application.homeTitle[index]}</h2>
                  <p>
                    {ar
                      ? "اختر القسم الذي تريد إدارته."
                      : "Choose the section you need to manage."}
                  </p>
                </div>
                <application.icon size={64} aria-hidden="true" />
              </section>
              <section className="administration-group">
                <h2>{ar ? "أقسام التطبيق" : "Application sections"}</h2>
                <div className="administration-grid administration-sections-grid">
                  {sections.map((item) => {
                    const Icon = item.icon || application.icon;
                    return (
                      <button
                        key={item.id}
                        className="administration-tool"
                        onClick={() => navigate?.(`${id}?section=${item.id}`)}
                      >
                        <span className="workspace-tool-icon">
                          <Icon size={23} aria-hidden="true" />
                        </span>
                        <span>
                          <strong>{item.title[index]}</strong>
                          <small>{item.description[index]}</small>
                        </span>
                        <Forward size={18} aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </section>
            </>
          ) : (
            <section
              className="administration-app-content"
              key={id === "vitals" ? id : `${id}|${selected?.id || ""}`}
            >
              <PageHeadingScope
                title={selected?.title[index] || application.title[index]}
              >
                {view()}
              </PageHeadingScope>
            </section>
          )}
        </div>
      </AdministrationDesignScope>
    </ApplicationScope>
  );
}
