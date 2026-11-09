import { type KeyboardEvent, useEffect, useState } from "react";
import type { Row } from "./api";
import {
  UsersRound,
  ClipboardList,
  CalendarDays,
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
import { ApplicationBoundary } from "./application-access";
import { receptionCapabilities } from "./reception-model";
import { ReceptionBookingRequests } from "./reception-booking-requests";

export function ReceptionGuardianPortal({ clinic }: { clinic: Row }) {
  const { actor, lang, receptionAccessPending, accessRevision } = useApp();
  const ar = lang === "ar";
  const canAccounts = resourceAccess(actor, "guardians.manage");
  const booking = receptionCapabilities(actor);
  const canBookings = booking.booking || booking.review;
  const allowed = canAccounts || canBookings;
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
    canAccounts && selected && showLinks && !receptionAccessPending
      ? `/staff/bindings?guardianId=${encodeURIComponent(selected.id)}&limit=25`
      : null,
  );
  const counts = useResource<Row>(
    canAccounts && !receptionAccessPending
      ? "/staff/child-requests?countOnly=true"
      : null,
  );
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const guardians = useResource<Row[]>(
    canAccounts && !receptionAccessPending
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
    ...(canAccounts
      ? [
          {
            id: "bindings",
            label: ar ? "الحسابات والربط" : "Accounts & links",
          },
          {
            id: "requests",
            label: ar ? "طلبات الأطفال" : "Child requests",
          },
        ]
      : []),
    {
      id: "bookings",
      label: ar ? "طلبات الحجز" : "Booking requests",
    },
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
        <button
          type="button"
          onClick={() =>
            document.getElementById("reception-guardian-create")?.focus()
          }
        >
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
            ) : (
              <CalendarDays size={18} aria-hidden="true" />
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
            ? "اختر حسابًا أو أنشئ حسابًا جديدًا، ثم اربط طفلًا بعد التحقق الحضوري أو استعد الدخول بعد التحقق من صاحب الحساب."
            : "Select or create an account, then link a child after in-person verification or recover access after verifying the account owner."
          : selectedTab === "requests"
            ? ar
              ? "راجع طلبات التسجيل وطابقها مع ملفات الأطفال الموجودة."
              : "Review requests and match existing child records."
            : ar
              ? "راجع طلبات الحجز المرسلة عبر بوابة ولي الأمر واستكمل حجز الزيارات."
              : "Review booking requests sent through the guardian portal and complete visit bookings."}
      </p>
      <div
        className={
          selectedTab === "bindings"
            ? "portal-workspace-grid"
            : "portal-workspace-single"
        }
      >
        {selectedTab === "bindings" && renderGuardianSearch()}
        <div className="portal-actions-stack">
          {selected && selectedTab === "bindings" && (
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
          {canAccounts && (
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
              {canRecover && selected && (
                <div data-portal-section="recovery">
                  <GuardianCredentialRecovery
                    key={`${selected.id}:${accessRevision}`}
                    guardians={[selected]}
                    guardian={selected}
                    active={selectedTab === "bindings"}
                  />
                </div>
              )}
              {canCreate && (
                <div
                  data-portal-section="create"
                  id="reception-guardian-create"
                  tabIndex={-1}
                >
                  <ProvisionGuardian
                    key={accessRevision}
                    active={selectedTab === "bindings"}
                    onLink={(guardian) => {
                      choose(guardian);
                      document.getElementById(panelId("bindings"))?.focus();
                    }}
                  />
                </div>
              )}
            </section>
          )}

          {canAccounts && (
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
          )}
          <section
            className="reception-guardian-portal-panel"
            data-portal-section="bookings"
            role="tabpanel"
            id={panelId("bookings")}
            aria-labelledby={tabId("bookings")}
            tabIndex={0}
            hidden={selectedTab !== "bookings"}
          >
            {selectedTab === "bookings" &&
              (canBookings ? (
                <ApplicationBoundary id="appointments">
                  <ReceptionBookingRequests
                    clinic={clinic}
                    source="guardian_portal"
                  />
                </ApplicationBoundary>
              ) : (
                <p className="callout">
                  {ar
                    ? "يتطلب عرض طلبات الحجز صلاحية قراءة الحجوزات ضمن تطبيق بوابة ولي الأمر."
                    : "Viewing booking requests requires appointment read access in the Guardian portal application."}
                </p>
              ))}
          </section>
        </div>
      </div>
    </section>
  );
}
