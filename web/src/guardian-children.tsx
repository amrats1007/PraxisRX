import { useState, type ReactElement } from "react";
import {
  CalendarDays,
  FileHeart,
  FileText,
  MessageCircle,
  Pencil,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { api, children, field, list, type Row } from "./api";
import { ApplicationScope } from "./application-access";
import { guardianPageAccess } from "./guardian-permissions";
import { GuardianPatientSummary } from "./guardian-patient-context";
import { PatientName } from "./patient-name";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import Modal from "./modal";
import {
  Badge,
  Card,
  CommandForm,
  Field,
  State,
  useApp,
  useResource,
} from "./ui";
import "./guardian-children.css";

export function GuardianChildren(): ReactElement {
  const { t, lang, actor, navigate } = useApp(),
    ar = lang === "ar";
  // The endpoint pages the two collections together. Independent resource state
  // keeps advancing patient cards from also advancing the request history.
  const patients = useResource<Row>("/guardian/children?limit=25");
  const requests = useResource<Row>("/guardian/children?limit=25");
  const [editing, setEditing] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState("");
  const linked = children(patients.data);
  const patient = linked.find((row) => row.id === editing);
  const requestRows = list(requests.data?.requests);
  const pending = requestRows.filter((row) => row.status === "pending");
  const history = requestRows.filter((row) => row.status !== "pending");
  const birthDate = (value: string) => value || "—";
  const renderRequests = (rows: Row[]) =>
    rows.map((row) => (
      <article
        key={row.id}
        className={`guardian-child-request${submitted === row.id ? " submitted" : ""}`}
      >
        <div>
          <strong>
            <PatientName>{row.name}</PatientName>
          </strong>
          <span>
            {t("dob")}: <bdi>{birthDate(row.dob)}</bdi>
          </span>
        </div>
        <Badge>{row.status}</Badge>
        {row.reason && <p>{row.reason}</p>}
      </article>
    ));
  return (
    <div className="guardian-children">
      <Card title={ar ? "المرضى المرتبطون" : "Linked patients"}>
        <State
          resource={{
            ...patients,
            hasMore:
              patients.hasMore && patients.data?.patientsHasMore !== false,
          }}
          moreLabel={ar ? "تحميل مرضى إضافيين" : "Load more patients"}
        >
          {linked.length ? (
            <div className="guardian-child-grid">
              {linked.map((row) => (
                <article className="guardian-child-card" key={row.id}>
                  <div className="guardian-child-identity">
                    <h3>
                      <PatientName>{row.name}</PatientName>
                    </h3>
                    <PatientNationalIdBadge patient={row} />
                  </div>
                  <span className="guardian-child-verified">
                    <ShieldCheck size={16} aria-hidden="true" />
                    {ar ? "ارتباط موثّق بالعيادة" : "Verified clinic link"}
                  </span>
                  <dl>
                    <div>
                      <dt>{t("dob")}</dt>
                      <dd>
                        <bdi>{birthDate(row.dob)}</bdi>
                      </dd>
                    </div>
                    <div>
                      <dt>{t("relationship")}</dt>
                      <dd dir="auto">
                        {(
                          {
                            parent: ar ? "أحد الوالدين" : "Parent",
                            mother: ar ? "الأم" : "Mother",
                            father: ar ? "الأب" : "Father",
                            guardian: ar ? "ولي الأمر" : "Guardian",
                            grandparent: ar ? "أحد الأجداد" : "Grandparent",
                          } as Record<string, string>
                        )[row.relationship] ||
                          t(field(row, "relationship", "—"))}
                      </dd>
                    </div>
                  </dl>
                  <div className="guardian-child-actions">
                    {[
                      { page: "records", label: t("records"), Icon: FileHeart },
                      {
                        page: "appointments",
                        label: t("book"),
                        Icon: CalendarDays,
                      },
                      {
                        page: "documents",
                        label: ar ? "المستندات" : "Documents",
                        Icon: FileText,
                      },
                      { page: "finance", label: t("finance"), Icon: Wallet },
                      { page: "chat", label: t("chat"), Icon: MessageCircle },
                    ]
                      .filter(
                        ({ page }) =>
                          navigate && guardianPageAccess(actor, page),
                      )
                      .map(({ page, label, Icon }) => (
                        <button
                          type="button"
                          key={page}
                          aria-label={`${label} ${ar ? "للمريض" : "for"} ${row.name}`}
                          onClick={() =>
                            navigate?.(page, {
                              patientId: row.id,
                              patientName: row.name,
                              visitId: "",
                            })
                          }
                        >
                          <Icon size={16} aria-hidden="true" />
                          {label}
                        </button>
                      ))}
                    <button
                      type="button"
                      aria-label={
                        ar
                          ? `تعديل بيانات التواصل للمريض ${row.name}`
                          : `Edit contact information for ${row.name}`
                      }
                      onClick={() => setEditing(row.id)}
                    >
                      <Pencil size={16} aria-hidden="true" />
                      {ar ? "تعديل بيانات التواصل" : "Edit contact information"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="state">
              {ar
                ? "لا يوجد مريض مرتبط بعد. أرسل طلب إضافة ليراجع الفريق الهوية وصلة القرابة."
                : "No linked patients yet. Submit an addition request so staff can verify identity and relationship."}
            </p>
          )}
        </State>
      </Card>
      <Card title={ar ? "طلبات الإضافة" : "Patient addition requests"}>
        <State
          resource={{
            ...requests,
            hasMore:
              requests.hasMore && requests.data?.requestsHasMore !== false,
          }}
          moreLabel={ar ? "تحميل طلبات إضافية" : "Load more requests"}
        >
          <h3>{ar ? "بانتظار مراجعة العيادة" : "Awaiting clinic review"}</h3>
          {pending.length ? (
            <div className="guardian-child-requests">
              {renderRequests(pending)}
            </div>
          ) : (
            <p className="muted">
              {requests.hasMore && requests.data?.requestsHasMore !== false
                ? ar
                  ? "لا توجد طلبات معلقة ضمن النتائج المعروضة. حمّل الطلبات الأقدم لمتابعة المراجعة."
                  : "No pending requests in the loaded results. Load older requests to continue reviewing."
                : ar
                  ? "لا توجد طلبات بانتظار المراجعة."
                  : "No requests awaiting review."}
            </p>
          )}
          <details className="guardian-child-request-history">
            <summary>
              {ar ? "سجل الطلبات المكتملة" : "Completed request history"}
            </summary>
            <div className="guardian-child-requests">
              {history.length ? (
                renderRequests(history)
              ) : (
                <p className="muted">
                  {ar
                    ? "لا توجد طلبات مكتملة ضمن النتائج المحملة."
                    : "No completed requests in the loaded results."}
                </p>
              )}
            </div>
          </details>
        </State>
      </Card>
      <details className="guardian-child-registration card">
        <summary>{t("requestChild")}</summary>
        <p className="callout">
          {ar
            ? "يراجع الفريق الهوية وصلة القرابة قبل إتاحة الحجز والسجلات."
            : "Staff verify identity and relationship before records and booking become available."}
        </p>
        {submitted && (
          <p className="callout" role="status">
            {ar
              ? "أُرسل طلب الإضافة؛ بانتظار تحقق العيادة."
              : "Addition request sent; awaiting clinic verification."}
          </p>
        )}
        <CommandForm
          onSubmit={async (values) => {
            const result = await api<Row>("/guardian/children", "POST", values);
            setSubmitted(result.id || "sent");
            requests.reload();
          }}
        >
          <Field name="name" label={t("name")} required />
          <Field name="dob" label={t("dob")} type="date" required />
          <Field
            name="gender"
            label={t("gender")}
            required
            options={["male", "female"].map((key) => ({
              value: key,
              label: t(key),
            }))}
          />
          <Field name="relationship" label={t("relationship")} required />
        </CommandForm>
      </details>
      {patient && (
        <Modal
          title={
            ar
              ? "تحديث بيانات التواصل للمريض"
              : "Update patient contact information"
          }
          onClose={() => setEditing(null)}
          closeLabel={t("close")}
        >
          <GuardianPatientSummary patient={patient} />
          <ApplicationScope id="patients">
            <CommandForm
              key={patient.id + ":" + patient.version}
              showCancel
              onCancel={() => setEditing(null)}
              onSubmit={async (values) => {
                await api(
                  "/guardian/children/" + patient.id + "/demographics",
                  "PUT",
                  {
                    version: patient.version,
                    phone: values.phone,
                    address: values.address,
                  },
                );
                setEditing(null);
                patients.reload();
              }}
            >
              <Field
                name="phone"
                label={t("phone")}
                type="tel"
                defaultValue={patient.phone}
              />
              <Field
                name="address"
                label={t("address")}
                type="textarea"
                defaultValue={patient.address}
              />
            </CommandForm>
          </ApplicationScope>
        </Modal>
      )}
    </div>
  );
}
