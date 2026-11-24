import { fileDate } from "./patient-file-date";
import { useState, type ReactElement } from "react";
import {
  CalendarDays,
  FileHeart,
  FileText,
  Pencil,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { api, children, field, type Row } from "./api";
import { ApplicationScope } from "./application-access";
import { guardianPageAccess } from "./guardian-permissions";
import { GuardianPatientSummary } from "./guardian-patient-context";
import { PatientName } from "./patient-name";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import Modal from "./modal";
import { Card, CommandForm, Field, State, useApp, useResource } from "./ui";
import "./guardian-children.css";

export function GuardianChildren(): ReactElement {
  const { t, lang, actor, navigate } = useApp(),
    ar = lang === "ar";
  const patients = useResource<Row>("/guardian/children?limit=25");
  const [editing, setEditing] = useState<string | null>(null);
  const linked = children(patients.data);
  const patient = linked.find((row) => row.id === editing);
  const birthDate = (value: string) => fileDate(value, lang);
  return (
    <div className="guardian-children">
      <Card title={ar ? "المرضى المرتبطون" : "Linked Patients"}>
        <State
          resource={{
            ...patients,
            hasMore:
              patients.hasMore && patients.data?.patientsHasMore !== false,
          }}
          moreLabel={ar ? "تحميل مرضى إضافيين" : "Load More Patients"}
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
                    {ar ? "ارتباط موثّق بالعيادة" : "Verified Clinic Link"}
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
                          : `Edit Contact Information for ${row.name}`
                      }
                      onClick={() => setEditing(row.id)}
                    >
                      <Pencil size={16} aria-hidden="true" />
                      {ar ? "تعديل بيانات التواصل" : "Edit Contact Information"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="state">
              {ar
                ? "لا يوجد مريض مرتبط بعد. يربط فريق العيادة أطفالك بحسابك بعد التحقق من هويتك وصلة القرابة أثناء زيارة العيادة."
                : "No linked patients yet. The clinic team links your children to your account after verifying your identity and relationship during a clinic visit."}
            </p>
          )}
        </State>
      </Card>
      {patient && (
        <Modal
          title={
            ar
              ? "تحديث بيانات التواصل للمريض"
              : "Update Patient Contact Information"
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
