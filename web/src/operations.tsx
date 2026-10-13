import { useEffect, useState } from "react";
import { CredentialReissue } from "./credentials";
import { bookWithCapacityConfirmation } from "./booking-capacity";
import {
  CalendarDays,
  DoorOpen,
  Stethoscope,
  Users,
  ClipboardList,
  Search,
} from "lucide-react";
import { api, field, list, children, parse, type Row } from "./api";
import { hasPermission, staffWorkspaceRole } from "./workspace-model";
import { receptionIntakeDrafts } from "./reception-state";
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
function BindingReview({ patientId }: { patientId: string }) {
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
function GuardianCredentialRecovery({ guardians }: { guardians: Row[] }) {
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
function VerifyBinding({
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
    selectedPatient && canReadPatients
      ? "/staff/visits?patientId=" + selectedPatient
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
function ProvisionGuardian() {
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
function ChildRequestReview() {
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
                {q.name} · {q.dob} · {q.relationship}
              </summary>
              <p className="muted">
                {lang === "ar"
                  ? "طابق الطفل مع ملفه الفعلي، أو سجّله أولاً ثم أكّد دليل التحقق."
                  : "Match the child to the actual patient registry, or register the patient first, then record verification evidence."}
              </p>
              <VerifyBinding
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
                <h3>{field(room, "patientName", field(room, "visitId"))}</h3>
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
  const can = (permission: string) => hasPermission(actor, permission);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Row | null>(
    workflowContext?.patientId
      ? { id: workflowContext.patientId, name: workflowContext.patientName }
      : null,
  );
  const [create, setCreate] = useState(false);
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
  return (
    <>
      <div className="toolbar">
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search);
          }}
        >
          <Search size={18} />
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
          <button type="submit">{t("search")}</button>
        </form>
        {can("patients.register") && (
          <button className="primary" onClick={() => setCreate(!create)}>
            {t("new")} {t("patient")}
          </button>
        )}
      </div>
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
        <Card title={t("patients")}>
          <State resource={r}>
            <Rows
              rows={r.data || []}
              onSelect={setSelected}
              columns={[
                { key: "name", title: t("name") },
                { key: "dob", title: t("dob") },
                { key: "phone", title: t("phone") },
                {
                  key: "id",
                  title: lang === "ar" ? "رقم الملف" : "Record ID",
                  render: (r) => <span className="mono small">{r.id}</span>,
                },
              ]}
            />
          </State>
        </Card>
        {selected && (
          <Card
            title={field(patient!, "name")}
            aside={<button onClick={() => setSelected(null)}>×</button>}
          >
            <State resource={profile}>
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
                    {lang === "ar"
                      ? "حجز موعد لهذا الطفل"
                      : "Book for this child"}
                  </button>
                )}
                {can("clinical.read") && (
                  <button
                    onClick={() =>
                      navigate?.("clinical", {
                        patientId: selected.id,
                        patientName: patient!.name,
                        visitId: "",
                      })
                    }
                  >
                    {lang === "ar"
                      ? "فتح السجل السريري"
                      : "Open clinical record"}
                  </button>
                )}
                {can("payments.record") && (
                  <button
                    onClick={() =>
                      navigate?.("finance", {
                        patientId: selected.id,
                        patientName: patient!.name,
                        visitId: "",
                      })
                    }
                  >
                    {lang === "ar" ? "فتح حساب الطفل" : "Open patient account"}
                  </button>
                )}
              </div>
              {can("patients.register") ? (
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
              ) : (
                <dl>
                  <div>
                    <dt>{t("dob")}</dt>
                    <dd>{patient!.dob || "—"}</dd>
                  </div>
                  <div>
                    <dt>{t("phone")}</dt>
                    <dd>{patient!.phone || "—"}</dd>
                  </div>
                  <div>
                    <dt>{t("address")}</dt>
                    <dd>{patient!.address || "—"}</dd>
                  </div>
                </dl>
              )}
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
              {can("guardians.manage") && (
                <BindingReview patientId={selected.id} />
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
    </>
  );
}
function PatientForm({
  patient,
  onSubmit,
}: {
  patient?: Row;
  onSubmit: (v: Row) => Promise<any>;
}) {
  const { t, lang } = useApp();
  const [temporary, setTemporary] = useState(!!patient?.temporary);
  const [contacts, setContacts] = useState<Row[]>(
    list(parse(patient?.contacts)),
  );
  return (
    <CommandForm
      key={patient?.id}
      reset={!patient}
      onSubmit={(v) =>
        onSubmit({
          name: v.name,
          dob: v.dob,
          gender: v.gender,
          phone: v.phone,
          address: v.address,
          temporary: v.temporary,
          identityReason: v.identityReason,
          guardians: list(parse(patient?.guardians)),
          contacts,
          ...(patient
            ? { reason: v.reason }
            : { duplicateReason: v.duplicateReason }),
        })
      }
    >
      <Field
        name="name"
        label={t("name")}
        required
        defaultValue={patient?.name}
      />
      <Field
        name="dob"
        label={t("dob")}
        type="date"
        required={!temporary}
        defaultValue={patient?.dob}
      />
      <Field
        name="gender"
        label={t("gender")}
        options={["male", "female", "unknown"].map((k) => ({
          value: k,
          label: t(k),
        }))}
        defaultValue={patient?.gender || "unknown"}
      />
      <Field
        name="phone"
        label={t("phone")}
        required={!temporary}
        type="tel"
        defaultValue={patient?.phone}
      />
      <Field
        name="address"
        label={t("address")}
        defaultValue={patient?.address}
      />
      <Field
        name="temporary"
        label={lang === "ar" ? "هوية المريض" : "Identity status"}
        defaultValue={String(Boolean(patient?.temporary))}
        onValue={(value) => setTemporary(value === "true")}
        options={[
          {
            value: "false",
            label: lang === "ar" ? "بيانات مكتملة" : "Complete identity",
          },
          {
            value: "true",
            label:
              lang === "ar" ? "مؤقت للطوارئ" : "Temporary emergency identity",
          },
        ]}
      />
      <Field
        name="identityReason"
        label={
          lang === "ar" ? "سبب الهوية المؤقتة" : "Temporary identity reason"
        }
        defaultValue={field(patient || {}, "identityReason")}
        required={temporary}
      />
      <div className="wide">
        <p>{lang === "ar" ? "جهات الاتصال" : "Contact persons"}</p>
        {contacts.map((contact, index) => (
          <div className="clinical-history-row" key={index}>
            {["name", "phone", "relationship"].map((key) => (
              <label className="field" key={key}>
                <span>{t(key)}</span>
                <input
                  type={key === "phone" ? "tel" : "text"}
                  value={contact[key] || ""}
                  required={key === "name"}
                  onChange={(event) =>
                    setContacts(
                      contacts.map((item, i) =>
                        i === index
                          ? { ...item, [key]: event.target.value }
                          : item,
                      ),
                    )
                  }
                />
              </label>
            ))}
            <button
              type="button"
              onClick={() =>
                setContacts(contacts.filter((_, i) => i !== index))
              }
            >
              {lang === "ar" ? "حذف" : "Remove"}
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            setContacts([
              ...contacts,
              { name: "", phone: "", relationship: "" },
            ])
          }
        >
          {lang === "ar" ? "إضافة جهة اتصال" : "Add contact person"}
        </button>
      </div>
      <Field
        name={patient ? "reason" : "duplicateReason"}
        label={
          patient
            ? t("reason")
            : lang === "ar"
              ? "سبب التسجيل إذا ظهرت بيانات مكررة"
              : "Registration reason if duplicates are detected"
        }
        required={!!patient}
      />
    </CommandForm>
  );
}
export function Appointments({
  guardian = false,
  clinic,
}: {
  guardian?: boolean;
  clinic: Row;
}) {
  const { t, lang, actor, navigate, workflowContext, updateWorkflowContext } =
    useApp();
  const can = (permission: string) => hasPermission(actor, permission);
  const [selectedDay, setDay] = useState(day());
  const [patientId, setPatient] = useState(workflowContext?.patientId || "");
  const [visitType, setType] = useState("");
  const [priority, setPriority] = useState("normal");
  const [slot, setSlot] = useState("");
  const prefix = guardian ? "/guardian" : "/staff";
  const patients = useResource<any>(
    guardian || can("patients.read")
      ? prefix + (guardian ? "/children" : "/patients?search=")
      : null,
  );
  const r = useResource<Row[]>(prefix + "/appointments?day=" + selectedDay);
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
  return (
    <>
      <div className="toolbar">
        <label className="field">
          <span>{t("date")}</span>
          <input
            type="date"
            value={selectedDay}
            onChange={(e) => {
              setDay(e.target.value);
              setSlot("");
            }}
          />
        </label>
      </div>
      <div className="two-columns">
        <Card title={t("appointments")}>
          <State resource={r}>
            <Rows
              rows={r.data || []}
              columns={[
                {
                  key: "startAt",
                  title: t("time"),
                  render: (r) => date(field(r, "startAt"), lang),
                },
                {
                  key: "patientName",
                  title: t("patient"),
                  render: (r) =>
                    field(
                      r,
                      "patientName",
                      children(patients.data).find(
                        (p) => p.id === field(r, "patientId"),
                      )?.name || "—",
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
                  render: (r) => <Badge>{r.status}</Badge>,
                },
                {
                  key: "actions",
                  title: t("actions"),
                  render: (r) =>
                    r.status === "scheduled" ? (
                      <div className="row-actions">
                        {!guardian && can("visits.manage") && (
                          <Action
                            path="/staff/visits"
                            body={{
                              patientId: field(r, "patientId"),
                              appointmentId: r.id,
                              visitType: field(r, "visitType"),
                              priority: r.priority,
                              slotAt: field(r, "startAt"),
                            }}
                            onDone={(visit) =>
                              navigate?.(
                                staffWorkspaceRole(actor) === "doctor"
                                  ? "clinical"
                                  : "queue",
                                {
                                  patientId: visit.patientId,
                                  patientName: field(r, "patientName"),
                                  visitId: visit.id,
                                },
                              )
                            }
                          >
                            {t("attend")}
                          </Action>
                        )}
                        <CancelAppointment appointment={r} prefix={prefix} />
                        {!guardian &&
                          new Date(field(r, "endAt")).getTime() + 15 * 60000 <
                            Date.now() && (
                            <Action
                              path={"/staff/appointments/" + r.id + "/no-show"}
                              body={{ version: r.version }}
                            >
                              {t("no_show")}
                            </Action>
                          )}
                      </div>
                    ) : null,
                },
              ]}
            />
          </State>
        </Card>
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
                    lang === "ar" ? "تحميل أطفال إضافيين" : "Load more children"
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
                options={["phone", "walk-in", "staff", "guardian"].map((x) => ({
                  value: x,
                  label: t(x),
                }))}
              />
            )}
            <Field name="notes" label={t("notes")} type="textarea" />
          </CommandForm>
        </Card>
      </div>
    </>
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
              { key: "patientName", title: t("patient") },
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
        <Card title={field(visit, "patientName", t("patient"))}>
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
            {can("payments.record") && (
              <button
                onClick={() =>
                  navigate?.("finance", {
                    patientId: visit.patientId,
                    patientName: visit.patientName,
                    visitId: visit.id,
                  })
                }
              >
                {lang === "ar" ? "تحصيل رسوم الزيارة" : "Receive visit payment"}
              </button>
            )}
          </div>
          {visit.clinicalFinalizedAt && (
            <p className="callout">
              {lang === "ar"
                ? "تم التوقيع السريري. راجع خروج الغرفة وأوامر الطبيب والتحصيل كلٌ على حدة."
                : "Clinical work is signed. Review room exit, doctor tasks and payment separately."}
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
            {can("visits.manage") && visit.status === "waiting" && (
              <Action
                path={"/staff/visits/" + visit.id + "/room-entry"}
                body={{ version: visit.version }}
                onDone={setSelected}
              >
                {t("enter")}
              </Action>
            )}
            {can("visits.manage") && visit.status === "in_room" && (
              <Action
                path={"/staff/visits/" + visit.id + "/room-exit"}
                body={{ version: visit.version }}
                onDone={setSelected}
              >
                {t("exit")}
              </Action>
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
