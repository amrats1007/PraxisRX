import { fileDate } from "./patient-file-date";
import { NumericDateInput } from "./numeric-date-input";
import { ActionButton } from "./action-button";
import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { emptyDataText } from "./i18n";
import { orderedMeasurementEntries } from "./measurement-order";
import { hasOperation, resourceAccess } from "./permissions";
import { useEffect, useRef, useState } from "react";
import { useDeviceClass } from "./device-class";
import {
  ResourceTransitionBoundary,
  useResourceTransition,
} from "./resource-transition";
import { VisitIntake } from "./visit-intake";
import {
  formattedMeasurementResult,
  measurementLinkedDetails,
} from "./intake-measurements";
import { GuardianBookingRequests } from "./guardian-booking-requests";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { PatientName } from "./patient-name";
import { RoomExitAction } from "./room-exit";
import { PatientDemographicsDialog } from "./patient-demographics-dialog";
import { RegistrationDialog } from "./registration-dialog";
import {
  RegistrationSourceSelect,
  useRegistrationSources,
} from "./registration-sources";
import { ReceptionPagination } from "./reception-pagination";
import { PatientDirectoryVisits } from "./patient-directory-visits";
import { PatientDirectoryGuardians } from "./patient-directory-guardians";
import Modal from "./modal";
import { patientBirthDate } from "./patient-birth";
import { CredentialReissue, CredentialCopy } from "./credentials";
import { bookWithCapacityConfirmation } from "./booking-capacity";
import {
  HolidayDateField,
  HolidayDateTimeField,
  HolidayNotice,
  requireHolidayAvailability,
} from "./holiday-availability";
import {
  CalendarDays,
  DoorOpen,
  Users,
  Search,
  FileText,
  Plus,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ListOrdered,
  MessageSquare,
  Circle,
  CircleDot,
} from "lucide-react";
import { api, field, list, children, parse, type Row } from "./api";
import { hasPermission } from "./workspace-model";
import { useActiveWorkspaceRole } from "./active-workspace";
import { receptionIntakeDrafts } from "./reception-state";
import { PatientSearch } from "./patient-search";
import { receptionPatientReference } from "./reception-model";
import { AppointmentSchedule } from "./appointment-schedule";
import { doctorAge, DoctorPatientMeta } from "./doctor-patient-details";
import {
  Action,
  Badge,
  Card,
  CommandForm,
  date,
  time,
  day,
  Empty,
  Field,
  money,
  More,
  Rows,
  SelectPatient,
  State,
  timestamp,
  useApp,
  useResource,
} from "./ui";
export function BindingReview({ patientId }: { patientId: string }) {
  const { t, lang, actor } = useApp();
  const r = useResource<Row[]>("/staff/bindings?patientId=" + patientId);
  return (
    <details>
      <summary>
        {lang === "ar"
          ? "روابط أولياء الأمر والتحقق"
          : "Guardian Links and Verification"}
      </summary>
      <State resource={r}>
        {(r.data || []).map((b) => (
          <div key={b.id}>
            <p>
              {field(b, "guardianId")} · {b.relationship} · {b.evidenceNote}
            </p>
            {hasOperation(actor, "guardians.delete") &&
              !field(b, "revokedAt") && (
                <CommandForm
                  submitAction="unlink"
                  submitLabel={lang === "ar" ? "إلغاء الربط" : "Revoke Link"}
                  onSubmit={(v) =>
                    api("/staff/bindings/" + b.id + "/revoke", "POST", v)
                  }
                >
                  <Field name="reason" label={t("reason")} required />
                </CommandForm>
              )}
          </div>
        ))}
      </State>
    </details>
  );
}
export function GuardianCredentialRecovery({
  guardians,
  guardian,
  active = true,
  defaultOpen = false,
}: {
  guardians: Row[];
  guardian?: Row;
  active?: boolean;
  defaultOpen?: boolean;
}) {
  const { lang, actor } = useApp();
  const [id, setId] = useState("");
  const selected = guardian || guardians.find((user) => user.id === id);
  if (!hasOperation(actor, "guardians.manage")) return null;
  return (
    <Card
      title={
        lang === "ar"
          ? "استعادة دخول ولي الأمر"
          : "Guardian Account Access Recovery"
      }
    >
      {!guardian && (
        <Field
          name="recoveryGuardianId"
          label={lang === "ar" ? "ولي الأمر" : "Guardian"}
          onValue={setId}
          options={guardians.map((user) => ({
            value: user.id,
            label: user.name + " · " + user.username,
          }))}
        />
      )}
      {selected && (
        <CredentialReissue
          key={selected.id}
          user={selected}
          guardian
          active={active}
          defaultOpen={defaultOpen}
        />
      )}
    </Card>
  );
}
export function VerifyBinding({
  patientId,
  guardianId,
  requestId,
  relationship,
  guardians,
}: {
  patientId?: string;
  guardianId?: string;
  requestId?: string;
  relationship?: string;
  guardians?: Row[];
}) {
  const { t, lang, actor } = useApp();
  const canReadPatients = hasPermission(actor, "patients.read");
  const [selectedPatient, setPatient] = useState(patientId || "");
  // The chosen patient's row, so the merged search field can show its name.
  const [patientRow, setPatientRow] = useState<Row | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(false), [selectedPatient]);
  const visits = useResource<Row[]>(
    selectedPatient &&
      (canReadPatients || resourceAccess(actor, "guardians.manage"))
      ? "/staff/patients/" +
          encodeURIComponent(selectedPatient) +
          "/attended-visits?limit=25"
      : null,
  );
  return (
    <CommandForm
      key={selectedPatient}
      submitLabel={lang === "ar" ? "تأكيد الربط" : "Confirm Link"}
      onDraft={(v) =>
        setReady(
          !!(
            selectedPatient &&
            (guardianId || v.guardianId) &&
            v.visitId &&
            (relationship || v.relationship) &&
            v.inPerson
          ),
        )
      }
      disabled={
        !hasOperation(actor, "guardians.create") ||
        (!patientId && !canReadPatients)
      }
      submitDisabled={
        !ready ||
        (!!selectedPatient &&
          (visits.loading ||
            !!visits.error ||
            !(visits.data || []).some(
              (v) =>
                v.patientId === selectedPatient &&
                v.arrivedAt &&
                !v.cancelledAt &&
                !["cancelled", "no_show"].includes(v.status),
            )))
      }
      onSubmit={async (v, form) => {
        if (!new FormData(form).has("inPerson"))
          throw new Error(
            lang === "ar"
              ? "أكد التحقق الفعلي داخل العيادة"
              : "Confirm in-person verification",
          );
        const result = await api("/staff/bindings", "POST", {
          guardianId: guardianId || v.guardianId,
          patientId: selectedPatient,
          visitId: v.visitId,
          inPerson: true,
          relationship: relationship || v.relationship,
          ...(requestId ? { requestId } : {}),
        });
        setPatient(patientId || "");
        setPatientRow(null);
        setReady(false);
        return result;
      }}
    >
      {!patientId && !canReadPatients && (
        <p className="callout wide">
          {lang === "ar"
            ? "يتطلب اختيار الطفل صلاحية قراءة ملفات المرضى."
            : "Selecting a child requires patient read access."}
        </p>
      )}
      {!patientId && canReadPatients && (
        // One field both searches for and chooses the patient.
        <div className="wide verify-binding-patient">
          <PatientSearch
            value={patientRow ? String(patientRow.name || "") : ""}
            onSelect={(row) => {
              setPatientRow(row);
              setPatient(String(row.id));
            }}
            onNew={() => {}}
            showNew={false}
            maxResults={10}
            resultPresentation="reception"
            fieldPresentation="reception"
            label={t("patient")}
            placeholder={
              lang === "ar"
                ? "ابحث بالاسم أو الهاتف أو رقم الملف"
                : "Search by name, phone or file number"
            }
            required
          />
        </div>
      )}
      {!guardianId && (
        <Field
          name="guardianId"
          label={lang === "ar" ? "ولي الأمر" : "Guardian"}
          required
          options={(guardians || []).map((g) => ({
            value: g.id,
            label: g.name + " · " + g.username + " · " + g.identity,
          }))}
        />
      )}
      <Field
        name="visitId"
        label={
          lang === "ar"
            ? "الزيارة التي حضر فيها المريض فعلياً"
            : "Attended Visit"
        }
        required
        options={(visits.data || [])
          .filter(
            (v) =>
              field(v, "patientId") === selectedPatient &&
              !field(v, "cancelledAt") &&
              !["cancelled", "no_show"].includes(v.status) &&
              field(v, "arrivedAt") &&
              new Date(v.arrivedAt).getTime() <= Date.now(),
          )
          .map((v) => ({
            value: v.id,
            label: date(field(v, "arrivedAt"), lang) + " · " + t(v.status),
          }))}
      />
      {selectedPatient && (
        <div className="wide">
          <State
            resource={{
              error: visits.error,
              loading: visits.loading,
              reload: visits.reload,
            }}
          >
            {!visits.data?.length && (
              <p className="muted">
                {lang === "ar"
                  ? "لا توجد زيارة حضور متاحة. سجّل حضور الطفل الفعلي أولًا."
                  : "No attended visit is available. Record the child's attendance first."}
              </p>
            )}
          </State>
        </div>
      )}
      {!relationship && (
        <Field name="relationship" label={t("relationship")} required />
      )}
      <div className="wide">
        <More
          resource={visits}
          label={
            lang === "ar"
              ? "تحميل زيارات حضور أقدم"
              : "Load Older Attended Visits"
          }
        />
      </div>
      <label className="check wide">
        <input
          aria-label={
            lang === "ar"
              ? "راجعت هوية ولي الأمر وصلة القرابة حضورياً في هذه الزيارة"
              : "I verified guardian identity and relationship in person during this visit"
          }
          type="checkbox"
          name="inPerson"
          required
        />
        <span>
          {lang === "ar"
            ? "راجعت هوية ولي الأمر وصلة القرابة حضورياً في هذه الزيارة"
            : "I verified guardian identity and relationship in person during this visit"}
          <RequiredMark />
        </span>
      </label>
    </CommandForm>
  );
}
export function ProvisionGuardian({
  active = true,
  actionsTarget,
  onCancel,
  onLink,
  variant = "card",
}: {
  active?: boolean;
  actionsTarget?: HTMLElement | null;
  onCancel?: () => void;
  onLink?: (guardian: Row) => void;
  variant?: "card" | "modal";
} = {}) {
  const { t, lang, actor } = useApp();
  const [credentials, setCredentials] = useState<Row | null>(null);
  const [createdGuardian, setCreatedGuardian] = useState<Row | null>(null);
  const credentialPanel = useRef<HTMLDivElement>(null);
  const visibility = useRef({ active, epoch: 0 });
  if (visibility.current.active !== active)
    visibility.current = { active, epoch: visibility.current.epoch + 1 };
  useEffect(() => {
    if (!active) setCredentials(null);
  }, [active]);
  useEffect(() => {
    if (variant === "modal" && active && credentials)
      credentialPanel.current?.focus();
  }, [active, credentials, variant]);
  if (!actor?.permissions.some((p) => p === "*" || p === "guardians.create"))
    return null;
  const content = (
    <>
      {variant !== "modal" && (
        <p className="muted">
          {lang === "ar"
            ? "إنشاء الحساب لا يربطه بأي طفل تلقائيًا."
            : "Creating an account does not automatically link a child."}
        </p>
      )}
      <CommandForm
        actionsTarget={actionsTarget}
        onCancel={onCancel}
        showCancel={!!onCancel}
        submitAction={variant === "modal" ? "register" : "save"}
        submitLabel={
          lang === "ar" ? "إنشاء حساب ولي أمر" : "Create Guardian Account"
        }
        onSubmit={async (v) => {
          const epoch = visibility.current.epoch;
          setCredentials(null);
          setCreatedGuardian(null);
          const result = await api("/staff/guardian-accounts", "POST", {
            name: v.name,
            phone: v.phone,
            identity: v.identity,
            address: v.address,
            username: v.username || undefined,
          });
          setCreatedGuardian({ ...v, ...result.user, active: true });
          if (visibility.current.active && visibility.current.epoch === epoch)
            setCredentials(result);
        }}
      >
        <Field name="name" label={t("name")} required />
        <Field name="phone" label={t("phone")} type="tel" required />
        <Field name="identity" label={t("identity")} required />
        <Field name="address" label={t("address")} required />
        <Field
          name="username"
          label={t("username")}
          help={
            lang === "ar"
              ? "اختياري؛ ينشئ الخادم اسماً إن تركته فارغاً"
              : "Optional; the server creates a username when omitted"
          }
        />
      </CommandForm>
      {credentials && active && (
        <div
          className="callout portal-guardian-created-credentials"
          ref={credentialPanel}
          tabIndex={variant === "modal" ? -1 : undefined}
        >
          {variant === "modal" && (
            <h3>
              {lang === "ar"
                ? "بيانات الدخول المؤقتة"
                : "Temporary Sign-in Details"}
            </h3>
          )}
          <p>
            {lang === "ar"
              ? "تُعرض بيانات الدخول المؤقتة مرة واحدة، وتستلزم تغيير كلمة المرور عند أول دخول."
              : "Temporary credentials are shown once and require password change at first sign-in."}
          </p>
          <p>
            {t("username")}:{" "}
            <bdi>{credentials.user?.username || credentials.username}</bdi>
          </p>
          <p>
            {t("password")}: <bdi>{credentials.temporaryPassword}</bdi>
          </p>
          <div className="row-actions">
            <CredentialCopy
              username={credentials.user?.username || credentials.username}
              password={credentials.temporaryPassword}
            />
            <button
              onClick={() => {
                const win = window.open("", "_blank", "width=600,height=500");
                if (!win) return;
                win.document.title =
                  lang === "ar" ? "حساب ولي الأمر" : "Guardian Account";
                const text = win.document.createElement("pre");
                text.style.whiteSpace = "pre-wrap";
                text.style.fontSize = "20px";
                text.style.direction = lang === "ar" ? "rtl" : "ltr";
                text.textContent =
                  t("username") +
                  ": " +
                  (credentials.user?.username || credentials.username) +
                  "\n" +
                  t("password") +
                  ": " +
                  credentials.temporaryPassword +
                  "\n" +
                  (lang === "ar"
                    ? "صالحة لمدة 24 ساعة وللدخول مرة واحدة. غيّر كلمة المرور عند أول دخول."
                    : "Valid for 24 hours and can be used only once. Change password at first sign-in.");
                win.document.body.appendChild(text);
                win.print();
              }}
            >
              {t("print")}
            </button>
            <button onClick={() => setCredentials(null)}>
              {lang === "ar" ? "إخفاء" : "Dismiss"}
            </button>
          </div>
        </div>
      )}
      {createdGuardian && onLink && (
        <button
          type="button"
          className="portal-guardian-link-created"
          onClick={() => {
            setCredentials(null);
            onLink(createdGuardian);
          }}
        >
          {lang === "ar"
            ? "ربط طفل بهذا الحساب"
            : "Link a Child to This Account"}
        </button>
      )}
    </>
  );
  if (variant === "modal") return content;
  return (
    <Card
      title={
        lang === "ar"
          ? "إنشاء حساب ولي أمر في العيادة"
          : "Create Guardian Account at the Clinic"
      }
    >
      {content}
    </Card>
  );
}
export function ChildRequestReview({ patientId }: { patientId?: string } = {}) {
  const { lang, actor } = useApp();
  const allowed = resourceAccess(actor, "guardians.manage");
  const [status, setStatus] = useState("pending");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const r = useResource<Row[]>(
    allowed
      ? `/staff/child-requests?limit=25&status=${status}&search=${encodeURIComponent(query)}`
      : null,
  );
  if (!allowed) return null;
  const pending = r.data || [];
  return (
    <Card
      title={
        lang === "ar" ? "طلبات تسجيل الأطفال" : "Child Registration Requests"
      }
    >
      <div className="portal-request-filters">
        <label className="field">
          <span>
            {lang === "ar" ? "البحث في طلبات الأطفال" : "Search Child Requests"}
          </span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              lang === "ar"
                ? "اسم الطفل أو ولي الأمر أو هاتفه"
                : "Child, guardian or phone"
            }
          />
        </label>
        <label className="field">
          <span>{lang === "ar" ? "الحالة" : "Status"}</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="pending">
              {lang === "ar" ? "بانتظار المراجعة" : "Awaiting Review"}
            </option>
            <option value="verified">
              {lang === "ar" ? "تم التحقق والربط" : "Verified and Linked"}
            </option>
            <option value="all">
              {lang === "ar" ? "كل الحالات" : "All Statuses"}
            </option>
          </select>
        </label>
      </div>
      <State resource={r}>
        {pending.length === 0 && (
          <Empty context="pendingChildRegistrationRequests" />
        )}
        {pending.map((q) => (
          <details key={q.id} className="portal-child-request">
            <summary>
              <PatientName>{q.name}</PatientName> · {fileDate(q.dob, lang)} ·{" "}
              {q.relationship}
            </summary>
            <p>
              {lang === "ar" ? "ولي الأمر" : "Guardian"}:{" "}
              {field(q, "guardianName", field(q, "guardianId"))}
              {field(q, "guardianPhone") && (
                <>
                  {" "}
                  · <bdi dir="ltr">{field(q, "guardianPhone")}</bdi>
                </>
              )}
            </p>
            <p className="muted">
              {lang === "ar"
                ? "طابق المريض مع ملفه الفعلي، أو سجّله أولاً ثم أكّد دليل التحقق."
                : "Match the request to an existing patient record, or register the patient first, then record verification evidence."}
            </p>
            <p className="muted">
              {q.status === "pending"
                ? lang === "ar"
                  ? "بانتظار المراجعة"
                  : "Awaiting Review"
                : lang === "ar"
                  ? "تم التحقق والربط"
                  : "Verified and Linked"}
              {q.createdAt && <> · {date(q.createdAt, lang)}</>}
            </p>
            {q.status === "pending" && (
              <VerifyBinding
                patientId={patientId}
                guardianId={field(q, "guardianId")}
                requestId={q.id}
                relationship={q.relationship}
              />
            )}
          </details>
        ))}
      </State>
    </Card>
  );
}
export function Dashboard() {
  const { t, lang, actor } = useApp();
  const r = useResource("/staff/dashboard");
  const counts = r.data?.counts || r.data || {};
  const queue = list(r.data?.queue);
  const room = r.data?.room;
  return (
    <State resource={r}>
      <div className="metrics">
        {[
          {
            key: "appointmentsToday",
            label: "appointmentsCount",
            icon: CalendarDays,
          },
          { key: "waiting", label: "queueCount", icon: Users },
        ].map((c) => (
          <Card key={c.key}>
            <div className="metric-icon">
              <c.icon size={23} />
            </div>
            <p>{t(c.label)}</p>
            <strong>{field(counts, c.key, "—")}</strong>
          </Card>
        ))}
        {actor?.permissions.some((permission) =>
          ["*", "payments.record", "reports.read"].includes(permission),
        ) &&
          ["chargeOutstandingMinor", "unallocatedCreditMinor"].map((key) => (
            <Card key={key}>
              <p>
                {key === "chargeOutstandingMinor"
                  ? lang === "ar"
                    ? "رسوم غير مسددة"
                    : "Outstanding Charges"
                  : lang === "ar"
                    ? "رصيد مقدم غير مخصص"
                    : "Unallocated Advance Credits"}
              </p>
              <strong>
                {counts[key] === undefined ? "—" : money(counts[key], lang)}
              </strong>
            </Card>
          ))}
      </div>
      <div className="two-columns">
        <Card
          title={t("queue")}
          aside={
            <span className="badge">
              {queue.length}
              {r.data?.queueHasMore ? "+" : ""}
            </span>
          }
        >
          <Rows
            emptyContext="receptionWorkdayVisits"
            rows={queue}
            columns={[
              { key: "patientName", title: t("patient") },
              {
                key: "priority",
                title: t("priority"),
                render: (r) => <Badge>{r.priority}</Badge>,
              },
              {
                key: "status",
                title: t("status"),
                render: (r) => <Badge>{r.status}</Badge>,
              },
            ]}
          />
        </Card>
        <Card title={t("room")}>
          <div className="room-state">
            <DoorOpen size={32} />
            {room ? (
              <>
                <h3>
                  <PatientName>
                    {field(room, "patientName", field(room, "visitId"))}
                  </PatientName>
                </h3>
                <p>{date(field(room, "enteredAt"), lang)}</p>
              </>
            ) : (
              <p>{lang === "ar" ? "الغرفة متاحة" : "Room Available"}</p>
            )}
          </div>
        </Card>
      </div>
    </State>
  );
}
export function Patients({ clinic }: { clinic: Row }) {
  return (
    <ResourceTransitionBoundary prepareInitial={false}>
      <PatientDirectory clinic={clinic} />
    </ResourceTransitionBoundary>
  );
}
function PatientDirectory({ clinic }: { clinic: Row }) {
  const { t, lang, actor, workflowContext } = useApp();
  const profileTransition = useResourceTransition();
  const can = (permission: string) => hasPermission(actor, permission);
  const [search, setSearch] = useState("");
  const [patientPage, setPatientPage] = useState(1);
  const [patientCursors, setPatientCursors] = useState<Record<number, string>>({
    1: "",
  });
  const cursorPage = !search && Object.hasOwn(patientCursors, patientPage);
  const [selected, setSelected] = useState<Row | null>(
    workflowContext?.patientId
      ? { id: workflowContext.patientId, name: workflowContext.patientName }
      : null,
  );
  const [create, setCreate] = useState(false);
  const [editingPatient, setEditingPatient] = useState<Row | null>(null);
  const [guardianPatient, setGuardianPatient] = useState<Row | null>(null);
  const [profileTab, setProfileTab] = useState("basic");
  const patientCount = useResource<{ count: number }>(
    can("patients.read") ? "/staff/patients?view=count" : null,
  );
  const r = useResource<Row[]>(
    can("patients.read")
      ? `/staff/patients?limit=10&${cursorPage ? `paging=cursor&cursor=${encodeURIComponent(patientCursors[patientPage])}` : `offset=${(patientPage - 1) * 10}`}&search=` +
          encodeURIComponent(search)
      : null,
  );
  const profile = useResource<Row>(
    selected ? "/staff/patients/" + selected.id : null,
  );
  const visitCount = useResource<{ counts: { all: number } }>(
    selected
      ? `/staff/patient-visit-history?context=directory&patientId=${encodeURIComponent(selected.id)}&limit=1`
      : null,
    "append",
  );
  const previousVisitCount =
    Number.isSafeInteger(visitCount.data?.counts?.all) &&
    visitCount.data!.counts.all >= 0
      ? visitCount.data!.counts.all
      : null;
  const patient = profile.data || selected;
  const patientContacts = patient
    ? [...list(parse(patient.contacts)), ...list(parse(patient.guardians))]
    : [];
  const editPatientButton = can("patients.register") ? (
    <ActionButton
      action="edit"
      type="button"
      className="patient-edit-button"
      onClick={() => setEditingPatient(patient)}
    >
      {lang === "ar" ? "تعديل" : "Edit"}
    </ActionButton>
  ) : null;
  const searchControls = (
    <div className="toolbar">
      <form
        className="search"
        onSubmit={(e) => {
          e.preventDefault();
        }}
      >
        <Search size={18} />
        <input
          aria-label={t("search")}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPatientPage(1);
            setPatientCursors({ 1: "" });
          }}
          placeholder={
            lang === "ar"
              ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
              : "Patient name, file number, phone or address"
          }
        />
      </form>
      {Number.isSafeInteger(patientCount.data?.count) && (
        <span className="patient-directory-total">
          <span
            className="patient-profile-visit-count"
            aria-label={
              lang === "ar" ? "عدد المرضى المسجلين" : "Registered Patient Count"
            }
          >
            {patientCount.data!.count}{" "}
            {lang === "ar"
              ? patientCount.data!.count === 0 ||
                patientCount.data!.count === 2 ||
                (patientCount.data!.count % 100 >= 3 &&
                  patientCount.data!.count % 100 <= 10)
                ? "مرضى"
                : "مريض"
              : patientCount.data!.count === 1
                ? "patient"
                : "patients"}
          </span>
        </span>
      )}
      {can("patients.create") && (
        <button className="primary" onClick={() => setCreate(true)}>
          {lang === "ar" ? "إضافة مريض" : "Add Patient"}
        </button>
      )}
    </div>
  );
  return (
    <div className="doctor-patients reception-patients">
      {guardianPatient && can("patients.read") && (
        <PatientDirectoryGuardians
          key={guardianPatient.id}
          patient={guardianPatient}
          onClose={() => setGuardianPatient(null)}
        />
      )}
      {create && can("patients.create") && (
        <RegistrationDialog
          clinic={clinic}
          newPatient
          patientOnly
          initialMode="arrival"
          onClose={() => setCreate(false)}
          onSaved={(context) => {
            setSelected({ id: context.patientId, name: context.patientName });
            setProfileTab("basic");
            setCreate(false);
            r.reload();
          }}
        />
      )}
      <div className={selected ? "master-detail" : ""}>
        <Card className="patient-directory" title={t("patients")}>
          {searchControls}
          <div className="patient-directory-rows">
            <State
              resource={{
                loading: r.loading,
                error: r.error,
                reload: r.reload,
              }}
            >
              <Rows
                emptyContext={
                  search.trim() ? "directoryPatientSearch" : "directoryPatients"
                }
                scrollLabel={
                  lang === "ar"
                    ? "قائمة المرضى، قابلة للتمرير الأفقي"
                    : "Patients, scroll horizontally for more columns"
                }
                rows={r.data || []}
                onSelect={(row) => {
                  profileTransition.run(() => {
                    setSelected(row);
                    setEditingPatient(null);
                    setProfileTab("basic");
                  });
                }}
                selectedId={selected?.id}
                columns={[
                  {
                    key: "name",
                    title: t("name"),
                    render: (row) => (
                      <span className="patient-name-with-badges">
                        <bdi className="patient-name-text" dir="auto">
                          {row.name}
                        </bdi>
                      </span>
                    ),
                  },
                  {
                    key: "id",
                    title: lang === "ar" ? "رقم الملف" : "File Number",
                    render: (r) => (
                      <span className="mono small">
                        {receptionPatientReference(r)}
                      </span>
                    ),
                  },
                  {
                    key: "gender",
                    title: t("gender"),
                    render: (row: Row) => (row.gender ? t(row.gender) : "—"),
                  },
                  {
                    key: "age",
                    title: lang === "ar" ? "السن" : "Age",
                    render: (row: Row) => doctorAge(row, day(), lang),
                  },
                  { key: "address", title: t("address") },
                  {
                    key: "hasLinkedGuardians",
                    title: lang === "ar" ? "أولياء الأمور" : "Guardians",
                    render: (row: Row) =>
                      row.hasLinkedGuardians ? (
                        <button
                          type="button"
                          className="patient-directory-guardians-button"
                          aria-label={`${lang === "ar" ? "عرض أولياء الأمور" : "View Guardians"}: ${row.name}`}
                          aria-haspopup="dialog"
                          onClick={() => setGuardianPatient(row)}
                        >
                          <Users size={19} aria-hidden="true" />
                        </button>
                      ) : (
                        "—"
                      ),
                  },
                ]}
              />
            </State>
          </div>
          <div className="patient-directory-pagination">
            {!r.error && (
              <ReceptionPagination
                page={patientPage}
                hasPrevious={patientPage > 1}
                hasMore={r.hasMore}
                loading={r.fetching}
                onPrevious={() =>
                  setPatientPage((page) => Math.max(1, page - 1))
                }
                onNext={() => {
                  if (!search && r.nextCursor)
                    setPatientCursors((cursors) => ({
                      ...cursors,
                      [patientPage + 1]: r.nextCursor!,
                    }));
                  setPatientPage((page) => page + 1);
                }}
              />
            )}
          </div>
        </Card>
        {selected && (
          <Card className="patient-profile" busy={profileTransition.pending}>
            <State resource={profile}>
              <div
                className="patient-profile-tabs"
                role="group"
                aria-label={
                  lang === "ar" ? "بيانات ملف المريض" : "Patient File Sections"
                }
              >
                {[
                  [
                    "basic",
                    lang === "ar" ? "البيانات الأساسية" : "Basic Details",
                  ],
                  ["visits", lang === "ar" ? "الزيارات" : "Visits"],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    aria-label={label}
                    aria-description={
                      id === "visits" && previousVisitCount !== null
                        ? `${lang === "ar" ? "عدد الزيارات" : "Visit Count"}: ${previousVisitCount}`
                        : undefined
                    }
                    aria-pressed={profileTab === id}
                    onClick={() =>
                      profileTransition.run(() => setProfileTab(id))
                    }
                  >
                    {label}
                    {id === "visits" && previousVisitCount !== null && (
                      <span
                        className="patient-profile-visit-count"
                        aria-hidden="true"
                      >
                        {previousVisitCount}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <div hidden={profileTab !== "basic"}>
                <dl className="patient-profile-summary">
                  {[
                    [t("name"), <PatientName>{patient!.name}</PatientName>],
                    [
                      lang === "ar" ? "رقم الملف" : "File Number",
                      receptionPatientReference(patient!),
                    ],
                    [
                      lang === "ar" ? "الرقم القومى" : "National ID",
                      <bdi>{patient!.nationalId || "—"}</bdi>,
                    ],
                    [
                      lang === "ar" ? "السن" : "Age",
                      doctorAge(patient!, day(), lang),
                    ],
                    [t("dob"), patientBirthDate(patient!, lang)],
                    [t("gender"), patient!.gender ? t(patient!.gender) : "—"],
                    [t("phone"), <bdi>{patient!.phone || "—"}</bdi>],
                    [t("address"), patient!.address],
                  ].map(([label, value], index) => (
                    <div key={index}>
                      <dt>{label}</dt>
                      <dd>{value || "—"}</dd>
                    </div>
                  ))}
                </dl>
                <h3 className="patient-contacts-title">
                  <Users size={21} aria-hidden="true" />
                  {lang === "ar" ? "جهات الاتصال" : "Contacts"}
                </h3>
                <div className="patient-contacts">
                  {patientContacts.length > 0 && (
                    <Rows
                      emptyContext="directoryContacts"
                      rows={patientContacts}
                      scrollLabel={lang === "ar" ? "جهات الاتصال" : "Contacts"}
                      columns={[
                        {
                          key: "name",
                          title: t("name"),
                          render: (contact) => (
                            <strong>{contact.name || "—"}</strong>
                          ),
                        },
                        {
                          key: "relationship",
                          title: lang === "ar" ? "صلة القرابة" : "Relationship",
                        },
                        {
                          key: "phone",
                          title: t("phone"),
                          render: (contact) => (
                            <bdi>{contact.phone || "—"}</bdi>
                          ),
                        },
                        {
                          key: "address",
                          title: t("address"),
                          render: (contact) => contact.address || "—",
                        },
                      ]}
                    />
                  )}
                  {!patientContacts.length && (
                    <p data-empty-state="true" className="muted">
                      {emptyDataText(lang === "ar", "directoryContacts")}
                    </p>
                  )}
                </div>
              </div>
              {profileTab === "basic" && editPatientButton && (
                <div className="patient-directory-profile-header">
                  {editPatientButton}
                </div>
              )}
              {profileTab === "visits" && (
                <PatientDirectoryVisits
                  patientId={selected.id}
                  clinic={clinic}
                />
              )}
              {editingPatient && can("patients.register") && (
                <PatientDemographicsDialog
                  patient={editingPatient}
                  onClose={() => setEditingPatient(null)}
                  onSubmit={async (values) => {
                    const saved = await api<Row>(
                      "/staff/patients/" + editingPatient.id,
                      "PUT",
                      {
                        ...values,
                        version: editingPatient.version,
                        temporary: values.temporary === "true",
                      },
                    );
                    setSelected(saved);
                    setEditingPatient(null);
                    profile.reload();
                    r.reload();
                  }}
                />
              )}
            </State>
          </Card>
        )}
      </div>
    </div>
  );
}
export function Appointments({
  guardian = false,
  clinic,
}: {
  guardian?: boolean;
  clinic: Row;
}) {
  return guardian ? (
    <GuardianBookingRequests clinic={clinic} />
  ) : (
    <LegacyAppointments clinic={clinic} />
  );
}
function LegacyAppointments({
  guardian = false,
  clinic,
}: {
  guardian?: boolean;
  clinic: Row;
}) {
  const { t, lang, actor, navigate, workflowContext, updateWorkflowContext } =
    useApp();
  // Touch screens list slots by time alone in a grid; the day is chosen above.
  const touch = useDeviceClass() !== "desktop";
  const sourceSettings = useRegistrationSources();
  const [sourceChoice, setSourceChoice] = useState("");
  const bookingSource = sourceChoice || sourceSettings.value.defaultBooking;
  const can = (permission: string) => hasPermission(actor, permission);
  const role = useActiveWorkspaceRole();
  const doctor = !guardian && role === "doctor";
  const [selectedDay, setDay] = useState(day());
  const [patientId, setPatient] = useState(workflowContext?.patientId || "");
  const [visitType, setType] = useState("");
  const [priority, setPriority] = useState("normal");
  const [slot, setSlot] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [booking, setBooking] = useState(!!workflowContext?.patientId);
  const prefix = guardian ? "/guardian" : "/staff";
  const patients = useResource<any>(
    guardian || can("patients.read")
      ? prefix + (guardian ? "/children" : "/patients?search=")
      : null,
  );
  const r = useResource<Row[]>(prefix + "/appointments?day=" + selectedDay);
  const selectedAppointment = r.data?.find((entry) => entry.id === selectedId);
  const config = useResource<Row>(
    guardian || !can("patients.read") ? null : "/staff/workflow-settings",
  );
  const patientOptions = [...children(patients.data)];
  if (
    workflowContext?.patientId &&
    !patientOptions.some((patient) => patient.id === workflowContext.patientId)
  )
    patientOptions.push({
      id: workflowContext.patientId,
      name: workflowContext.patientName || t("patient"),
    });
  const types = list(config.data?.schedule?.visitTypes || clinic.visitTypes);
  const slots = useResource<Row[]>(
    visitType
      ? prefix +
          "/appointments/slots?day=" +
          selectedDay +
          "&visitType=" +
          encodeURIComponent(visitType) +
          "&priority=" +
          priority
      : null,
  );
  const chooseDay = (value: string) => {
    if (!value) return;
    setDay(value);
    setSlot("");
    setSelectedId("");
  };
  const moveDay = (offset: number) => {
    const value = new Date((selectedDay || day()) + "T12:00:00Z");
    value.setUTCDate(value.getUTCDate() + offset);
    chooseDay(value.toISOString().slice(0, 10));
  };
  const appointmentPatient = (entry: Row) =>
    patientOptions.find((patient) => patient.id === entry.patientId);
  const appointmentStatus = (entry: Row) => (
    <Badge status={entry.status}>
      {doctor && entry.status === "arrived"
        ? lang === "ar"
          ? "حضر"
          : "Arrived"
        : entry.status}
    </Badge>
  );
  const appointmentActions = (entry: Row) =>
    entry.status === "scheduled" ? (
      <div className="row-actions" key={entry.id}>
        {!guardian && can("visits.manage") && (
          <Action
            className={doctor ? "appointment-attend" : ""}
            path="/staff/visits"
            body={{
              patientId: field(entry, "patientId"),
              appointmentId: entry.id,
              visitType: field(entry, "visitType"),
              priority: entry.priority,
              slotAt: field(entry, "startAt"),
            }}
            onDone={(visit) =>
              navigate?.(doctor ? "clinical" : "queue", {
                patientId: visit.patientId,
                patientName: field(entry, "patientName"),
                visitId: visit.id,
              })
            }
          >
            {t("attend")}
          </Action>
        )}
        <CancelAppointment appointment={entry} prefix={prefix} />
        {!guardian &&
          new Date(field(entry, "endAt")).getTime() + 15 * 60000 <
            Date.now() && (
            <Action
              path={"/staff/appointments/" + entry.id + "/no-show"}
              body={{ version: entry.version }}
            >
              {t("no_show")}
            </Action>
          )}
      </div>
    ) : null;
  return (
    <div className="doctor-appointments">
      <div className="toolbar">
        <div className="appointment-date-controls">
          {doctor && (
            <>
              <button onClick={() => chooseDay(day())}>
                {lang === "ar" ? "اليوم" : "Today"}
              </button>
              <button
                aria-label={lang === "ar" ? "اليوم السابق" : "Previous Day"}
                onClick={() => moveDay(-1)}
              >
                {lang === "ar" ? (
                  <ChevronRight size={22} />
                ) : (
                  <ChevronLeft size={22} />
                )}
              </button>
            </>
          )}
          <label className="field">
            <span>{t("date")}</span>
            <NumericDateInput
              value={selectedDay}
              onValue={(value) => chooseDay(value)}
            />
          </label>
          {doctor && (
            <button
              aria-label={lang === "ar" ? "اليوم التالي" : "Next Day"}
              onClick={() => moveDay(1)}
            >
              {lang === "ar" ? (
                <ChevronLeft size={22} />
              ) : (
                <ChevronRight size={22} />
              )}
            </button>
          )}
        </div>
        <button
          className="primary"
          aria-expanded={booking}
          onClick={() => setBooking(!booking)}
        >
          {doctor && <Plus size={22} aria-hidden="true" />}
          {t("book")}
        </button>
      </div>
      <div className="appointments-layout">
        <Card className="appointment-directory" title={t("appointments")}>
          <State resource={r}>
            <Rows
              emptyContext="selectedDayAppointments"
              scrollLabel={
                doctor
                  ? lang === "ar"
                    ? "قائمة المواعيد، قابلة للتمرير الأفقي"
                    : "Appointments, scroll horizontally for more columns"
                  : undefined
              }
              rows={r.data || []}
              onSelect={(entry) => {
                setSelectedId(entry.id);
              }}
              selectedId={selectedId}
              columns={[
                {
                  key: "patientName",
                  title: t("patient"),
                  render: (r) =>
                    doctor ? (
                      <span className="doctor-appointment-patient">
                        <span
                          className="doctor-appointment-selection"
                          aria-hidden="true"
                        >
                          {selectedId === r.id ? (
                            <CircleDot size={22} />
                          ) : (
                            <Circle size={22} />
                          )}
                        </span>
                        <span>
                          <strong>
                            <PatientName>
                              {field(
                                r,
                                "patientName",
                                appointmentPatient(r)?.name || "—",
                              )}
                            </PatientName>
                          </strong>
                          {appointmentPatient(r) && (
                            <DoctorPatientMeta
                              patient={appointmentPatient(r)!}
                              referenceDay={selectedDay}
                              lang={lang}
                            />
                          )}
                          {!appointmentPatient(r) && (
                            <PatientNationalIdBadge patient={r} />
                          )}
                        </span>
                      </span>
                    ) : (
                      <span className="patient-name-with-badges">
                        <PatientName>
                          {field(
                            r,
                            "patientName",
                            children(patients.data).find(
                              (p) => p.id === field(r, "patientId"),
                            )?.name || "—",
                          )}
                        </PatientName>
                        <PatientNationalIdBadge
                          patient={
                            children(patients.data).find(
                              (p) => p.id === field(r, "patientId"),
                            ) || r
                          }
                        />
                      </span>
                    ),
                },
                {
                  key: "startAt",
                  title: lang === "ar" ? "الحجز" : "Booking",
                  render: (r) =>
                    doctor && r.bookingDay && Number(r.bookingOrder) > 0 ? (
                      <span>
                        {lang === "ar" ? "دور الحجز" : "Booking Position"}{" "}
                        <bdi>{r.bookingOrder}</bdi>
                      </span>
                    ) : (
                      <AppointmentSchedule appointment={r} lang={lang} />
                    ),
                },
                {
                  key: "visitType",
                  title: t("visitType"),
                  render: (r) => {
                    const item = types.find(
                      (x) => x.id === field(r, "visitType"),
                    );
                    return item
                      ? field(item, lang === "ar" ? "nameAr" : "nameEn")
                      : field(r, "visitType");
                  },
                },
                {
                  key: "status",
                  title: t("status"),
                  render: appointmentStatus,
                },
                {
                  key: "actions",
                  title: t("actions"),
                  render: appointmentActions,
                },
              ]}
            />
            {doctor && !!r.data?.length && (
              <p className="doctor-appointment-total">
                {r.data.length}
                {r.hasMore ? "+" : ""}{" "}
                {lang === "ar"
                  ? "مواعيد لليوم المختار"
                  : "appointments for the selected day"}
              </p>
            )}
          </State>
        </Card>
        <Card
          className="appointment-detail"
          title={lang === "ar" ? "تفاصيل الموعد" : "Appointment Details"}
          aside={
            doctor ? <CalendarDays size={25} aria-hidden="true" /> : undefined
          }
        >
          {selectedAppointment ? (
            <>
              <h3>
                <PatientName>
                  {selectedAppointment.patientName ||
                    patientOptions.find(
                      (entry) => entry.id === selectedAppointment.patientId,
                    )?.name ||
                    t("patient")}
                </PatientName>
              </h3>
              {doctor && appointmentPatient(selectedAppointment) && (
                <DoctorPatientMeta
                  patient={appointmentPatient(selectedAppointment)!}
                  referenceDay={selectedDay}
                  lang={lang}
                />
              )}
              {(!doctor || !appointmentPatient(selectedAppointment)) && (
                <PatientNationalIdBadge
                  patient={
                    appointmentPatient(selectedAppointment) ||
                    selectedAppointment
                  }
                />
              )}
              <dl>
                <div>
                  <dt>
                    {doctor && <CalendarDays size={21} aria-hidden="true" />}
                    {doctor ? t("date") : lang === "ar" ? "الحجز" : "Booking"}
                  </dt>
                  <dd>
                    <AppointmentSchedule
                      appointment={
                        doctor && selectedAppointment.bookingDay
                          ? { bookingDay: selectedAppointment.bookingDay }
                          : selectedAppointment
                      }
                      lang={lang}
                    />
                  </dd>
                </div>
                {doctor && Number(selectedAppointment.bookingOrder) > 0 && (
                  <div>
                    <dt>
                      <ListOrdered size={21} aria-hidden="true" />
                      {lang === "ar" ? "دور الحجز" : "Booking Position"}
                    </dt>
                    <dd>{selectedAppointment.bookingOrder}</dd>
                  </div>
                )}
                <div>
                  <dt>
                    {doctor && <FileText size={21} aria-hidden="true" />}
                    {t("visitType")}
                  </dt>
                  <dd>
                    {field(
                      types.find(
                        (entry) => entry.id === selectedAppointment.visitType,
                      ) || {},
                      lang === "ar" ? "nameAr" : "nameEn",
                      selectedAppointment.visitType,
                    )}
                  </dd>
                </div>
                <div>
                  <dt>
                    {doctor && <Clock3 size={21} aria-hidden="true" />}
                    {t("status")}
                  </dt>
                  <dd>{appointmentStatus(selectedAppointment)}</dd>
                </div>
                <div>
                  <dt>
                    {doctor && <MessageSquare size={21} aria-hidden="true" />}
                    {t("notes")}
                  </dt>
                  <dd>{selectedAppointment.notes || "—"}</dd>
                </div>
              </dl>
              {doctor && (
                <div className="appointment-detail-actions">
                  {appointmentActions(selectedAppointment)}
                </div>
              )}
            </>
          ) : (
            <p className="muted">
              {lang === "ar"
                ? "اختر موعداً من القائمة لعرض تفاصيله."
                : "Select an appointment to review its details."}
            </p>
          )}
        </Card>
        <div className="appointment-booking" hidden={!booking}>
          <Card title={t("book")}>
            <CommandForm
              reset={false}
              disabled={!guardian && !sourceSettings.ready}
              onSubmit={async (v) => {
                if (!slot)
                  throw new Error(
                    lang === "ar"
                      ? "اختر وقتاً متاحاً"
                      : "Select an available slot",
                  );
                await requireHolidayAvailability(
                  guardian ? "guardianRequest" : "receptionBooking",
                  selectedDay,
                  lang,
                  guardian ? "guardian" : "staff",
                  {
                    startAt: slot,
                    endAt: slots.data?.find(
                      (entry: Row) => entry.startAt === slot,
                    )?.endAt,
                    visitType,
                    priority,
                  },
                );
                return bookWithCapacityConfirmation(
                  prefix + "/appointments",
                  {
                    patientId,
                    startAt: slot,
                    visitType,
                    priority,
                    source: guardian ? "guardian" : bookingSource,
                    notes: v.notes,
                    ...(!guardian ? { doctorNote: v.doctorNote } : {}),
                  },
                  lang,
                  !guardian,
                );
              }}
            >
              <HolidayDateField
                action={guardian ? "guardianRequest" : "receptionBooking"}
                timed
                label={lang === "ar" ? "تاريخ الحجز" : "Booking Date"}
                value={selectedDay}
                onChange={(date) => {
                  chooseDay(date);
                  setSlot("");
                }}
                required
              />
              <div className="wide">
                <SelectPatient
                  patients={patientOptions.filter(
                    (p) => !guardian || field(p, "verified", true),
                  )}
                  value={patientId}
                  onChange={(id) => {
                    setPatient(id);
                    updateWorkflowContext?.({
                      patientId: id,
                      patientName: patientOptions.find(
                        (patient) => patient.id === id,
                      )?.name,
                      visitId: "",
                    });
                  }}
                />
                {guardian && (
                  <More
                    resource={patients}
                    label={
                      lang === "ar"
                        ? "تحميل مرضى إضافيين"
                        : "Load More Patients"
                    }
                  />
                )}
              </div>
              <label className="field">
                <span>
                  {t("visitType")}
                  <RequiredMark />
                </span>
                <select
                  required
                  value={visitType}
                  aria-label={t("visitType")}
                  onChange={(e) => {
                    setType(e.target.value);
                    setSlot("");
                  }}
                >
                  <option value="" data-field-placeholder="true">
                    {fieldPlaceholder(t("visitType"), "select")}
                  </option>
                  {types
                    .filter((v) => v.enabled !== false)
                    .map((v) => (
                      <option value={v.id} key={v.id}>
                        {field(v, lang === "ar" ? "nameAr" : "nameEn")}
                      </option>
                    ))}
                </select>
              </label>
              <label className="field">
                <span>{t("priority")}</span>
                <select
                  value={priority}
                  aria-label={t("priority")}
                  onChange={(e) => {
                    setPriority(e.target.value);
                    setSlot("");
                  }}
                >
                  <option value="normal">{t("normal")}</option>
                  <option value="urgent">{t("urgent")}</option>
                </select>
              </label>
              <fieldset className="wide booking-slot-field">
                <legend>
                  {lang === "ar" ? "وقت الحجز" : "Booking Time"}
                  <RequiredMark />
                </legend>
                <State resource={slots}>
                  {!guardian &&
                    slots.data?.some((entry) => entry.capacityReached) && (
                      <p className="callout" role="status">
                        {lang === "ar"
                          ? "اكتمل العدد المحدد لهذا اليوم أو نوع الزيارة. يتطلب الحجز الإضافي تأكيد تجاوز العدد."
                          : "The daily or visit-type count is full. Additional bookings require confirmation to exceed the limit."}
                      </p>
                    )}
                  <div className="slots">
                    {(slots.data || []).map((s: any) => {
                      const start =
                        typeof s === "string" ? s : field(s, "startAt");
                      return (
                        <button
                          type="button"
                          className={slot === start ? "selected" : ""}
                          key={start}
                          onClick={() => setSlot(start)}
                          aria-label={touch ? date(start, lang) : undefined}
                        >
                          {touch ? time(start, lang) : date(start, lang)}
                        </button>
                      );
                    })}
                  </div>
                  {visitType && !(slots.data || []).length && (
                    <Empty context="selectedDayAppointmentSlots" />
                  )}
                </State>
              </fieldset>
              {visitType && (
                <p className="wide muted">
                  {money(
                    field(
                      types.find((x) => x.id === visitType) || {},
                      priority === "urgent" ? "urgentPriceMinor" : "priceMinor",
                    ),
                    lang,
                  )}
                </p>
              )}
              {!guardian && (
                <label className="field">
                  <span>
                    {lang === "ar" ? "مصدر الحجز" : "Booking Source"}
                    <RequiredMark />
                  </span>
                  <RegistrationSourceSelect
                    label={lang === "ar" ? "مصدر الحجز" : "Booking Source"}
                    value={bookingSource}
                    onChange={setSourceChoice}
                  />
                </label>
              )}
              <Field name="notes" label={t("notes")} type="textarea" />
              {!guardian && (
                <Field
                  name="doctorNote"
                  label={lang === "ar" ? "ملاحظة للطبيب" : "Note to Doctor"}
                  type="textarea"
                />
              )}
            </CommandForm>
          </Card>
        </div>
      </div>
    </div>
  );
}
function CancelAppointment({
  appointment,
  prefix,
}: {
  appointment: Row;
  prefix: string;
}) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <>
      <ActionButton action="cancel" onClick={() => setOpen(!open)}>
        {t("cancel")}
      </ActionButton>
      {open && (
        <CommandForm
          submitAction="cancel"
          onSubmit={(v) =>
            api(
              prefix + "/appointments/" + appointment.id + "/cancel",
              "POST",
              { version: appointment.version, reason: v.reason },
            )
          }
        >
          <Field name="reason" label={t("reason")} required />
        </CommandForm>
      )}
    </>
  );
}
export function Queue({ clinic }: { clinic: Row }) {
  const {
    t,
    notify,
    lang,
    actor,
    navigate,
    workflowContext,
    updateWorkflowContext,
    drafts: clinicalDrafts,
    receptionDrafts,
  } = useApp();
  const role = useActiveWorkspaceRole();
  const drafts =
    actor?.portal === "staff" && role === "assistant"
      ? receptionIntakeDrafts(receptionDrafts)
      : clinicalDrafts;
  const can = (permission: string) => hasPermission(actor, permission);
  const r = useResource<Row>(
    can("patients.read") ? "/staff/dashboard?view=workday" : null,
  );
  const patients = useResource<Row[]>(
    can("patients.read") ? "/staff/patients?search=" : null,
  );
  const config = useResource<Row>(
    can("patients.read") ? "/staff/workflow-settings" : null,
  );
  const [selected, setSelected] = useState<Row | null>(null);
  const [, setIntakeRevision] = useState(0);
  const exact = useResource<Row[]>(
    can("patients.read") && workflowContext?.visitId
      ? "/staff/visits?id=" + encodeURIComponent(workflowContext.visitId)
      : null,
  );
  useEffect(() => {
    if (workflowContext?.visitId) {
      const target =
        list(r.data?.queue).find(
          (visit) => visit.id === workflowContext.visitId,
        ) || exact.data?.find((visit) => visit.id === workflowContext.visitId);
      if (target) setSelected(target);
    }
  }, [workflowContext?.visitId, r.data, exact.data]);
  const [walkInPatient, setWalkInPatient] = useState("");
  const vitalFields = list(config.data?.vitals?.fields);
  const remote =
    selected && list(r.data?.queue).find((v) => v.id === selected.id);
  const visit = selected
    ? remote && remote.version >= selected.version
      ? remote
      : selected
    : null;
  const intakeKey = visit ? visit.patientId + "|" + visit.id + "|intake" : "";
  const editedVersion = drafts.current[intakeKey]?.fields.__visitVersion;
  const intakeChangedRemotely =
    !!visit && !!editedVersion && Number(editedVersion) !== visit.version;
  return (
    <div className="two-columns">
      <Card title={t("queue")}>
        <State resource={r}>
          <Rows
            emptyContext="receptionWorkdayVisits"
            rows={list(r.data?.queue)}
            onSelect={(visit) => {
              setSelected(visit);
              updateWorkflowContext?.({
                patientId: visit.patientId,
                patientName: visit.patientName,
                visitId: visit.id,
              });
            }}
            columns={[
              { key: "queueOrder", title: "#" },
              {
                key: "patientName",
                title: t("patient"),
                render: (patient) => (
                  <span className="patient-name-with-badges">
                    <PatientName>{patient.patientName}</PatientName>
                    <PatientNationalIdBadge patient={patient} />
                  </span>
                ),
              },
              { key: "chiefComplaint", title: t("chiefComplaint") },
              {
                key: "status",
                title: t("status"),
                render: (r) => <Badge>{r.status}</Badge>,
              },
            ]}
          />
        </State>
        {can("visits.manage") && (
          <details>
            <summary>
              {lang === "ar" ? "حضور بدون موعد" : "Walk-in Attendance"}
            </summary>
            <CommandForm
              onSubmit={async (v) => {
                await requireHolidayAvailability("directVisit", "", lang);
                await requireHolidayAvailability(
                  "directVisit",
                  v.slotAt.slice(0, 10),
                  lang,
                  "staff",
                  { startAt: timestamp(v.slotAt) },
                );
                const visit = await bookWithCapacityConfirmation(
                  "/staff/visits",
                  {
                    ...v,
                    slotAt: timestamp(v.slotAt),
                  },
                  lang,
                  true,
                );
                setSelected(visit);
                updateWorkflowContext?.({
                  patientId: visit.patientId,
                  patientName: (patients.data || []).find(
                    (patient) => patient.id === visit.patientId,
                  )?.name,
                  visitId: visit.id,
                });
                return visit;
              }}
            >
              <div className="wide">
                <SelectPatient
                  name="patientId"
                  required
                  patients={patients.data || []}
                  value={walkInPatient}
                  onChange={setWalkInPatient}
                />
              </div>
              <Field
                name="visitType"
                label={t("visitType")}
                required
                options={list(
                  config.data?.schedule?.visitTypes || clinic.visitTypes,
                ).map((v) => ({
                  value: v.id,
                  label: field(v, lang === "ar" ? "nameAr" : "nameEn"),
                }))}
              />
              <Field
                name="priority"
                label={t("priority")}
                defaultValue="normal"
                options={["normal", "urgent"].map((v) => ({
                  value: v,
                  label: t(v),
                }))}
              />
              <HolidayDateTimeField
                action="directVisit"
                name="slotAt"
                label={t("time")}
                required
              />
              <HolidayNotice action="directVisit" />
              <Field
                name="chiefComplaint"
                label={t("chiefComplaint")}
                type="textarea"
              />
              <Field
                name="doctorNote"
                label={lang === "ar" ? "ملاحظة للطبيب" : "Note to Doctor"}
                type="textarea"
              />
            </CommandForm>
          </details>
        )}
      </Card>
      {visit ? (
        <Card
          title={
            <PatientName>
              {field(visit, "patientName", t("patient"))}
            </PatientName>
          }
        >
          <PatientNationalIdBadge patient={visit} />
          <div className="row-actions">
            {can("clinical.read") && (
              <ActionButton
                action="open"
                onClick={() =>
                  navigate?.("clinical", {
                    patientId: visit.patientId,
                    patientName: visit.patientName,
                    visitId: visit.id,
                  })
                }
              >
                {lang === "ar" ? "فتح الزيارة عند الطبيب" : "Open Doctor Visit"}
              </ActionButton>
            )}
            {can("results.capture") && (
              <button
                onClick={() =>
                  navigate?.("results", {
                    patientId: visit.patientId,
                    patientName: visit.patientName,
                    visitId: visit.id,
                  })
                }
              >
                {lang === "ar" ? "استلام نتائج الفحوص" : "Receive Test Results"}
              </button>
            )}
          </div>
          {intakeChangedRemotely && (
            <div className="callout" role="status">
              <p>
                {lang === "ar"
                  ? "تغيّرت هذه الزيارة أثناء إدخالك. إدخالك محفوظ هنا؛ راجع آخر البيانات قبل حفظه فوق النسخة الحالية."
                  : "This visit changed while you were typing. Your input is retained; review the latest data before saving against the current version."}
              </p>
              <details>
                <summary>
                  {lang === "ar" ? "آخر بيانات محفوظة" : "Latest Saved Data"}
                </summary>
                <p>{visit.chiefComplaint || "—"}</p>
                {orderedMeasurementEntries(
                  Object.entries(parse(visit.observations) || {}),
                  vitalFields,
                ).map(([key, observation]) => (
                  <p key={key}>
                    {t(key)}:{" "}
                    <bdi>
                      {formattedMeasurementResult(
                        vitalFields.find((item) => item.key === key) || { key },
                        (observation as Row)?.value,
                        (observation as Row)?.unit,
                        lang,
                      )}
                    </bdi>
                    {measurementLinkedDetails(
                      vitalFields.find((item) => item.key === key) || { key },
                      observation as Row,
                      lang,
                    ).map((detail, index) => (
                      <span className="measurement-linked-value" key={index}>
                        {detail}
                      </span>
                    ))}
                  </p>
                ))}
              </details>
              <button
                onClick={() => {
                  const draft = drafts.current[intakeKey];
                  if (draft)
                    draft.fields.__visitVersion = String(visit.version);
                  setIntakeRevision((revision) => revision + 1);
                }}
              >
                {lang === "ar"
                  ? "راجعت التحديث — احتفظ بإدخالي للحفظ"
                  : "Reviewed update — keep my input for saving"}
              </button>
            </div>
          )}
          {[
            "visits.intake",
            "visits.intake.read",
            "visits.intake.create",
            "visits.intake.delete",
            "clinical.read",
          ].some(can) && (
            <VisitIntake
              visitId={visit.id}
              draftKey={intakeKey}
              onSaved={() => {
                delete drafts.current[intakeKey];
                r.reload();
                exact.reload();
              }}
            />
          )}
          <div className="row-actions">
            {can("visits.manage") &&
              ["waiting", "post_consultation"].includes(visit.status) && (
                <Action
                  path={"/staff/visits/" + visit.id + "/room-entry"}
                  body={{ version: visit.version }}
                  onDone={(result) => {
                    setSelected(result);
                    if (result.entryWarnings?.includes("out_of_turn"))
                      notify(
                        lang === "ar"
                          ? "تم تسجيل الدخول مع تجاوز الدور؛ هذه الزيارة لم تكن التالية في قائمة الانتظار."
                          : "Admitted out of turn; this visit was not next in the waiting list.",
                      );
                  }}
                >
                  {t("enter")}
                </Action>
              )}
            {can("visits.manage") && visit.status === "in_room" && (
              <RoomExitAction
                visitId={visit.id}
                version={visit.version}
                patientName={visit.patientName}
                onDone={setSelected}
              >
                {t("exit")}
              </RoomExitAction>
            )}
          </div>
          {can("visits.manage") && (
            <details>
              <summary>
                {lang === "ar" ? "إلغاء الحضور" : "Cancel Attendance"}
              </summary>
              <CommandForm
                submitAction="cancel"
                onSubmit={(v) =>
                  api("/staff/visits/" + visit.id + "/cancel", "POST", {
                    version: visit.version,
                    reason: v.reason,
                  })
                }
              >
                <Field name="reason" label={t("reason")} required />
              </CommandForm>
            </details>
          )}
          {can("visits.manage") && visit.status === "waiting" && (
            <details>
              <summary>
                {lang === "ar" ? "ترتيب الانتظار" : "Queue Order"}
              </summary>
              <CommandForm
                editFirst
                editKey={visit.id + ":" + visit.version}
                onSubmit={(v) =>
                  api("/staff/visits/" + visit.id + "/queue", "POST", {
                    version: visit.version,
                    queueOrder: Number(v.queueOrder),
                    reason: v.reason,
                  })
                }
              >
                <Field
                  name="queueOrder"
                  defaultValue={visit.queueOrder}
                  type="number"
                  label="#"
                  required
                  min={1}
                />
                <Field name="reason" label={t("reason")} required />
              </CommandForm>
            </details>
          )}
        </Card>
      ) : (
        <Card title={t("details")}>
          <Empty context="selectedQueueVisit" />
        </Card>
      )}
    </div>
  );
}
