import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { useApp } from "./ui";
import {
  administrationApplication,
  administrationApplicationAllowed,
} from "./administration-model";
import { Settings } from "./settings";
import { Finance, Stock } from "./finance";
import { Reports } from "./communication";
import type { Row } from "./api";
import { ApplicationScope } from "./application-access";
import { AccessRoles } from "./access-roles";
import { PageHeading, PageHeadingScope } from "./page-heading";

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
  const selected = application.sections.find((item) => item.id === section);
  const sections = application.sections.filter(
    (item) =>
      item.id !== "new" ||
      !["team", "administrators"].includes(id) ||
      !actor?.applicationLevels ||
      (actor.applicationLevels[id] || 0) >= 2,
  );
  const home = application.sections.length > 0 && !selected;
  const view = () => {
    if (id === "roles") return <AccessRoles />;
    if (["payments", "charges", "refunds"].includes(id))
      return (
        <Finance
          administrative
          clinic={clinic}
          administrativeView={id as "payments" | "charges" | "refunds"}
        />
      );
    const stock: Record<
      string,
      "products" | "receipts" | "containers" | "reconciliation" | "movements"
    > = {
      products: "products",
      "stock-receipts": "receipts",
      containers: "containers",
      "stock-reconciliation": "reconciliation",
      "stock-movements": "movements",
    };
    if (stock[id]) return <Stock view={stock[id]} />;
    const reports: Record<
      string,
      "visits" | "queue" | "finance" | "clinical" | "stock"
    > = {
      "report-visits": "visits",
      "report-queue": "queue",
      "report-finance": "finance",
      "report-clinical": "clinical",
      "report-stock": "stock",
    };
    if (reports[id]) return <Reports view={reports[id]} />;
    return <Settings applicationId={id} applicationSection={selected?.id} />;
  };
  return (
    <ApplicationScope id={id}>
      <div className="administration-application" data-application-id={id}>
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
          <PageHeading
            className="administration-app-title"
            title={application.title[index]}
            description={application.description[index]}
            Icon={application.icon}
            actions={
              <button
                className="administration-back"
                onClick={() => navigate?.("administration")}
              >
                <Back size={19} aria-hidden="true" />
                {ar ? "العودة إلى الإدارة" : "Back to administration"}
              </button>
            }
          />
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
              {sections.map((item) => (
                <button
                  key={item.id}
                  className={selected?.id === item.id ? "active" : ""}
                  aria-current={selected?.id === item.id ? "page" : undefined}
                  onClick={() => navigate?.(`${id}?section=${item.id}`)}
                >
                  {item.title[index]}
                </button>
              ))}
            </nav>
          )}
        </div>

        {home ? (
          <>
            <section className="workspace-welcome administration-welcome administration-app-welcome">
              <div>
                <h2>
                  {id === "clinic"
                    ? ar
                      ? "هوية واضحة لعيادتك"
                      : "A clear identity for your clinic"
                    : application.title[index]}
                </h2>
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
          <>
            {selected && (
              <PageHeading
                className="administration-section-heading"
                level={2}
                title={selected.title[index]}
                description={selected.description[index]}
                Icon={selected.icon || application.icon}
              />
            )}
            <section
              className="administration-app-content"
              key={`${id}|${selected?.id || ""}`}
            >
              <PageHeadingScope
                title={selected?.title[index] || application.title[index]}
              >
                {view()}
              </PageHeadingScope>
            </section>
          </>
        )}
      </div>
    </ApplicationScope>
  );
}
