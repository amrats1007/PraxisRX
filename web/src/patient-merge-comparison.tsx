import { CalendarDays, ClipboardList, ListChecks } from "lucide-react";
import type { Row } from "./api";
import { day, useApp } from "./ui";
import { patientBirthDate } from "./patient-birth";
import { receptionAge, receptionLabel } from "./reception-model";
import { AppointmentSchedule } from "./appointment-schedule";

export function MergeComparison({ preview }: { preview: Row }) {
  const { lang, t } = useApp();
  const ar = lang === "ar";
  const patients = [preview.source, preview.target] as Row[];
  const fields = [
    { key: "name", label: ar ? "الاسم" : "Name", value: (p: Row) => p.name },
    {
      key: "dob",
      label: ar ? "تاريخ الميلاد" : "Birth date",
      value: (p: Row) =>
        patientBirthDate(p, lang).replace(
          /^(\d{4})-(\d{2})-(\d{2})/,
          "$3/$2/$1",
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
  const owner = (id: string) =>
    id === preview.source.id
      ? ar
        ? "المصدر"
        : "Source"
      : id === preview.target.id
        ? ar
          ? "المرجع"
          : "Reference"
        : ar
          ? "ملف سابق"
          : "Prior file";
  const title = ar ? "مقارنة بيانات المريض" : "Reviewed comparison";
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
                      <bdi dir={field.key === "phone" ? "ltr" : "auto"}>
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
      <div className="merge-obligations">
        <h3>
          {ar
            ? "المواعيد والزيارات والمهام المرتبطة بالملفين"
            : "Appointments, visits and tasks linked to both files"}
        </h3>
        <div className="merge-obligations-grid">
          <section aria-labelledby="merge-appointments-title">
            <CalendarDays size={21} aria-hidden="true" />
            <div>
              <h4 id="merge-appointments-title">
                {ar ? "المواعيد النشطة" : "Active appointments"}
              </h4>
              <div className="merge-obligation-items" tabIndex={0}>
                {!preview.activeAppointments?.length && (
                  <p>{ar ? "لا توجد مواعيد نشطة" : "No active appointments"}</p>
                )}
                {preview.activeAppointments?.map((a: Row) => (
                  <p key={a.id}>
                    <span className="merge-obligation-owner">
                      {owner(a.patientId)} ·{" "}
                    </span>
                    <AppointmentSchedule appointment={a} lang={lang} /> ·{" "}
                    {receptionLabel(a.status, lang)}
                  </p>
                ))}
              </div>
            </div>
          </section>
          <section aria-labelledby="merge-visits-title">
            <ClipboardList size={21} aria-hidden="true" />
            <div>
              <h4 id="merge-visits-title">
                {ar ? "الزيارات المفتوحة" : "Open visits"}
              </h4>
              <div className="merge-obligation-items" tabIndex={0}>
                {!preview.openVisits?.length && (
                  <p>{ar ? "لا توجد زيارات مفتوحة" : "No open visits"}</p>
                )}
                {preview.openVisits?.map((v: Row) => (
                  <p key={v.id}>
                    {owner(v.patientId)} · {receptionLabel(v.status, lang)} ·{" "}
                    {ar ? "الدور" : "Queue"} <bdi>{v.queueOrder}</bdi>
                  </p>
                ))}
              </div>
            </div>
          </section>
          <section aria-labelledby="merge-tasks-title">
            <ListChecks size={21} aria-hidden="true" />
            <div>
              <h4 id="merge-tasks-title">
                {ar ? "المهام المنتظرة" : "Pending tasks"}
              </h4>
              <div className="merge-obligation-items" tabIndex={0}>
                {!preview.pendingTaskCounts?.length && (
                  <p>{ar ? "لا توجد مهام منتظرة" : "No pending tasks"}</p>
                )}
                {preview.pendingTaskCounts?.map((task: Row, i: number) => (
                  <p key={i}>
                    {owner(task.patientId)} · {t(task.kind)} ·{" "}
                    <bdi>{task.count}</bdi>
                  </p>
                ))}
              </div>
            </div>
          </section>
        </div>
      </div>
      {!!preview.conflicts?.length && (
        <p className="merge-alert" role="alert">
          {ar
            ? "يوجد تعارض يمنع الدمج؛ أنهِ الزيارة المفتوحة أو راجع الملفات أولًا"
            : "A conflict prevents merge; resolve the open visits or review the files first"}
        </p>
      )}
    </section>
  );
}
