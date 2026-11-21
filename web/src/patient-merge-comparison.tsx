import type { Row } from "./api";
import { day, useApp } from "./ui";
import { patientBirthDate } from "./patient-birth";
import { receptionAge, receptionPatientReference } from "./reception-model";

export function MergeComparison({ preview }: { preview: Row }) {
  const { lang, t } = useApp();
  const ar = lang === "ar";
  const patients = [preview.source, preview.target] as Row[];
  const direction = (key: string): "ltr" | "auto" =>
    ["dob", "phone", "nationalId", "file"].includes(key) ? "ltr" : "auto";
  const fields = [
    {
      key: "file",
      label: ar ? "رقم الملف" : "File Number",
      value: (p: Row) => receptionPatientReference(p),
    },
    ...(patients.some((p) => p.nationalId)
      ? [
          {
            key: "nationalId",
            label: ar ? "الرقم القومى" : "National ID",
            value: (p: Row) => p.nationalId,
          },
        ]
      : []),
    {
      key: "name",
      label: ar ? "الاسم" : "Name",
      value: (p: Row) => p.name,
    },
    {
      key: "dob",
      label: ar ? "تاريخ الميلاد" : "Date of Birth",
      value: (p: Row) => patientBirthDate(p, lang),
    },
    {
      key: "age",
      label: ar ? "السن" : "Age",
      value: (p: Row) =>
        (p.dobEstimated ? "≈ " : "") + receptionAge(p.dob, day(), lang),
    },
    {
      key: "gender",
      label: ar ? "النوع" : "Gender",
      value: (p: Row) => (p.gender ? t(p.gender) : "—"),
    },
    {
      key: "phone",
      label: ar ? "الهاتف" : "Phone",
      value: (p: Row) => p.phone,
    },
    {
      key: "address",
      label: ar ? "العنوان" : "Address",
      value: (p: Row) => p.address,
    },
    ...(patients.some((p) => p.identityReason)
      ? [
          {
            key: "identityReason",
            label: ar ? "ملاحظات الهوية" : "Identity Notes",
            value: (p: Row) => p.identityReason,
          },
        ]
      : []),
  ];
  const title = ar ? "مقارنة بيانات المريض" : "Patient Details Comparison";
  return (
    <section
      className="merge-comparison merge-card"
      aria-labelledby="merge-comparison-title"
    >
      <h2 id="merge-comparison-title">{title}</h2>
      <div
        className="merge-table-scroll"
        role="region"
        aria-label={title}
        tabIndex={0}
      >
        <table aria-label={title} className="merge-comparison-table">
          <thead>
            <tr>
              <th scope="col">{ar ? "البيان" : "Detail"}</th>
              <th scope="col">{ar ? "الملف المصدر" : "Source File"}</th>
              <th scope="col">{ar ? "الملف المرجعي" : "Reference File"}</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((field) => {
              const values = patients.map((p) => String(field.value(p) || "—"));
              const different = values[0] !== values[1];
              return (
                <tr key={field.key}>
                  <th scope="row">{field.label}</th>
                  {values.map((value, i) => (
                    <td key={i} data-different={different || undefined}>
                      <bdi dir={direction(field.key)}>{value}</bdi>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
