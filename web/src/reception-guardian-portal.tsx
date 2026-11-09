import { type KeyboardEvent, useEffect, useState } from "react";
import type { Row } from "./api";
import {
  UsersRound,
  ClipboardList,
  KeyRound,
  UserPlus,
  Check,
} from "lucide-react";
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
  const { actor, lang, receptionAccessPending, accessRevision } = useApp();
  const ar = lang === "ar";
  const allowed = resourceAccess(actor, "guardians.manage");
  const canCreate = hasOperation(actor, "guardians.create");
  const canRecover = hasOperation(actor, "guardians.manage");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState("bindings");
  const [selection, setSelection] = useState<{
    row: Row;
    revision: number;
    actorId?: string;
  } | null>(null);
  const selected =
    selection?.revision === accessRevision && selection.actorId === actor?.id
      ? selection.row
      : null;
  const [showLinks, setShowLinks] = useState(false);
  const choose = (row: Row) => {
    setSelection({ row, revision: accessRevision, actorId: actor?.id });
    setShowLinks(false);
  };
  const links = useResource<Row[]>(
    allowed && selected && showLinks && !receptionAccessPending
      ? `/staff/bindings?guardianId=${encodeURIComponent(selected.id)}&limit=25`
      : null,
  );
  const counts = useResource<Row>(
    allowed && !receptionAccessPending
      ? "/staff/child-requests?countOnly=true"
      : null,
  );
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const guardians = useResource<Row[]>(
    allowed && !receptionAccessPending
      ? "/staff/guardians?limit=25&search=" + encodeURIComponent(query)
      : null,
  );
  useEffect(() => {
    const current = guardians.data?.find((row) => row.id === selected?.id);
    if (current)
      setSelection({
        row: current,
        revision: accessRevision,
        actorId: actor?.id,
      });
  }, [guardians.data, selected?.id, accessRevision, actor?.id]);
  if (!allowed) return null;
  const rows = guardians.data || [];
  const tabs = [
    {
      id: "bindings",
      label: ar ? "الحسابات والربط" : "Accounts & links",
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
      {search && (
        <button type="button" onClick={() => setSearch("")}>
          {ar ? "مسح البحث" : "Clear search"}
        </button>
      )}
      <State
        resource={{
          ...guardians,
          fetching: guardians.fetching || search.trim() !== query,
        }}
        moreLabel={ar ? "تحميل أولياء أمور إضافيين" : "More guardians"}
      >
        {rows.length === 0 && <Empty context="guardianDirectoryMatches" />}
        <div
          className="portal-directory-results"
          aria-live="polite"
          aria-busy={search.trim() !== query || guardians.fetching}
        >
          {!!rows.length && (
            <p className="muted">
              {ar ? "نتائج محمّلة: " : "Loaded results: "}
              {rows.length}
              {guardians.hasMore &&
                (ar ? " · تتوفر نتائج إضافية" : " · more available")}
            </p>
          )}
          {rows.map((g) => (
            <article
              key={g.id}
              className="portal-guardian-result"
              data-selected={selected?.id === g.id}
            >
              <UsersRound size={21} aria-hidden="true" />
              <div>
                <strong dir="auto">{g.name}</strong>
                <small>
                  <bdi dir="ltr">{g.phone}</bdi> · <bdi>{g.username}</bdi>
                </small>
              </div>
              <button
                type="button"
                aria-label={`${ar ? "اختيار" : "Select"} ${g.name}`}
                aria-pressed={selected?.id === g.id}
                disabled={
                  receptionAccessPending ||
                  guardians.fetching ||
                  search.trim() !== query
                }
                onClick={() => choose(g)}
              >
                {selected?.id === g.id
                  ? ar
                    ? "محدد"
                    : "Selected"
                  : ar
                    ? "اختيار"
                    : "Select"}
              </button>
            </article>
          ))}
        </div>
      </State>
      {canCreate && (
        <button type="button" onClick={() => setActiveTab("create")}>
          <UserPlus size={16} aria-hidden="true" />
          {ar ? "إنشاء حساب جديد" : "Create a new account"}
        </button>
      )}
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
            {tab.id === "bindings" ? (
              <UsersRound size={18} aria-hidden="true" />
            ) : tab.id === "requests" ? (
              <ClipboardList size={18} aria-hidden="true" />
            ) : tab.id === "recovery" ? (
              <KeyRound size={18} aria-hidden="true" />
            ) : (
              <UserPlus size={18} aria-hidden="true" />
            )}
            {tab.label}
            {tab.id === "requests" &&
              typeof counts.data?.pending === "number" &&
              !counts.error && (
                <span className="portal-pending-count">
                  {counts.data.pending}
                </span>
              )}
          </button>
        ))}
      </nav>
      <p className="muted">
        {selectedTab === "bindings"
          ? ar
            ? "اختر الحساب، وطابق الطفل مع ملفه، ثم وثّق التحقق الحضوري."
            : "Select an account, match the child to their record, then verify in person."
          : selectedTab === "requests"
            ? ar
              ? "راجع طلبات التسجيل وطابقها مع ملفات الأطفال الموجودة."
              : "Review requests and match existing child records."
            : selectedTab === "recovery"
              ? ar
                ? "تحقق من صاحب الحساب قبل إصدار بيانات دخول مؤقتة."
                : "Verify the account owner before issuing a temporary credential."
              : ar
                ? "أنشئ الحساب ثم اربطه بطفل بعد التحقق الحضوري."
                : "Create the account, then link a child after verification."}
      </p>
      <div
        className={
          selectedTab === "bindings" || selectedTab === "recovery"
            ? "portal-workspace-grid"
            : "portal-workspace-single"
        }
      >
        {(selectedTab === "bindings" || selectedTab === "recovery") &&
          renderGuardianSearch()}
        <div className="portal-actions-stack">
          {selected &&
            (selectedTab === "bindings" || selectedTab === "recovery") && (
              <div
                className="portal-account-summary"
                aria-label={ar ? "الحساب المختار" : "Selected account"}
              >
                <div className="portal-account-heading">
                  <span>
                    <Check size={16} aria-hidden="true" />
                    {ar
                      ? "الحساب المختار لهذا الإجراء"
                      : "Selected account for this action"}
                  </span>
                  <button type="button" onClick={() => setSelection(null)}>
                    {ar ? "تغيير الاختيار" : "Change selection"}
                  </button>
                </div>
                <h2 dir="auto">{selected.name}</h2>
                <dl>
                  {[
                    [ar ? "الهاتف" : "Phone", selected.phone],
                    [ar ? "اسم المستخدم" : "Username", selected.username],
                    [ar ? "الهوية" : "Identity", selected.identity],
                  ].map(
                    ([label, value]) =>
                      value && (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>
                            <bdi>{value}</bdi>
                          </dd>
                        </div>
                      ),
                  )}
                </dl>
                {selected.active !== undefined && (
                  <p className="muted">
                    {selected.active
                      ? ar
                        ? "حساب نشط"
                        : "Active account"
                      : ar
                        ? "الحساب معطّل؛ الربط غير متاح."
                        : "Inactive account; linking is unavailable."}
                  </p>
                )}
                <details
                  open={showLinks}
                  onToggle={(e) => setShowLinks(e.currentTarget.open)}
                >
                  <summary>
                    {ar ? "الأطفال المرتبطون" : "Linked children"}
                  </summary>
                  {showLinks && (
                    <State
                      resource={links}
                      moreLabel={ar ? "تحميل روابط إضافية" : "More links"}
                    >
                      {(links.data || [])
                        .filter((row) => !row.revokedAt)
                        .map((row) => (
                          <p key={row.id}>
                            <strong dir="auto">{row.patientName}</strong> ·{" "}
                            {row.relationship}
                          </p>
                        ))}
                      {!links.data?.some((row) => !row.revokedAt) && (
                        <p className="muted">
                          {ar
                            ? "لا توجد روابط فعالة في النتائج المحمّلة."
                            : "No active links in the loaded results."}
                        </p>
                      )}
                    </State>
                  )}
                </details>
              </div>
            )}
          <section
            className="reception-guardian-portal-panel"
            data-portal-section="bindings"
            role="tabpanel"
            id={panelId("bindings")}
            aria-labelledby={tabId("bindings")}
            tabIndex={0}
            hidden={selectedTab !== "bindings"}
          >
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
              {selected &&
              canCreate &&
              selected.active !== false &&
              selected.active !== 0 ? (
                <VerifyBinding
                  key={`${selected.id}:${accessRevision}`}
                  guardianId={selected.id}
                />
              ) : (
                <p className="muted">
                  {ar
                    ? selected
                      ? "الربط غير متاح لهذا الحساب أو لهذه الصلاحيات."
                      : "اختر ولي الأمر من نتائج البحث للمتابعة."
                    : selected
                      ? "Linking is unavailable for this account or your permissions."
                      : "Select a guardian from the search results to continue."}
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
              {selected ? (
                <GuardianCredentialRecovery
                  key={`${selected.id}:${accessRevision}`}
                  guardians={[selected]}
                  guardian={selected}
                  active={selectedTab === "recovery"}
                />
              ) : (
                <Card>
                  <p>
                    {ar
                      ? "اختر ولي الأمر من نتائج البحث للمتابعة."
                      : "Select a guardian from the search results to continue."}
                  </p>
                </Card>
              )}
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
              <ProvisionGuardian
                key={accessRevision}
                active={selectedTab === "create"}
                onLink={(guardian) => {
                  choose(guardian);
                  setActiveTab("bindings");
                }}
              />
            </section>
          )}
        </div>
      </div>
    </section>
  );
}
