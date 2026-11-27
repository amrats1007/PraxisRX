import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { api, type Row } from "./api";
import {
  UsersRound,
  CalendarDays,
  UserPlus,
  IdCard,
  MapPin,
  Phone,
} from "lucide-react";
import { hasOperation, resourceAccess } from "./permissions";
import { Card, Empty, State, useApp, useResource } from "./ui";
import Modal from "./modal";
import {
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
  const [createOpen, setCreateOpen] = useState(false);
  const [createActionsTarget, setCreateActionsTarget] =
    useState<HTMLDivElement | null>(null);
  const closeCreate = () => setCreateOpen(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const choose = (row: Row) => {
    setSelection({ row, revision: accessRevision, actorId: actor?.id });
  };
  const linksAreaRef = useRef<HTMLDivElement>(null);
  const linksHeight = useRef(0);
  const links = useResource<Row[]>(
    canAccounts && selected && !receptionAccessPending
      ? `/staff/bindings?guardianId=${encodeURIComponent(selected.id)}&limit=25`
      : null,
  );
  // Remember the loaded "Patients" height for the next switch.
  useEffect(() => {
    if (!links.loading && linksAreaRef.current)
      linksHeight.current = linksAreaRef.current.getBoundingClientRect().height;
  });
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const guardians = useResource<Row[]>(
    canAccounts && !receptionAccessPending
      ? "/staff/guardians?limit=10&search=" + encodeURIComponent(query)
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
  // A new page starts at its first card: bring the list's top back into view
  // when it has scrolled above the window.
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    const list = resultsRef.current;
    if (list && list.getBoundingClientRect().top < 0)
      list.scrollIntoView({ block: "start" });
  }, [guardians.page]);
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
            className="portal-guardian-create"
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

          errorCode: guardians.errorCode,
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
            const inactive = g.active === false || g.active === 0;
            const canChange = inactive ? canReactivate : canDeactivate;
            return (
              <div
                key={g.id}
                className="portal-guardian-result"
                data-selected={selected?.id === g.id}
              >
                <button
                  type="button"
                  className="portal-guardian-select"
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
                    <strong>
                      {/* The name keeps the card's direction (so the room
                          kept for the button stays on the right side) and
                          isolates its own text, even when it is digits. */}
                      <bdi dir="auto">{g.name}</bdi>
                    </strong>
                    <span className="portal-guardian-badges">
                      <GuardianContact guardian={g} ar={ar} />
                      <GuardianState guardian={g} ar={ar} />
                    </span>
                  </span>
                </button>
                <div className="portal-guardian-result-side">
                  {canChange && (
                    <ActionButton
                      action={inactive ? "unlock" : "deactivate"}
                      type="button"
                      className="portal-guardian-activation"
                      busy={activationBusy && selected?.id === g.id}
                      disabled={activationBusy || receptionAccessPending}
                      onClick={() => {
                        // The confirmation acts on the selected account.
                        choose(g);
                        setActivationError("");
                        setActivation(inactive ? "activate" : "deactivate");
                      }}
                    >
                      {inactive
                        ? ar
                          ? "تفعيل الحساب"
                          : "Activate Account"
                        : ar
                          ? "إيقاف الحساب"
                          : "Deactivate Account"}
                    </ActionButton>
                  )}
                </div>
              </div>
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
            ) : (
              <CalendarDays size={18} aria-hidden="true" />
            )}
            {tab.label}
          </button>
        ))}
      </nav>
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
              </div>
              <span className="portal-guardian-badges">
                <GuardianContact guardian={selected} ar={ar} address />
              </span>
              {/* The guardian's linked patients, always shown. */}
              <section
                className="portal-account-patients"
                aria-label={ar ? "المرضى" : "Patients"}
              >
                <div
                  ref={linksAreaRef}
                  className="portal-linked-patients-area"
                  style={{
                    // While the next guardian's patients load, keep the
                    // last height so the page (and its footer) does not
                    // collapse and spring back on every switch.
                    minBlockSize: links.loading
                      ? linksHeight.current || undefined
                      : undefined,
                  }}
                >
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
                      <p className="muted portal-linked-patients-empty">
                        {ar
                          ? "لا توجد روابط فعالة في النتائج المحمّلة."
                          : "No active links in the loaded results."}
                      </p>
                    )}
                  </State>
                </div>
              </section>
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
                  className="portal-guardian-binding"
                  title={
                    ar
                      ? "ربط ولي الأمر بعد التحقق الحضوري"
                      : "Link Guardian After In-Person Verification"
                  }
                >
                  {selected &&
                  canCreate &&
                  selected.active !== false &&
                  selected.active !== 0 ? (
                    <>
                      {/* How linking works, only where linking is possible. */}
                      <p className="callout">
                        {ar
                          ? "يتطلب الربط حضور الطفل فعليًا ومراجعة هوية ولي الأمر وصلة القرابة في العيادة."
                          : "Linking requires the child's attendance at the clinic and in-person review of guardian identity and relationship."}
                      </p>
                      <VerifyBinding
                        key={`${selected.id}:${accessRevision}`}
                        guardianId={selected.id}
                      />
                    </>
                  ) : (
                    <p className="callout warning">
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
                    alwaysOpen
                  />
                </div>
              )}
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

/** ID, phone and (in the selected account's summary) address badges; the
 * icons carry the meaning and the labels are for screen readers. */
function GuardianContact({
  guardian,
  ar,
  address = false,
}: {
  guardian: Row;
  ar: boolean;
  address?: boolean;
}) {
  const items = [
    {
      key: "identity",
      icon: IdCard,
      label: ar ? "الهوية" : "ID",
      value: String(guardian.identity ?? "").trim(),
      dir: "ltr",
    },
    {
      key: "phone",
      icon: Phone,
      label: ar ? "الهاتف" : "Phone",
      value: String(guardian.phone ?? "").trim(),
      dir: "ltr",
    },
    ...(address
      ? [
          {
            key: "address",
            icon: MapPin,
            label: ar ? "العنوان" : "Address",
            value: String(guardian.address ?? "").trim(),
            dir: "auto",
          },
        ]
      : []),
  ].filter((item) => item.value);
  return (
    <span className="portal-guardian-contact">
      {items.map(({ key, icon: Icon, label, value, dir }) => (
        <AdministrationStatus key={key} showDot={false}>
          <Icon size={14} aria-hidden="true" />
          <span className="visually-hidden">{label}</span>
          <bdi dir={dir} data-field={key}>
            {value}
          </bdi>
        </AdministrationStatus>
      ))}
    </span>
  );
}

function GuardianState({ guardian, ar }: { guardian: Row; ar: boolean }) {
  if (guardian.active === undefined || guardian.active === null) return null;
  const inactive = guardian.active === false || guardian.active === 0;
  return (
    <AdministrationStatus tone={inactive ? "danger" : "success"}>
      {inactive ? (ar ? "غير نشط" : "Inactive") : ar ? "نشط" : "Active"}
    </AdministrationStatus>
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
          dobEstimated: link.patientDobEstimated,
          gender: link.patientGender,
          phone: link.patientPhone,
          address: link.patientAddress,
        }}
      />
      {relationship && (
        <AdministrationStatus showDot={false}>
          {ar ? "صلة القرابة:" : "Relationship:"}{" "}
          <bdi dir="auto">{relationship}</bdi>
        </AdministrationStatus>
      )}
    </article>
  );
}
