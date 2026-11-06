import type { Row } from "./api";
import { day, useApp } from "./ui";
import { patientBirthDate } from "./patient-birth";
import { receptionAge, receptionPatientReference } from "./reception-model";

export function MergeComparison({ preview }: { preview: Row }) {
  const { lang, t } = useApp();
  const ar = lang === "ar";
  const patients = [preview.source, preview.target] as Row[];
  const fields = [
    {
      key: "file",
      label: ar ? "رقم الملف" : "File number",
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
      label: ar ? "تاريخ الميلاد" : "Birth date",
      value: (p: Row) =>
        patientBirthDate(p, lang).replace(
          /^(≈ )?(\d{4})-(\d{2})-(\d{2})/,
          "$1$4/$3/$2",
        ),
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
            label: ar ? "ملاحظات الهوية" : "Identity notes",
            value: (p: Row) => p.identityReason,
          },
        ]
      : []),
  ];
  const title = ar ? "مقارنة بيانات المريض" : "Patient details comparison";
  const openVisitConflict = preview.conflicts?.includes("two_open_visits");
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
              <th scope="col">{ar ? "الملف المصدر" : "Source file"}</th>
              <th scope="col">{ar ? "الملف المرجعي" : "Reference file"}</th>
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
                      <bdi
                        dir={
                          ["phone", "nationalId", "file"].includes(field.key)
                            ? "ltr"
                            : "auto"
                        }
                      >
                        {value}
                      </bdi>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!!preview.conflicts?.length && (
        <p className="merge-alert" role="alert">
          {openVisitConflict
            ? ar
              ? "لا يمكن الدمج لوجود أكثر من زيارة مفتوحة بين الملفين؛ يُسمح بزيارة مفتوحة واحدة فقط لدى أحدهما."
              : "Merge is blocked because the files have more than one open visit. Only one open visit on either file is allowed."
            : ar
              ? "يوجد تعارض يمنع الدمج؛ راجع الملفات أولًا"
              : "A conflict prevents merge; review the files first"}
        </p>
      )}
    </section>
  );
}
