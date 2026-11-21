import { emptyDataText } from "./i18n";
import { useState } from "react";
import { ArrowLeft, ArrowRight, Search, ShieldCheck } from "lucide-react";
import { useApp } from "./ui";
import { formatQuantity } from "./i18n";
import { AdministrationDesignScope } from "./administration-design";
import {
  administrationGroups,
  visibleAdministrationApplications,
} from "./administration-model";

export function AdministrationHome() {
  const { actor, lang, navigate } = useApp();
  const [query, setQuery] = useState("");
  const ar = lang === "ar";
  const index = ar ? 0 : 1;
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const visible = visibleAdministrationApplications(actor);
  const normalize = (text: string) =>
    text.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase().trim();
  const search = normalize(query);
  const filtered = visible.filter((application) =>
    normalize(
      [
        ...application.title,
        ...application.description,
        ...(administrationGroups.find((group) => group.id === application.group)
          ?.title || []),
      ].join(" "),
    ).includes(search),
  );
  return (
    <AdministrationDesignScope>
      <div className="administration-home administration-design">
        <section className="workspace-welcome administration-welcome">
          <div>
            <span className="workspace-eyebrow">
              <ShieldCheck size={16} aria-hidden="true" />
              {ar ? "إدارة العيادة" : "Clinic Administration"}
            </span>
            <h2>
              {ar
                ? "كل أدوات الإدارة، في مساحة واحدة"
                : "Every Management Tool, in One Workspace"}
            </h2>
            <p>
              {ar
                ? "اختر التطبيق أو الإعداد الذي تريد إدارته. تظهر لك الأدوات المصرح بها لحسابك فقط."
                : "Choose the application or setting you need. Only tools allowed by your account are shown."}
            </p>
          </div>
          <div className="administration-identity">
            <ShieldCheck size={34} aria-hidden="true" />
            <strong>{ar ? "مساحة الإدارة" : "Administration Workspace"}</strong>
            <span>
              {formatQuantity(visible.length, "administrativeTool", lang)}
            </span>
          </div>
        </section>
        {visible.length > 0 && (
          <label className="administration-search">
            <Search size={20} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={
                ar ? "البحث في تطبيقات الإدارة" : "Search Applications"
              }
              placeholder={
                ar
                  ? "ابحث عن تطبيق أو إعداد…"
                  : "Search for an application or setting…"
              }
            />
          </label>
        )}
        {administrationGroups.map((group) => {
          const applications = filtered.filter(
            (application) => application.group === group.id,
          );
          return (
            applications.length > 0 && (
              <section
                key={group.id}
                className="administration-group"
                aria-labelledby={`administration-group-${group.id}`}
              >
                <h2 id={`administration-group-${group.id}`}>
                  {group.title[index]}
                </h2>
                <div className="administration-grid">
                  {applications.map((application) => (
                    <button
                      key={application.id}
                      className="administration-tool"
                      data-application-id={application.id}
                      onClick={() => navigate?.(application.id)}
                    >
                      <span className="workspace-tool-icon">
                        <application.icon size={23} aria-hidden="true" />
                      </span>
                      <span>
                        <strong>{application.title[index]}</strong>
                        <small>{application.description[index]}</small>
                      </span>
                      <Arrow size={18} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </section>
            )
          );
        })}
        {visible.length === 0 && (
          <p className="callout">
            {ar
              ? "لا توجد مهام إدارية مصرح بها لهذا الحساب. تواصل مع مسؤول العيادة."
              : "This account has no available administrative tasks. Contact the clinic administrator."}
          </p>
        )}
        {visible.length > 0 && filtered.length === 0 && (
          <p data-empty-state="true" className="empty" role="status">
            {emptyDataText(ar, "administrationApplicationSearch")}
          </p>
        )}
      </div>
    </AdministrationDesignScope>
  );
}
