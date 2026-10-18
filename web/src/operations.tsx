import { useEffect, useState } from "react";
import { GuardianBookingRequests } from "./guardian-booking-requests";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { PatientName } from "./patient-name";
import { RoomExitAction } from "./room-exit";
import { PatientDemographics as PatientForm } from "./patient-demographics";
import { patientBirthDate } from "./patient-birth";
import { CredentialReissue } from "./credentials";
import { bookWithCapacityConfirmation } from "./booking-capacity";
import {
  CalendarDays,
  DoorOpen,
  Stethoscope,
  Users,
  ClipboardList,
  X,
  Search,
  UserRound,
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
import { hasPermission, staffWorkspaceRole } from "./workspace-model";
import { receptionIntakeDrafts } from "./reception-state";
import { receptionPatientReference } from "./reception-model";
import { AppointmentSchedule } from "./appointment-schedule";
import {
  doctorAge,
  doctorBirthDate,
  DoctorPatientMeta,
} from "./doctor-patient-details";
import {
  Action,
  Badge,
  Card,
  CommandForm,
  date,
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
  const { t, lang } = useApp();
  const r = useResource<Row[]>("/staff/bindings?patientId=" + patientId);
  return (
    <details>
      <summary>
        {lang === "ar"
          ? "روابط أولياء الأمر والتحقق"
          : "Guardian bindings and verification"}
      </summary>
      <State resource={r}>
        {(r.data || []).map((b) => (
          <div key={b.id}>
            <p>
              {field(b, "guardianId")} · {b.relationship} · {b.evidenceNote}
            </p>
            {!field(b, "revokedAt") && (
              <CommandForm
                submitLabel={lang === "ar" ? "إلغاء الربط" : "Revoke binding"}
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
}: {
  guardians: Row[];
}) {
  const { t, lang } = useApp();
  const [id, setId] = useState("");
  const selected = guardians.find((user) => user.id === id);
  return (
    <Card
      title={
        lang === "ar"
          ? "استعادة دخول ولي الأمر"
          : "Guardian account access recovery"
      }
    >
      <Field
        name="recoveryGuardianId"
        label={t("guardian")}
        onValue={setId}
        options={guardians.map((user) => ({
          value: user.id,
          label: user.name + " · " + user.username,
        }))}
      />
      {selected && <CredentialReissue key={id} user={selected} guardian />}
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
  const patients = useResource<Row[]>(
    patientId || !canReadPatients ? null : "/staff/patients?search=",
  );
  const visits = useResource<Row[]>(
    selectedPatient &&
      (canReadPatients || hasPermission(actor, "guardians.manage"))
      ? canReadPatients
        ? "/staff/visits?patientId=" + encodeURIComponent(selectedPatient)
        : "/staff/patients/" +
          encodeURIComponent(selectedPatient) +
          "/attended-visits?limit=25"
      : null,
  );
  return (
    <CommandForm
      onSubmit={async (v, form) => {
        if (!new FormData(form).has("inPerson"))
          throw new Error(
            lang === "ar"
              ? "أكد التحقق الفعلي داخل العيادة"
              : "Confirm actual in-person verification",
          );
        return api("/staff/bindings", "POST", {
          guardianId: guardianId || v.guardianId,
          patientId: selectedPatient,
          visitId: v.visitId,
          inPerson: true,
          relationship: relationship || v.relationship,
          evidenceNote: v.evidenceNote,
          ...(requestId ? { requestId } : {}),
        });
      }}
    >
      {!patientId && (
        <div className="wide">
          <SelectPatient
            patients={patients.data || []}
            value={selectedPatient}
            onChange={setPatient}
          />
        </div>
      )}
      {!guardianId && (
        <Field
          name="guardianId"
          label={t("guardian")}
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
            ? "الزيارة التي حضر فيها الطفل فعلياً"
            : "Actual attended visit"
        }
        required
        options={(visits.data || [])
          .filter(
            (v) =>
              field(v, "patientId") === selectedPatient &&
              !field(v, "cancelledAt") &&
              v.status !== "cancelled" &&
              field(v, "arrivedAt"),
          )
          .map((v) => ({
            value: v.id,
            label: date(field(v, "arrivedAt"), lang) + " · " + t(v.status),
          }))}
      />
      {!relationship && (
        <Field name="relationship" label={t("relationship")} required />
      )}
      <div className="wide">
        <More
          resource={visits}
          label={
            lang === "ar"
              ? "تحميل زيارات حضور أقدم"
              : "Load older attended visits"
          }
        />
      </div>
      <Field
        name="evidenceNote"
        label={
          lang === "ar"
            ? "دليل الهوية وصلة القرابة"
            : "Identity and relationship evidence"
        }
        type="textarea"
        required
      />
      <label className="check wide">
        <input type="checkbox" name="inPerson" required />
        {lang === "ar"
          ? "راجعت هوية ولي الأمر وصلة القرابة حضورياً في هذه الزيارة"
          : "I verified guardian identity and relationship in person during this visit"}
      </label>
    </CommandForm>
  );
}
export function ProvisionGuardian() {
  const { t, lang, actor } = useApp();
  const [credentials, setCredentials] = useState<Row | null>(null);
  if (!actor?.permissions.some((p) => p === "*" || p === "guardians.manage"))
    return null;
  return (
    <Card
      title={
        lang === "ar"
          ? "إنشاء حساب ولي أمر في العيادة"
          : "Create guardian account at the clinic"
      }
    >
      <CommandForm
        onSubmit={async (v) =>
          setCredentials(
            await api("/staff/guardian-accounts", "POST", {
              name: v.name,
              phone: v.phone,
              identity: v.identity,
              address: v.address,
              username: v.username || undefined,
            }),
          )
        }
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
      {credentials && (
        <div className="callout">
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
            <button
              onClick={() => {
                const win = window.open("", "_blank", "width=600,height=500");
                if (!win) return;
                win.document.title = "Guardian account";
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
                    : "Valid for 24 hours and a single use. Change password at first sign-in.");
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
    </Card>
  );
}
export function ChildRequestReview({ patientId }: { patientId?: string } = {}) {
  const { t, lang, actor } = useApp();
  const allowed =
    actor?.permissions.includes("*") ||
    actor?.permissions.includes("guardians.manage");
  const r = useResource<Row[]>(allowed ? "/staff/child-requests" : null);
  const patients = useResource<Row[]>(
    allowed && hasPermission(actor, "patients.read")
      ? "/staff/patients?search="
      : null,
  );
  if (!allowed) return null;
  return (
    <Card
      title={
        lang === "ar" ? "طلبات تسجيل الأطفال" : "Child registration requests"
      }
    >
      <State resource={r}>
        {(r.data || [])
          .filter((q) => q.status === "pending")
          .map((q) => (
            <details key={q.id}>
              <summary>
                <PatientName>{q.name}</PatientName> · {q.dob} · {q.relationship}
              </summary>
              <p className="muted">
                {lang === "ar"
                  ? "طابق الطفل مع ملفه الفعلي، أو سجّله أولاً ثم أكّد دليل التحقق."
                  : "Match the child to the actual patient registry, or register the patient first, then record verification evidence."}
              </p>
              <VerifyBinding
                patientId={patientId}
                guardianId={field(q, "guardianId")}
                requestId={q.id}
                relationship={q.relationship}
              />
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
  const tasks = list(r.data?.tasks);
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
          { key: "pendingTasks", label: "tasksCount", icon: ClipboardList },
        ].map((c) => (
          <Card key={c.key}>
            <div className="metric-icon">
              <c.icon size={23} />
            </div>
            <p>{t(c.label)}</p>
            <strong>
              {c.key === "pendingTasks"
                ? String(tasks.length) + (r.data?.tasksHasMore ? "+" : "")
                : field(counts, c.key, "—")}
            </strong>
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
                    : "Outstanding charges"
                  : lang === "ar"
                    ? "رصيد مقدم غير مخصص"
                    : "Unallocated advance credits"}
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
              <p>{lang === "ar" ? "الغرفة متاحة" : "Room available"}</p>
            )}
          </div>
        </Card>
      </div>
      <Card title={t("tasks")}>
        <Rows
          rows={tasks}
          columns={[
            { key: "title", title: t("title") },
            { key: "patientName", title: t("patient") },
            {
              key: "status",
              title: t("status"),
              render: (r) => <Badge>{r.status}</Badge>,
            },
          ]}
        />
      </Card>
    </State>
  );
}
export function Patients() {
  const { t, lang, actor, navigate, workflowContext } = useApp();
  const doctor = staffWorkspaceRole(actor) === "doctor";
  const can = (permission: string) => hasPermission(actor, permission);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Row | null>(
    workflowContext?.patientId
      ? { id: workflowContext.patientId, name: workflowContext.patientName }
      : null,
  );
  const [create, setCreate] = useState(false);
  const [profileTab, setProfileTab] = useState("basic");
  const r = useResource<Row[]>(
    can("patients.read")
      ? "/staff/patients?search=" + encodeURIComponent(query)
      : null,
  );
  const profile = useResource<Row>(
    selected ? "/staff/patients/" + selected.id : null,
  );
  const duplicate = useResource<Row[]>(
    selected && can("patients.merge")
      ? "/staff/patients/" + selected.id + "/duplicates"
      : null,
  );
  const history = useResource<Row[]>(
    selected ? "/staff/patients/" + selected.id + "/history" : null,
  );
  const guardians = useResource<Row[]>(
    can("guardians.manage") ? "/staff/guardians?search=" : null,
  );
  const bindings = useResource<Row[]>(
    selected && can("guardians.manage")
      ? "/staff/bindings?patientId=" + selected.id
      : null,
  );
  const patient = profile.data || selected;
  const searchControls = (
    <div className="toolbar">
      <form
        className="search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(search);
        }}
      >
        {doctor ? (
          <button type="submit" aria-label={t("search")}>
            <Search size={24} aria-hidden="true" />
          </button>
        ) : (
          <Search size={18} />
        )}
        <input
          aria-label={t("search")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            lang === "ar"
              ? "اسم الطفل، الهاتف أو رقم الملف"
              : "Child name, phone or record number"
          }
        />
        {!doctor && <button type="submit">{t("search")}</button>}
      </form>
      {can("patients.register") && (
        <button className="primary" onClick={() => setCreate(!create)}>
          {doctor && <Plus size={22} aria-hidden="true" />}
          {doctor ? (
            lang === "ar" ? (
              "مريض جديد"
            ) : (
              "New patient"
            )
          ) : (
            <>
              {t("new")} {t("patient")}
            </>
          )}
        </button>
      )}
    </div>
  );
  return (
    <div className="doctor-patients">
      {create && can("patients.register") && (
        <Card title={t("new")}>
          <PatientForm
            onSubmit={async (v) => {
              const p = await api("/staff/patients", "POST", {
                ...v,
                temporary: v.temporary === "true",
              });
              setSelected(p);
              setCreate(false);
            }}
          />
        </Card>
      )}
      <div className={selected ? "master-detail" : ""}>
        <Card className="patient-directory" title={t("patients")}>
          {searchControls}
          <State resource={r}>
            <Rows
              scrollLabel={
                doctor
                  ? lang === "ar"
                    ? "قائمة المرضى، قابلة للتمرير الأفقي"
                    : "Patients, scroll horizontally for more columns"
                  : undefined
              }
              rows={r.data || []}
              onSelect={(row) => {
                setSelected(row);
                setProfileTab("basic");
              }}
              selectedId={selected?.id}
              columns={[
                {
                  key: "name",
                  title: t("name"),
                  render: doctor
                    ? (row) => (
                        <span className="doctor-patient-name">
                          {lang === "ar" ? (
                            <ChevronLeft size={19} aria-hidden="true" />
                          ) : (
                            <ChevronRight size={19} aria-hidden="true" />
                          )}
                          <strong>
                            <PatientName>{row.name}</PatientName>
                          </strong>
                          <PatientNationalIdBadge patient={row} />
                        </span>
                      )
                    : (row) => (
                        <span className="patient-name-with-badges">
                          <PatientName>{row.name}</PatientName>
                          <PatientNationalIdBadge patient={row} />
                        </span>
                      ),
                },
                {
                  key: "dob",
                  title: t("dob"),
                  render: (row) =>
                    doctor
                      ? doctorBirthDate(row, lang)
                      : patientBirthDate(row, lang),
                },
                ...(doctor
                  ? [
                      {
                        key: "age",
                        title: lang === "ar" ? "العمر" : "Age",
                        render: (row: Row) => doctorAge(row, day(), lang),
                      },
                    ]
                  : []),
                ...(!doctor ? [{ key: "phone", title: t("phone") }] : []),
                {
                  key: "id",
                  title: lang === "ar" ? "رقم الملف" : "Record ID",
                  render: (r) => (
                    <span className={doctor ? "mono" : "mono small"}>
                      {receptionPatientReference(r)}
                    </span>
                  ),
                },
                ...(doctor
                  ? [
                      {
                        key: "phone",
                        title: t("phone"),
                        render: (row: Row) => <bdi>{row.phone || "—"}</bdi>,
                      },
                    ]
                  : []),
              ]}
            />
          </State>
        </Card>
        {selected && (
          <Card
            className="patient-profile"
            title={<PatientName>{field(patient!, "name")}</PatientName>}
            aside={
              <div className="patient-profile-aside">
                <button
                  aria-label={
                    lang === "ar" ? "إغلاق ملف الطفل" : "Close patient file"
                  }
                  onClick={() => setSelected(null)}
                >
                  <X size={18} />
                </button>
                {doctor && (
                  <span className="doctor-profile-avatar">
                    <UserRound size={40} aria-hidden="true" />
                  </span>
                )}
              </div>
            }
          >
            <State resource={profile}>
              <PatientNationalIdBadge patient={patient || undefined} />
              <p className="muted">
                {lang === "ar" ? "رقم الملف" : "Record ID"}:{" "}
                {receptionPatientReference(patient!)}
              </p>
              {doctor && (
                <p className="doctor-profile-birth">
                  {doctorAge(patient!, day(), lang)} ·{" "}
                  {doctorBirthDate(patient!, lang)}
                </p>
              )}
              <div className="row-actions">
                {can("appointments.manage") && (
                  <button
                    onClick={() =>
                      navigate?.("appointments", {
                        patientId: selected.id,
                        patientName: patient!.name,
                      })
                    }
                  >
                    {doctor && <CalendarDays size={21} aria-hidden="true" />}
                    {lang === "ar"
                      ? "حجز موعد لهذا الطفل"
                      : "Book for this child"}
                  </button>
                )}
                {(can("patients.read") || can("clinical.read")) && (
                  <button
                    onClick={() =>
                      navigate?.(doctor ? "clinical" : "patient-file", {
                        patientId: selected.id,
                        patientName: patient!.name,
                        visitId: "",
                      })
                    }
                  >
                    {doctor && <FileText size={21} aria-hidden="true" />}
                    {doctor
                      ? lang === "ar"
                        ? "فتح السجل السريري"
                        : "Open clinical record"
                      : lang === "ar"
                        ? "فتح ملف المريض"
                        : "Open patient file"}
                  </button>
                )}
              </div>
              <div
                className="patient-profile-tabs"
                role="group"
                aria-label={
                  lang === "ar" ? "بيانات ملف الطفل" : "Patient file sections"
                }
              >
                {[
                  [
                    "basic",
                    lang === "ar" ? "البيانات الأساسية" : "Basic details",
                  ],
                  [
                    "contacts",
                    lang === "ar"
                      ? "التواصل وأولياء الأمور"
                      : "Contacts and guardians",
                  ],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    aria-pressed={profileTab === id}
                    onClick={() => setProfileTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div hidden={profileTab !== "basic"}>
                {doctor && (
                  <h3 className="doctor-profile-section-title">
                    {lang === "ar" ? "معلومات الطفل" : "Patient information"}
                  </h3>
                )}
                <dl className="patient-profile-summary">
                  {[
                    [t("name"), patient!.name],
                    [
                      lang === "ar" ? "رقم الملف" : "Record ID",
                      receptionPatientReference(patient!),
                    ],
                    [
                      t("dob"),
                      doctor
                        ? doctorBirthDate(patient!, lang)
                        : patientBirthDate(patient!, lang),
                    ],
                    ...(doctor
                      ? [
                          [
                            lang === "ar" ? "العمر" : "Age",
                            doctorAge(patient!, day(), lang),
                          ],
                        ]
                      : []),
                    [t("gender"), patient!.gender ? t(patient!.gender) : "—"],
                    ...(!doctor
                      ? [
                          [t("phone"), patient!.phone],
                          [t("address"), patient!.address],
                        ]
                      : []),
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value || "—"}</dd>
                    </div>
                  ))}
                </dl>
                {doctor && (
                  <>
                    <h3 className="doctor-profile-section-title">
                      {lang === "ar"
                        ? "معلومات التواصل"
                        : "Contact information"}
                    </h3>
                    <dl className="patient-profile-summary">
                      {list(parse(patient!.contacts)).map((contact, index) => (
                        <div key={index}>
                          <dt>
                            {contact.relationship ||
                              (lang === "ar" ? "جهة التواصل" : "Contact")}
                          </dt>
                          <dd>
                            {contact.name}
                            {contact.phone &&
                              contact.phone !== patient!.phone && (
                                <>
                                  {" "}
                                  · <bdi>{contact.phone}</bdi>
                                </>
                              )}
                          </dd>
                        </div>
                      ))}
                      <div>
                        <dt>{t("phone")}</dt>
                        <dd>
                          <bdi>{patient!.phone || "—"}</bdi>
                        </dd>
                      </div>
                      <div>
                        <dt>{t("address")}</dt>
                        <dd>{patient!.address || "—"}</dd>
                      </div>
                    </dl>
                  </>
                )}
                {can("patients.register") && (
                  <details className="patient-profile-tools">
                    <summary>
                      {lang === "ar"
                        ? "تعديل بيانات الطفل"
                        : "Edit patient details"}
                    </summary>
                    <PatientForm
                      key={patient!.id + "|" + patient!.version}
                      patient={patient!}
                      onSubmit={(v) =>
                        api("/staff/patients/" + selected.id, "PUT", {
                          ...v,
                          version: field(patient!, "version"),
                          temporary: v.temporary === "true",
                        })
                      }
                    />
                  </details>
                )}
              </div>
              <div hidden={profileTab !== "contacts"}>
                <dl className="patient-profile-summary">
                  <div>
                    <dt>{t("phone")}</dt>
                    <dd>{patient!.phone || "—"}</dd>
                  </div>
                  <div>
                    <dt>{t("address")}</dt>
                    <dd>{patient!.address || "—"}</dd>
                  </div>
                </dl>
                {list(parse(patient!.contacts)).map((contact, index) => (
                  <div className="patient-contact" key={index}>
                    <strong>{contact.name}</strong>
                    <p>
                      {contact.relationship} · <bdi>{contact.phone}</bdi>
                    </p>
                  </div>
                ))}
                {can("guardians.manage") && (
                  <details>
                    <summary>
                      {lang === "ar"
                        ? "ربط ولي الأمر بعد التحقق"
                        : "Verify guardian binding"}
                    </summary>
                    <VerifyBinding
                      patientId={selected.id}
                      guardians={guardians.data || []}
                    />
                  </details>
                )}
                {can("guardians.manage") && (
                  <BindingReview patientId={selected.id} />
                )}
              </div>
              {can("patients.merge") && (
                <details>
                  <summary>
                    {lang === "ar"
                      ? "مراجعة التكرار والدمج"
                      : "Duplicate review and merge"}
                  </summary>
                  <State resource={duplicate}>
                    <Rows
                      rows={duplicate.data || []}
                      columns={[
                        { key: "name", title: t("name") },
                        { key: "phone", title: t("phone") },
                      ]}
                    />
                  </State>
                  <CommandForm
                    onSubmit={(v) =>
                      api("/staff/patients/" + selected.id + "/merge", "POST", {
                        targetId: v.targetId,
                        reason: v.reason,
                        version: patient!.version,
                        bindingResolutions: (bindings.data || [])
                          .filter((b) => !field(b, "revokedAt"))
                          .map((b) => ({
                            bindingId: b.id,
                            action: v["binding_" + b.id],
                            reason: v["bindingReason_" + b.id],
                          })),
                      })
                    }
                  >
                    <Field
                      name="targetId"
                      label={
                        lang === "ar" ? "الملف الرئيسي" : "Canonical patient"
                      }
                      required
                      options={(r.data || [])
                        .filter((p) => p.id !== selected.id)
                        .map((p) => ({ value: p.id, label: p.name }))}
                    />
                    <Field name="reason" label={t("reason")} required />
                    {(bindings.data || [])
                      .filter((b) => !field(b, "revokedAt"))
                      .map((b) => (
                        <div key={b.id} className="wide">
                          <Field
                            name={"binding_" + b.id}
                            label={
                              lang === "ar"
                                ? "قرار ربط ولي الأمر " + field(b, "guardianId")
                                : "Binding decision " + field(b, "guardianId")
                            }
                            required
                            options={[
                              {
                                value: "retain-source",
                                label:
                                  lang === "ar"
                                    ? "الاحتفاظ بالربط للهوية الأصلية"
                                    : "Retain original identity binding",
                              },
                              {
                                value: "revoke",
                                label:
                                  lang === "ar"
                                    ? "إلغاء الربط"
                                    : "Revoke binding",
                              },
                            ]}
                          />
                          <Field
                            name={"bindingReason_" + b.id}
                            label={t("reason")}
                            required
                          />
                        </div>
                      ))}
                  </CommandForm>
                </details>
              )}
              <details>
                <summary>
                  {lang === "ar"
                    ? "سجل تعديلات بيانات الطفل"
                    : "Patient demographic amendment history"}
                </summary>
                <State
                  resource={history}
                  moreLabel={
                    lang === "ar"
                      ? "تحميل تعديلات أقدم"
                      : "Load older amendments"
                  }
                >
                  <Rows
                    rows={history.data || []}
                    columns={[
                      {
                        key: "createdAt",
                        title: t("date"),
                        render: (row) => date(row.createdAt, lang),
                      },
                      { key: "action", title: t("type") },
                      { key: "reason", title: t("reason") },
                      {
                        key: "actorId",
                        title: lang === "ar" ? "المستخدم" : "Actor",
                      },
                    ]}
                  />
                </State>
              </details>
            </State>
          </Card>
        )}
      </div>
      <ChildRequestReview />
      <More
        resource={guardians}
        label={
          lang === "ar"
            ? "تحميل حسابات أولياء أمر إضافية"
            : "Load more guardian accounts"
        }
      />
      {(actor?.permissions.includes("*") ||
        actor?.permissions.includes("guardians.manage")) && (
        <GuardianCredentialRecovery guardians={guardians.data || []} />
      )}
      <ProvisionGuardian />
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
  const can = (permission: string) => hasPermission(actor, permission);
  const doctor = !guardian && staffWorkspaceRole(actor) === "doctor";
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
                aria-label={lang === "ar" ? "اليوم السابق" : "Previous day"}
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
            <input
              type="date"
              lang="en"
              value={selectedDay}
              onChange={(e) => chooseDay(e.target.value)}
            />
          </label>
          {doctor && (
            <button
              aria-label={lang === "ar" ? "اليوم التالي" : "Next day"}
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
                        {lang === "ar" ? "دور الحجز" : "Booking position"}{" "}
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
          title={lang === "ar" ? "تفاصيل الموعد" : "Appointment details"}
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
                      {lang === "ar" ? "دور الحجز" : "Booking position"}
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
              onSubmit={(v) => {
                if (!slot)
                  throw new Error(
                    lang === "ar"
                      ? "اختر وقتاً متاحاً"
                      : "Select an available slot",
                  );
                return bookWithCapacityConfirmation(
                  prefix + "/appointments",
                  {
                    patientId,
                    startAt: slot,
                    visitType,
                    priority,
                    source: v.source || "guardian",
                    notes: v.notes,
                  },
                  lang,
                  !guardian,
                );
              }}
            >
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
                        ? "تحميل أطفال إضافيين"
                        : "Load more children"
                    }
                  />
                )}
              </div>
              <label className="field">
                <span>{t("visitType")}</span>
                <select
                  required
                  value={visitType}
                  aria-label={t("visitType")}
                  onChange={(e) => {
                    setType(e.target.value);
                    setSlot("");
                  }}
                >
                  <option value="">—</option>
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
              <div className="wide">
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
                        >
                          {date(start, lang)}
                        </button>
                      );
                    })}
                  </div>
                  {visitType && !(slots.data || []).length && <Empty />}
                </State>
              </div>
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
                <Field
                  name="source"
                  label={lang === "ar" ? "مصدر الحجز" : "Booking source"}
                  required
                  options={["phone", "walk-in", "staff", "guardian"].map(
                    (x) => ({
                      value: x,
                      label: t(x),
                    }),
                  )}
                />
              )}
              <Field name="notes" label={t("notes")} type="textarea" />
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
      <button onClick={() => setOpen(!open)}>{t("cancel")}</button>
      {open && (
        <CommandForm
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
  const drafts =
    actor?.portal === "staff" && staffWorkspaceRole(actor) === "assistant"
      ? receptionIntakeDrafts(receptionDrafts)
      : clinicalDrafts;
  const can = (permission: string) => hasPermission(actor, permission);
  const r = useResource<Row>(can("patients.read") ? "/staff/dashboard" : null);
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
              {lang === "ar" ? "حضور بدون موعد" : "Walk-in attendance"}
            </summary>
            <CommandForm
              onSubmit={async (v) => {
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
              <Field
                name="slotAt"
                label={t("time")}
                required
                type="datetime-local"
              />
              <Field
                name="chiefComplaint"
                label={t("chiefComplaint")}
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
              <button
                onClick={() =>
                  navigate?.("clinical", {
                    patientId: visit.patientId,
                    patientName: visit.patientName,
                    visitId: visit.id,
                  })
                }
              >
                {lang === "ar" ? "فتح الزيارة عند الطبيب" : "Open doctor visit"}
              </button>
            )}
            {can("tasks.manage") && (
              <button
                onClick={() =>
                  navigate?.("tasks", {
                    patientId: visit.patientId,
                    patientName: visit.patientName,
                    visitId: visit.id,
                  })
                }
              >
                {lang === "ar"
                  ? "أوامر الطبيب لهذا الطفل"
                  : "Doctor orders for this child"}
              </button>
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
                {lang === "ar" ? "استلام نتائج الفحوص" : "Receive test results"}
              </button>
            )}
          </div>
          {visit.clinicalFinalizedAt && (
            <p className="callout">
              {lang === "ar"
                ? "تم التوقيع السريري. راجع خروج الغرفة وأوامر الطبيب."
                : "Clinical work is signed. Review room exit and doctor tasks."}
            </p>
          )}
          {intakeChangedRemotely && (
            <div className="callout" role="status">
              <p>
                {lang === "ar"
                  ? "تغيّرت هذه الزيارة أثناء إدخالك. إدخالك محفوظ هنا؛ راجع آخر البيانات قبل حفظه فوق النسخة الحالية."
                  : "This visit changed while you were typing. Your input is retained; review the latest data before saving against the current version."}
              </p>
              <details>
                <summary>
                  {lang === "ar" ? "آخر بيانات محفوظة" : "Latest saved data"}
                </summary>
                <p>{visit.chiefComplaint || "—"}</p>
                {Object.entries(parse(visit.observations) || {}).map(
                  ([key, observation]) => (
                    <p key={key}>
                      {t(key)}: {(observation as Row)?.value}{" "}
                      {(observation as Row)?.unit}
                    </p>
                  ),
                )}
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
          {(can("visits.intake") || can("clinical.write")) && (
            <State resource={config}>
              <CommandForm
                editFirst={
                  !!visit.chiefComplaint ||
                  Object.keys(parse(visit.observations) || {}).length > 0
                }
                editKey={visit.id + ":" + visit.version}
                key={
                  visit.id +
                  "|" +
                  (drafts.current[intakeKey]?.fields.__visitVersion ||
                    visit.version)
                }
                reset={false}
                draft={drafts.current[intakeKey]?.fields}
                onDraft={(fields) => {
                  drafts.current[intakeKey] = {
                    fields: {
                      ...fields,
                      __visitVersion:
                        drafts.current[intakeKey]?.fields.__visitVersion ||
                        String(visit.version),
                    },
                    medicines: [],
                    task: false,
                  };
                  setIntakeRevision((revision) => revision + 1);
                }}
                onSubmit={(v) => {
                  const observations = Object.fromEntries(
                    vitalFields
                      .filter(
                        (f) => f.key !== "chiefComplaint" && v[f.key] !== "",
                      )
                      .map((f) => [
                        f.key,
                        {
                          value: Number(v[f.key]),
                          unit: f.unit,
                          measuredAt: new Date().toISOString(),
                          ...(f.key === "height" ? { posture: v.posture } : {}),
                        },
                      ]),
                  );
                  return api(
                    "/staff/visits/" + visit.id + "/observations",
                    "POST",
                    {
                      version: Number(
                        drafts.current[intakeKey]?.fields.__visitVersion ||
                          visit.version,
                      ),
                      chiefComplaint: v.chiefComplaint,
                      observations,
                      reason: v.reason,
                    },
                  ).then((data) => {
                    delete drafts.current[intakeKey];
                    setSelected(data);
                    return data;
                  });
                }}
              >
                <Field
                  name="chiefComplaint"
                  label={t("chiefComplaint")}
                  required
                  type="textarea"
                  defaultValue={field(visit, "chiefComplaint")}
                />
                {vitalFields
                  .filter((v) => v.key !== "chiefComplaint")
                  .map((v) => (
                    <Field
                      key={v.key}
                      name={v.key}
                      type="number"
                      step="any"
                      min={0}
                      required={
                        v.required ||
                        list(parse(visit.requirements)).includes(v.key as any)
                      }
                      label={
                        field(
                          v,
                          lang === "ar" ? "nameAr" : "nameEn",
                          t(v.key),
                        ) + (v.unit ? " · " + v.unit : "")
                      }
                      defaultValue={parse(visit.observations)?.[v.key]?.value}
                    />
                  ))}
                <Field
                  name="posture"
                  label={
                    lang === "ar"
                      ? "وضع قياس الطول"
                      : "Height measurement posture"
                  }
                  options={[
                    {
                      value: "recumbent",
                      label: lang === "ar" ? "مستلقي" : "Recumbent",
                    },
                    {
                      value: "standing",
                      label: lang === "ar" ? "واقف" : "Standing",
                    },
                  ]}
                />
                <Field name="reason" label={t("reason")} />
              </CommandForm>
            </State>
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
                {lang === "ar" ? "إلغاء الحضور" : "Cancel attendance"}
              </summary>
              <CommandForm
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
                {lang === "ar" ? "ترتيب الانتظار" : "Queue order"}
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
          <Empty />
        </Card>
      )}
    </div>
  );
}
