import { fileDate } from "./patient-file-date";
import { type ReactElement } from "react";
import {
  Cake,
  CalendarDays,
  FileHeart,
  Hash,
  HeartHandshake,
  Hourglass,
  IdCard,
  MapPin,
  Phone,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { children, field, list, parse, type Row } from "./api";
import { guardianPageAccess } from "./guardian-permissions";
import { PatientName } from "./patient-name";
import { patientNationalId } from "./patient-national-id-badge";
import { receptionAge, receptionPatientReference } from "./reception-model";
import { Card, State, day, useApp, useResource } from "./ui";
import "./guardian-children.css";

const factIcons: Record<string, LucideIcon> = {
  fileNumber: Hash,
  nationalId: IdCard,
  gender: UserRound,
  age: Hourglass,
  dob: Cake,
  relationship: HeartHandshake,
  phone: Phone,
  address: MapPin,
};

export function GuardianChildren(): ReactElement {
  const { t, lang, actor, navigate } = useApp(),
    ar = lang === "ar";
  const patients = useResource<Row>("/guardian/children?limit=25");
  const linked = children(patients.data);
  const birthDate = (value: string) => fileDate(value, lang);
  const relationships: Record<string, string> = {
    parent: ar ? "أحد الوالدين" : "Parent",
    mother: ar ? "الأم" : "Mother",
    father: ar ? "الأب" : "Father",
    guardian: ar ? "ولي الأمر" : "Guardian",
    grandparent: ar ? "أحد الأجداد" : "Grandparent",
  };
  const guardianChildFacts = (row: Row) => {
    const estimated = Boolean(row.dob && row.dobEstimated);
    const age = row.dob ? receptionAge(row.dob, day(), lang) : "";
    const dob = row.dob ? birthDate(row.dob) : "";
    return [
      [
        "fileNumber",
        ar ? "رقم الملف" : "File Number",
        receptionPatientReference(row),
      ],
      [
        "nationalId",
        ar ? "الرقم القومى" : "National ID",
        patientNationalId(row),
      ],
      ["gender", t("gender"), row.gender ? t(String(row.gender)) : ""],
      ["age", ar ? "السن" : "Age", age],
      ["dob", t("dob"), dob],
      [
        "relationship",
        t("relationship"),
        relationships[row.relationship] || t(field(row, "relationship", "—")),
      ],
      ["phone", t("phone"), row.phone],
      ["address", t("address"), row.address],
    ] as const;
  };
  return (
    <div className="guardian-children">
      <Card>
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
                  </div>
                  <dl>
                    {guardianChildFacts(row).map(([key, label, value]) => {
                      const Icon = factIcons[key];
                      return (
                        <div key={key} data-field={key}>
                          <dt>
                            <Icon size={14} aria-hidden="true" />
                            {label}
                          </dt>
                          <dd>
                            {key === "dob" && value && row.dobEstimated && "≈ "}
                            <bdi
                              dir={
                                [
                                  "fileNumber",
                                  "nationalId",
                                  "phone",
                                  "dob",
                                ].includes(key)
                                  ? "ltr"
                                  : "auto"
                              }
                            >
                              {value || "—"}
                            </bdi>
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                  <section
                    className="guardian-child-contacts"
                    data-field="contacts"
                    aria-label={ar ? "جهات الاتصال" : "Contacts"}
                  >
                    <h4>
                      <UsersRound size={14} aria-hidden="true" />
                      {ar ? "جهات الاتصال" : "Contacts"}
                    </h4>
                    {list(parse(row.contacts)).length ? (
                      <ul>
                        {list(parse(row.contacts)).map((contact, index) => (
                          <li key={index}>
                            {contact.name && (
                              <bdi className="guardian-contact-name" dir="auto">
                                {contact.name}
                              </bdi>
                            )}
                            {contact.relationship && (
                              <bdi
                                className="guardian-contact-relationship"
                                dir="auto"
                              >
                                {contact.relationship}
                              </bdi>
                            )}
                            {contact.phone && (
                              <span className="guardian-contact-detail">
                                <Phone size={12} aria-hidden="true" />
                                <bdi dir="ltr">{contact.phone}</bdi>
                              </span>
                            )}
                            {contact.address && (
                              <span className="guardian-contact-detail">
                                <MapPin size={12} aria-hidden="true" />
                                <bdi dir="auto">{contact.address}</bdi>
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>{ar ? "لا توجد جهات اتصال" : "No contacts"}</p>
                    )}
                  </section>
                  <div className="guardian-child-actions">
                    {[
                      { page: "records", label: t("records"), Icon: FileHeart },
                      {
                        page: "appointments",
                        label: t("book"),
                        Icon: CalendarDays,
                      },
                    ]
                      .filter(
                        ({ page }) =>
                          navigate && guardianPageAccess(actor, page),
                      )
                      .map(({ page, label, Icon }) => (
                        <button
                          type="button"
                          key={page}
                          className={page === "records" ? "primary" : undefined}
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
    </div>
  );
}
