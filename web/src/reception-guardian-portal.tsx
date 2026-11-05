import { type KeyboardEvent, useEffect, useState } from "react";
import type { Row } from "./api";
import { hasOperation, resourceAccess } from "./permissions";
import { Card, Empty, State, useApp, useResource } from "./ui";
import {
  ChildRequestReview,
  GuardianCredentialRecovery,
  ProvisionGuardian,
  VerifyBinding,
} from "./operations";
import "./reception-guardian-portal.css";

export function ReceptionGuardianPortal() {
  const { actor, lang, receptionAccessPending } = useApp();
  const ar = lang === "ar";
  const allowed = resourceAccess(actor, "guardians.manage");
  const canCreate = hasOperation(actor, "guardians.create");
  const canRecover = hasOperation(actor, "guardians.manage");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState("bindings");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const guardians = useResource<Row[]>(
    allowed && !receptionAccessPending
      ? "/staff/guardians?limit=25&search=" + encodeURIComponent(query)
      : null,
  );
  if (!allowed) return null;
  const rows = guardians.data || [];
  const tabs = [
    {
      id: "bindings",
      label: ar ? "ربط ولي الأمر" : "Link guardian",
    },
    {
      id: "requests",
      label: ar ? "طلبات الأطفال" : "Child requests",
    },
    ...(canRecover
      ? [
          {
            id: "recovery",
            label: ar ? "استعادة الدخول" : "Access recovery",
          },
        ]
      : []),
    ...(canCreate
      ? [
          {
            id: "create",
            label: ar ? "إنشاء حساب" : "Create account",
          },
        ]
      : []),
  ];
  const selectedTab = tabs.some((tab) => tab.id === activeTab)
    ? activeTab
    : tabs[0].id;
  const renderGuardianSearch = () => (
    <Card title={ar ? "البحث عن ولي أمر" : "Search guardians"}>
      <label className="field">
        <span>{ar ? "البحث عن ولي أمر" : "Search guardians"}</span>
        <input
          type="search"
          value={search}
          aria-label={ar ? "البحث عن ولي أمر" : "Search guardians"}
          placeholder={
            ar ? "الاسم أو الهاتف أو اسم المستخدم" : "Name, phone or username"
          }
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <State
        resource={guardians}
        moreLabel={ar ? "تحميل أولياء أمور إضافيين" : "More guardians"}
      >
        {rows.length === 0 && <Empty context="guardianDirectoryMatches" />}
        {rows.length > 0 && (
          <p className="muted">
            {ar
              ? "اختر ولي الأمر من نتائج البحث في إجراء الربط أو استعادة الدخول أدناه."
              : "Choose a guardian from these search results in the linking or recovery form below."}
          </p>
        )}
      </State>
    </Card>
  );
  const panelId = (id: string) => `reception-guardian-panel-${id}`;
  const tabId = (id: string) => `reception-guardian-tab-${id}`;
  const selectByKeyboard = (
    event: KeyboardEvent<HTMLButtonElement>,
    at: number,
  ) => {
    let next = at;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else {
      const forward = ar ? "ArrowLeft" : "ArrowRight";
      const backward = ar ? "ArrowRight" : "ArrowLeft";
      if (event.key === forward) next = (at + 1) % tabs.length;
      else if (event.key === backward)
        next = (at - 1 + tabs.length) % tabs.length;
      else return;
    }
    event.preventDefault();
    setActiveTab(tabs[next].id);
    document.getElementById(tabId(tabs[next].id))?.focus();
  };
  return (
    <section
      className="reception-guardian-portal"
      aria-label={ar ? "بوابة ولي الأمر" : "Guardian portal"}
    >
      <nav
        className="reception-guardian-portal-tabs"
        role="tablist"
        aria-label={ar ? "وظائف بوابة ولي الأمر" : "Guardian portal functions"}
      >
        {tabs.map((tab, at) => (
          <button
            key={tab.id}
            type="button"
            id={tabId(tab.id)}
            role="tab"
            aria-selected={selectedTab === tab.id}
            aria-controls={panelId(tab.id)}
            tabIndex={selectedTab === tab.id ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(event) => selectByKeyboard(event, at)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <section
        className="reception-guardian-portal-panel"
        data-portal-section="bindings"
        role="tabpanel"
        id={panelId("bindings")}
        aria-labelledby={tabId("bindings")}
        tabIndex={0}
        hidden={selectedTab !== "bindings"}
      >
        {renderGuardianSearch()}
        <Card
          title={
            ar
              ? "ربط ولي الأمر بعد التحقق الحضوري"
              : "Link guardian after in-person verification"
          }
        >
          <p className="callout">
            {ar
              ? "يتطلب الربط حضور الطفل فعليًا ومراجعة هوية ولي الأمر وصلة القرابة في العيادة."
              : "Linking requires the child's actual attendance and in-person review of guardian identity and relationship."}
          </p>
          {canCreate ? (
            <VerifyBinding guardians={rows} />
          ) : (
            <p className="muted">
              {ar
                ? "لا تتوفر صلاحية ربط ولي الأمر لهذا الحساب."
                : "This account cannot create guardian links."}
            </p>
          )}
        </Card>
      </section>

      <section
        className="reception-guardian-portal-panel"
        data-portal-section="requests"
        role="tabpanel"
        id={panelId("requests")}
        aria-labelledby={tabId("requests")}
        tabIndex={0}
        hidden={selectedTab !== "requests"}
      >
        <ChildRequestReview />
      </section>

      {canRecover && (
        <section
          className="reception-guardian-portal-panel"
          data-portal-section="recovery"
          role="tabpanel"
          id={panelId("recovery")}
          aria-labelledby={tabId("recovery")}
          tabIndex={0}
          hidden={selectedTab !== "recovery"}
        >
          {renderGuardianSearch()}
          <GuardianCredentialRecovery guardians={rows} />
        </section>
      )}

      {canCreate && (
        <section
          className="reception-guardian-portal-panel"
          data-portal-section="create"
          role="tabpanel"
          id={panelId("create")}
          aria-labelledby={tabId("create")}
          tabIndex={0}
          hidden={selectedTab !== "create"}
        >
          <ProvisionGuardian />
        </section>
      )}
    </section>
  );
}
