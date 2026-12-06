import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { api, type Row } from "../shared/api";
import {
  UsersRound,
  CalendarDays,
  UserPlus,
  IdCard,
  MapPin,
  Phone,
} from "lucide-react";
import { hasOperation, resourceAccess } from "../access/permissions";
import { Card, Empty, Field, State, useApp, useResource } from "../shared/ui";
import Modal from "../shared/modal";
import {
  GuardianCredentialRecovery,
  ProvisionGuardian,
  VerifyBinding,
} from "../shared/operations";
import "./reception-guardian-portal.css";
import { ActionButton } from "../shared/action-button";
import { PatientSearchResult } from "../patients/patient-search";
import { ApplicationBoundary } from "../access/application-access";
import { receptionCapabilities } from "./reception-model";
import { ReceptionBookingRequests } from "./reception-booking-requests";
import { ReceptionPagination } from "./reception-pagination";
import {
  AdministrationSelectionPrompt,
  AdministrationStatus,
} from "../administration/administration-design";

export function ReceptionGuardianPortal({ clinic }: { clinic: Row }) {
  const { actor, lang, t, receptionAccessPending, accessRevision, notify } =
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
  // Removing a verified child link is a delete-level action, as in the
  // patient file's guardian links.
  const canUnlink = hasOperation(actor, "guardians.delete");
  const [unlinkTarget, setUnlinkTarget] = useState<Row | null>(null);
  const [unlinkReason, setUnlinkReason] = useState("");
  const [unlinkBusy, setUnlinkBusy] = useState(false);
  const [unlinkError, setUnlinkError] = useState("");
  const [activation, setActivation] = useState<
    "deactivate" | "activate" | null
  >(null);
  const [activationBusy, setActivationBusy] = useState(false);
  const [activationError, setActivationError] = useState("");
  const [activationDraft, setActivationDraft] = useState<{
    key: string;
    reason: string;
  } | null>(null);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [accountStatus, setAccountStatus] = useState("");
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
  const selectedInactive = selected?.active === false || selected?.active === 0;
  const canChangeSelectedStatus = selectedInactive
    ? canReactivate
    : canDeactivate;
  const activationKey = `${accessRevision}:${selected?.id}:${selectedInactive}`;
  const activationReason =
    activationDraft?.key === activationKey ? activationDraft.reason : "";
  const [createOpen, setCreateOpen] = useState(false);
  const [createActionsTarget, setCreateActionsTarget] =
    useState<HTMLDivElement | null>(null);
  const closeCreate = () => setCreateOpen(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const choose = (row: Row) => {
    if (row.id !== selected?.id) setActivationDraft(null);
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
  const guardianFilters = new URLSearchParams({ limit: "10", search: query });
  if (accountStatus) guardianFilters.set("status", accountStatus);
  const guardians = useResource<Row[]>(
    canAccounts && !receptionAccessPending
      ? `/staff/guardians?${guardianFilters}`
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
    const reason = activationReason.trim();
    if (!selected || !activation || !reason || activationBusy) return;
    const active = activation === "activate";
    setActivationBusy(true);
    setActivationError("");
    try {
      await api(
        `/staff/guardians/${encodeURIComponent(selected.id)}/active`,
        "POST",
        { active, reason },
      );
      setSelection({
        row: { ...selected, active },
        revision: accessRevision,
        actorId: actor?.id,
      });
      setActivationDraft(null);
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
  const closeUnlink = () => {
    if (unlinkBusy) return;
    setUnlinkTarget(null);
    setUnlinkReason("");
    setUnlinkError("");
  };
  const unlinkPatient = async () => {
    if (!unlinkTarget) return;
    const reason = unlinkReason.trim();
    if (!reason) {
      setUnlinkError(
        ar ? "اكتب سبب إلغاء الربط." : "Enter the reason for unlinking.",
      );
      return;
    }
    setUnlinkBusy(true);
    setUnlinkError("");
    try {
      await api(
        `/staff/bindings/${encodeURIComponent(unlinkTarget.id)}/revoke`,
        "POST",
        { reason },
      );
      setUnlinkTarget(null);
      setUnlinkReason("");
      links.reload();
      notify(
        ar
          ? "تم إلغاء ربط المريض بولي الأمر"
          : "Patient unlinked from the guardian",
      );
    } catch (error) {
      setUnlinkError(error instanceof Error ? error.message : String(error));
    } finally {
      setUnlinkBusy(false);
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
      <div className="portal-guardian-search-row">
        <label className="field">
          <input
            type="search"
            value={search}
            aria-label={ar ? "البحث عن ولي أمر" : "Search Guardians"}
            placeholder={
              ar
                ? "الاسم أو الهاتف أو رقم الهوية أو اسم المستخدم"
                : "Name, phone, ID number or username"
            }
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <select
          aria-label={ar ? "حالة الحساب" : "Account Status"}
          value={accountStatus}
          onChange={(event) => {
            guardians.resetPage();
            setAccountStatus(event.target.value);
          }}
        >
          <option value="">{ar ? "كل الحالات" : "All Statuses"}</option>
          <option value="active">{ar ? "نشط" : "Active"}</option>
          <option value="inactive">{ar ? "غير نشط" : "Inactive"}</option>
        </select>
      </div>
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
          {rows.map((g) => (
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
                  <span className="portal-guardian-name-row">
                    <strong>
                      <bdi dir="auto">{g.name}</bdi>
                    </strong>
                    <GuardianState guardian={g} ar={ar} />
                  </span>
                  <span className="portal-guardian-badges">
                    <GuardianContact guardian={g} ar={ar} />
                  </span>
                </span>
              </button>
            </div>
          ))}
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
                          <LinkedPatientCard
                            key={row.id}
                            link={row}
                            ar={ar}
                            onUnlink={
                              canUnlink && !receptionAccessPending
                                ? () => {
                                    setUnlinkReason("");
                                    setUnlinkError("");
                                    setUnlinkTarget(row);
                                  }
                                : undefined
                            }
                          />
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
              {selected && (canChangeSelectedStatus || canRecover) && (
                <div className="portal-account-access">
                  {canChangeSelectedStatus && (
                    <div data-portal-section="activation">
                      <Card title={ar ? "حالة الحساب" : "Account Status"}>
                        <div className="portal-account-status-actions">
                          <p className="callout">
                            {selectedInactive
                              ? ar
                                ? "يتيح تفعيل الحساب لولي الأمر تسجيل الدخول إلى البوابة مرة أخرى."
                                : "Activating the account lets the guardian sign in again."
                              : ar
                                ? "يؤدي إيقاف الحساب إلى تسجيل خروج ولي الأمر من كل الأجهزة، مع بقاء روابط المرضى محفوظة."
                                : "Deactivating the account signs the guardian out of all devices and keeps patient links."}
                          </p>
                          <Field
                            name="reason"
                            label={t("reason")}
                            required
                            maxLength={500}
                            value={activationReason}
                            onValue={(reason) =>
                              setActivationDraft({ key: activationKey, reason })
                            }
                            disabled={activationBusy || receptionAccessPending}
                          />
                          <ActionButton
                            action={selectedInactive ? "unlock" : "deactivate"}
                            type="button"
                            className="portal-guardian-activation"
                            busy={activationBusy}
                            disabled={
                              activationBusy ||
                              receptionAccessPending ||
                              !activationReason.trim()
                            }
                            onClick={() => {
                              setActivationError("");
                              setActivation(
                                selectedInactive ? "activate" : "deactivate",
                              );
                            }}
                          >
                            {selectedInactive
                              ? ar
                                ? "تفعيل الحساب"
                                : "Activate Account"
                              : ar
                                ? "إيقاف الحساب"
                                : "Deactivate Account"}
                          </ActionButton>
                        </div>
                      </Card>
                    </div>
                  )}
                  {canRecover && (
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
          subtitle={
            activation === "deactivate"
              ? ar
                ? "منع ولي الأمر من الدخول إلى البوابة"
                : "Stop the guardian from signing in to the portal"
              : ar
                ? "السماح لولي الأمر بالدخول إلى البوابة"
                : "Allow the guardian to sign in to the portal"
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
                disabled={activationBusy || !activationReason.trim()}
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
      {selected && unlinkTarget && (
        <Modal
          id="reception-guardian-unlink-dialog"
          title={ar ? "إلغاء ربط المريض" : "Unlink Patient"}
          subtitle={
            ar
              ? "إزالة ربط المريض بحساب ولي الأمر"
              : "Remove the patient from the guardian account"
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={closeUnlink}
        >
          <form
            className="portal-activation-confirm"
            onSubmit={(event) => {
              event.preventDefault();
              void unlinkPatient();
            }}
          >
            <p>
              {ar
                ? `لن يظهر «${unlinkTarget.patientName}» في بوابة «${selected.name}» بعد الآن، ولن يتمكن من متابعة ملفه أو طلب الحجز له. يمكن إعادة الربط لاحقًا بعد تحقق حضوري جديد.`
                : `“${unlinkTarget.patientName}” will no longer appear in the guardian portal of “${selected.name}”, who can no longer follow the patient or request bookings for them. The link can be made again later after a new in-person verification.`}
            </p>
            <label className="field">
              <span>{ar ? "سبب إلغاء الربط" : "Reason for Unlinking"}</span>
              <textarea
                name="reason"
                required
                rows={3}
                maxLength={500}
                value={unlinkReason}
                disabled={unlinkBusy}
                placeholder={
                  ar
                    ? "مثال: تم الربط بطفل خاطئ"
                    : "For example: linked to the wrong child"
                }
                onChange={(event) => setUnlinkReason(event.target.value)}
              />
            </label>
            {unlinkError && (
              <p role="alert" className="error">
                {unlinkError}
              </p>
            )}
            <div className="form-actions">
              <ActionButton
                action="cancel"
                type="button"
                disabled={unlinkBusy}
                onClick={closeUnlink}
              >
                {ar ? "إلغاء" : "Cancel"}
              </ActionButton>
              <ActionButton
                action="unlink"
                type="submit"
                className="portal-unlink-confirm"
                primary
                busy={unlinkBusy}
                disabled={unlinkBusy || !unlinkReason.trim()}
              >
                {ar ? "إلغاء الربط" : "Unlink Patient"}
              </ActionButton>
            </div>
          </form>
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
            clinic={clinic}
            onOpenExisting={(guardian) => {
              closeCreate();
              // Show the existing account even when the current search
              // would not list it.
              setSearch("");
              choose(guardian);
              window.setTimeout(() =>
                document.getElementById(panelId("bindings"))?.focus(),
              );
            }}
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
 * relationship as a badge and, with delete authority, an unlink action. */
function LinkedPatientCard({
  link,
  ar,
  onUnlink,
}: {
  link: Row;
  ar: boolean;
  onUnlink?: () => void;
}) {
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
      {(relationship || onUnlink) && (
        <div className="portal-linked-patient-side">
          {relationship && (
            <AdministrationStatus showDot={false}>
              {ar ? "صلة القرابة:" : "Relationship:"}{" "}
              <bdi dir="auto">{relationship}</bdi>
            </AdministrationStatus>
          )}
          {onUnlink && (
            <ActionButton
              action="unlink"
              type="button"
              className="portal-guardian-activation portal-linked-patient-unlink"
              aria-label={`${ar ? "إلغاء ربط" : "Unlink"} ${link.patientName}`}
              aria-haspopup="dialog"
              onClick={onUnlink}
            >
              {ar ? "إلغاء الربط" : "Unlink"}
            </ActionButton>
          )}
        </div>
      )}
    </article>
  );
}
