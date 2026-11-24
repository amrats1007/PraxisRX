import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { api, type Row } from "./api";
import {
  UsersRound,
  ClipboardList,
  CalendarDays,
  UserPlus,
  IdCard,
  Phone,
} from "lucide-react";
import { hasOperation, resourceAccess } from "./permissions";
import { Card, Empty, State, useApp, useResource } from "./ui";
import Modal from "./modal";
import {
  ChildRequestReview,
  GuardianCredentialRecovery,
  ProvisionGuardian,
  VerifyBinding,
} from "./operations";
import "./reception-guardian-portal.css";
import { ActionButton } from "./action-button";
import { PatientSearchResult } from "./patient-search";
import { ApplicationBoundary } from "./application-access";
import { receptionCapabilities } from "./reception-model";
import { ReceptionBookingRequests } from "./reception-booking-requests";
import { ReceptionPagination } from "./reception-pagination";
import {
  AdministrationSelectionPrompt,
  AdministrationStatus,
} from "./administration-design";

export function ReceptionGuardianPortal({ clinic }: { clinic: Row }) {
  const { actor, lang, receptionAccessPending, accessRevision, notify } =
    useApp();
  const ar = lang === "ar";
  const canAccounts = resourceAccess(actor, "guardians.manage");
  const booking = receptionCapabilities(actor);
  const canBookings = booking.booking || booking.review;
  const allowed = canAccounts || canBookings;
  const canCreate = hasOperation(actor, "guardians.create");
  const canRecover = hasOperation(actor, "guardians.manage");
  // Like staff accounts: deactivating needs delete authority, restoring
  // sign-in needs edit authority.
  const canDeactivate = hasOperation(actor, "guardians.delete");
  const canReactivate = hasOperation(actor, "guardians.manage");
  const [activation, setActivation] = useState<
    "deactivate" | "activate" | null
  >(null);
  const [activationBusy, setActivationBusy] = useState(false);
  const [activationError, setActivationError] = useState("");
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
  const [createOpen, setCreateOpen] = useState(false);
  const [createActionsTarget, setCreateActionsTarget] =
    useState<HTMLDivElement | null>(null);
  const closeCreate = () => setCreateOpen(false);
  const resultsRef = useRef<HTMLDivElement>(null);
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
      ? "/staff/guardians?limit=20&search=" + encodeURIComponent(query)
      : null,
    "page",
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
  useEffect(() => {
    resultsRef.current?.scrollTo({ top: 0 });
  }, [guardians.page, query]);
  const selectedInactive =
    !!selected && (selected.active === false || selected.active === 0);
  const changeActivation = async () => {
    if (!selected || !activation) return;
    const active = activation === "activate";
    setActivationBusy(true);
    setActivationError("");
    try {
      await api(
        `/staff/guardians/${encodeURIComponent(selected.id)}/active`,
        "POST",
        { active },
      );
      setSelection({
        row: { ...selected, active },
        revision: accessRevision,
        actorId: actor?.id,
      });
      setActivation(null);
      guardians.reload();
      notify(
        active
          ? ar
            ? "تم تفعيل حساب ولي الأمر"
            : "Guardian account activated"
          : ar
            ? "تم إيقاف حساب ولي الأمر وتسجيل خروجه من كل الأجهزة"
            : "Guardian account deactivated and signed out everywhere",
      );
    } catch (error) {
      setActivationError(
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setActivationBusy(false);
    }
  };
  if (!allowed) return null;
  const rows = guardians.data || [];
  const tabs = [
    ...(canAccounts
      ? [
          {
            id: "bindings",
            label: ar ? "الحسابات والربط" : "Accounts & Links",
          },
          {
            id: "requests",
            label: ar ? "طلبات الأطفال" : "Child Requests",
          },
        ]
      : []),
    {
      id: "bookings",
      label: ar ? "طلبات الحجز" : "Booking Requests",
    },
  ];
  const selectedTab = tabs.some((tab) => tab.id === activeTab)
    ? activeTab
    : tabs[0].id;
  const renderGuardianSearch = () => (
    <Card className="portal-guardian-directory">
      {/* Search and "Create Account" share one row, the button aligned
          with the search box rather than its label. */}
      <div className="portal-guardian-search-row">
        <label className="field">
          <input
            type="search"
            value={search}
            aria-label={ar ? "البحث عن ولي أمر" : "Search Guardians"}
            placeholder={
              ar ? "الاسم أو الهاتف أو اسم المستخدم" : "Name, phone or username"
            }
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        {canCreate && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={createOpen}
            onClick={() => setCreateOpen(true)}
          >
            <UserPlus size={16} aria-hidden="true" />
            {ar ? "إنشاء حساب" : "Create Account"}
          </button>
        )}
      </div>
      {search && (
        <button type="button" onClick={() => setSearch("")}>
          {ar ? "مسح البحث" : "Clear Search"}
        </button>
      )}
      <State
        resource={{
          error: guardians.error,
          loading: guardians.loading,
          reload: guardians.reload,
        }}
      >
        {rows.length === 0 && <Empty context="guardianDirectoryMatches" />}
        <div
          ref={resultsRef}
          className="portal-directory-results"
          role="region"
          aria-label={ar ? "نتائج البحث عن ولي أمر" : "Guardian Search Results"}
          tabIndex={0}
          aria-live="polite"
          aria-busy={search.trim() !== query || guardians.fetching}
        >
          {rows.map((g) => {
            // The whole card selects the guardian; there is no separate
            // "Select" button.
            return (
              <button
                key={g.id}
                type="button"
                className="portal-guardian-result"
                data-selected={selected?.id === g.id}
                aria-label={`${ar ? "اختيار" : "Select"} ${g.name}`}
                aria-pressed={selected?.id === g.id}
                disabled={
                  receptionAccessPending ||
                  guardians.fetching ||
                  search.trim() !== query
                }
                onClick={() => choose(g)}
              >
                <UsersRound size={21} aria-hidden="true" />
                <span>
                  <strong dir="auto">{g.name}</strong>
                  <GuardianBadges guardian={g} ar={ar} />
                </span>
              </button>
            );
          })}
        </div>
      </State>
      {!guardians.error && !!rows.length && (
        <ReceptionPagination
          page={guardians.page}
          hasPrevious={guardians.hasPrevious}
          hasMore={guardians.hasMore}
          loading={guardians.fetching || search.trim() !== query}
          onPrevious={guardians.previousPage}
          onNext={guardians.loadMore}
        />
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
      aria-label={ar ? "بوابة ولي الأمر" : "Guardian Portal"}
    >
      <nav
        className="reception-guardian-portal-tabs"
        role="tablist"
        aria-label={ar ? "وظائف بوابة ولي الأمر" : "Guardian Portal Functions"}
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
      {selectedTab !== "bindings" && (
        <p className="muted">
          {selectedTab === "requests"
            ? ar
              ? "راجع طلبات التسجيل وطابقها مع ملفات الأطفال الموجودة."
              : "Review requests and match existing child records."
            : ar
              ? "راجع طلبات الحجز المرسلة عبر بوابة ولي الأمر واستكمل حجز الزيارات."
              : "Review booking requests sent through the guardian portal and complete visit bookings."}
        </p>
      )}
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
              aria-label={ar ? "الحساب المختار" : "Selected Account"}
            >
              <div className="portal-account-heading">
                <h2 dir="auto">{selected.name}</h2>
                {selectedInactive
                  ? canReactivate && (
                      <ActionButton
                        action="unlock"
                        type="button"
                        busy={activationBusy}
                        disabled={activationBusy || receptionAccessPending}
                        onClick={() => setActivation("activate")}
                      >
                        {ar ? "تفعيل الحساب" : "Activate Account"}
                      </ActionButton>
                    )
                  : canDeactivate && (
                      <ActionButton
                        action="deactivate"
                        type="button"
                        busy={activationBusy}
                        disabled={activationBusy || receptionAccessPending}
                        onClick={() => setActivation("deactivate")}
                      >
                        {ar ? "إيقاف الحساب" : "Deactivate Account"}
                      </ActionButton>
                    )}
              </div>
              <GuardianBadges guardian={selected} ar={ar} />
              <details
                open={showLinks}
                onToggle={(e) => setShowLinks(e.currentTarget.open)}
              >
                <summary>{ar ? "المرضى" : "Patients"}</summary>
                {showLinks && (
                  <State
                    resource={links}
                    moreLabel={ar ? "تحميل روابط إضافية" : "More Links"}
                  >
                    <div className="portal-linked-patients">
                      {(links.data || [])
                        .filter((row) => !row.revokedAt)
                        .map((row) => (
                          <LinkedPatientCard key={row.id} link={row} ar={ar} />
                        ))}
                    </div>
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
              {!selected ? (
                // Same empty display as Accounts & Permissions in the
                // administration area until a guardian is chosen.
                <Card className="portal-guardian-placeholder">
                  <AdministrationSelectionPrompt
                    icon={UsersRound}
                    title={ar ? "اختر ولي أمر من القائمة" : "Select a Guardian"}
                  >
                    {ar
                      ? "تظهر بيانات ولي الأمر وربط الأطفال واستعادة بيانات الدخول هنا."
                      : "Guardian details, child linking and sign-in recovery appear here after you select a guardian from the list."}
                  </AdministrationSelectionPrompt>
                </Card>
              ) : (
                <Card
                  title={
                    ar
                      ? "ربط ولي الأمر بعد التحقق الحضوري"
                      : "Link Guardian After In-Person Verification"
                  }
                >
                  <p className="callout">
                    {ar
                      ? "يتطلب الربط حضور الطفل فعليًا ومراجعة هوية ولي الأمر وصلة القرابة في العيادة."
                      : "Linking requires the child's attendance at the clinic and in-person review of guardian identity and relationship."}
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
                        ? "الربط غير متاح لهذا الحساب أو لهذه الصلاحيات."
                        : "Linking is unavailable for this account or your permissions."}
                    </p>
                  )}
                </Card>
              )}
              {canRecover && selected && (
                <div data-portal-section="recovery">
                  <GuardianCredentialRecovery
                    key={`${selected.id}:${accessRevision}`}
                    guardians={[selected]}
                    guardian={selected}
                    active={selectedTab === "bindings"}
                    defaultOpen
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
      {selected && activation && (
        <Modal
          id="reception-guardian-activation-dialog"
          title={
            activation === "deactivate"
              ? ar
                ? "إيقاف حساب ولي الأمر"
                : "Deactivate Guardian Account"
              : ar
                ? "تفعيل حساب ولي الأمر"
                : "Activate Guardian Account"
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => {
            if (!activationBusy) {
              setActivation(null);
              setActivationError("");
            }
          }}
        >
          <div className="portal-activation-confirm">
            <p>
              {activation === "deactivate"
                ? ar
                  ? `سيتم تسجيل خروج «${selected.name}» من كل الأجهزة، ولن يتمكن من الدخول إلى بوابة ولي الأمر حتى يُعاد تفعيل الحساب. تبقى روابط المرضى محفوظة.`
                  : `“${selected.name}” will be signed out everywhere and cannot sign in to the guardian portal until the account is activated again. Patient links are kept.`
                : ar
                  ? `سيتمكن «${selected.name}» من الدخول إلى بوابة ولي الأمر مرة أخرى.`
                  : `“${selected.name}” will be able to sign in to the guardian portal again.`}
            </p>
            {activationError && (
              <p role="alert" className="error">
                {activationError}
              </p>
            )}
            <div className="form-actions">
              <ActionButton
                action="cancel"
                type="button"
                disabled={activationBusy}
                onClick={() => {
                  setActivation(null);
                  setActivationError("");
                }}
              >
                {ar ? "إلغاء" : "Cancel"}
              </ActionButton>
              <ActionButton
                action={activation === "deactivate" ? "deactivate" : "unlock"}
                type="button"
                primary
                busy={activationBusy}
                disabled={activationBusy}
                onClick={changeActivation}
              >
                {activation === "deactivate"
                  ? ar
                    ? "إيقاف الحساب"
                    : "Deactivate Account"
                  : ar
                    ? "تفعيل الحساب"
                    : "Activate Account"}
              </ActionButton>
            </div>
          </div>
        </Modal>
      )}
      {canCreate && createOpen && (
        <Modal
          id="reception-guardian-create-dialog"
          className="portal-guardian-create-dialog"
          title={
            ar
              ? "إنشاء حساب ولي أمر في العيادة"
              : "Create Guardian Account at the Clinic"
          }
          subtitle={
            ar
              ? "إنشاء الحساب لا يربطه بأي طفل تلقائيًا."
              : "Creating an account does not automatically link a child."
          }
          titleIcon={<UserPlus size={20} aria-hidden="true" />}
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={closeCreate}
          footer={
            <div
              className="portal-guardian-create-actions"
              ref={setCreateActionsTarget}
            />
          }
        >
          <ProvisionGuardian
            key={accessRevision}
            variant="modal"
            actionsTarget={createActionsTarget}
            onCancel={closeCreate}
            onLink={(guardian) => {
              closeCreate();
              choose(guardian);
              window.setTimeout(() =>
                document.getElementById(panelId("bindings"))?.focus(),
              );
            }}
          />
        </Modal>
      )}
    </section>
  );
}

/** Phone and ID badges, with the account state at the far end of the row. */
function GuardianBadges({ guardian, ar }: { guardian: Row; ar: boolean }) {
  const phone = String(guardian.phone ?? "").trim();
  const identity = String(guardian.identity ?? "").trim();
  const inactive = guardian.active === false || guardian.active === 0;
  return (
    <span className="portal-guardian-badges">
      <span className="portal-guardian-contact">
        {phone && (
          <AdministrationStatus showDot={false}>
            <Phone size={14} aria-hidden="true" />
            <span className="visually-hidden">{ar ? "الهاتف" : "Phone"}</span>
            <bdi dir="ltr">{phone}</bdi>
          </AdministrationStatus>
        )}
        {identity && (
          <AdministrationStatus showDot={false}>
            <IdCard size={14} aria-hidden="true" />
            <span className="visually-hidden">{ar ? "الهوية" : "ID"}</span>
            <bdi dir="ltr">{identity}</bdi>
          </AdministrationStatus>
        )}
      </span>
      {guardian.active !== undefined && guardian.active !== null && (
        <AdministrationStatus tone={inactive ? "danger" : "success"}>
          {inactive ? (ar ? "غير نشط" : "Inactive") : ar ? "نشط" : "Active"}
        </AdministrationStatus>
      )}
    </span>
  );
}

/** A linked patient shown like a patient search result, with the guardian's
 * relationship as a badge. */
function LinkedPatientCard({ link, ar }: { link: Row; ar: boolean }) {
  const relationship = String(link.relationship ?? "").trim();
  return (
    <article className="portal-linked-patient">
      <PatientSearchResult
        patient={{
          id: link.patientId,
          name: link.patientName,
          patientNumber: link.patientNumber,
          dob: link.patientDob,
          gender: link.patientGender,
        }}
      />
      {relationship && (
        <AdministrationStatus showDot={false}>
          <span className="visually-hidden">
            {ar ? "صلة القرابة" : "Relationship"}
          </span>
          <bdi dir="auto">{relationship}</bdi>
        </AdministrationStatus>
      )}
    </article>
  );
}
