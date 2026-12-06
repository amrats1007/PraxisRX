import { download } from "../shared/api";
import { Card, CommandForm, Field, useApp } from "../shared/ui";

export function ClinicalTimelineExport({
  prefix,
  patientId,
}: {
  prefix: string;
  patientId: string;
}) {
  const { lang, t } = useApp();
  return (
    <Card
      title={lang === "ar" ? "تصدير السجل الزمني" : "Export Clinical Timeline"}
    >
      <CommandForm
        submitAction="download"
        submitLabel={t("download")}
        onSubmit={(values) =>
          download(
            `${prefix}/records/export?${new URLSearchParams({ patientId, format: values.format, from: values.from, to: values.to })}`,
            `PraxisRX-timeline-${patientId}.${values.format}`,
          )
        }
      >
        <Field
          name="from"
          label={lang === "ar" ? "من تاريخ" : "From"}
          type="date"
          required
        />
        <Field
          name="to"
          label={lang === "ar" ? "إلى تاريخ" : "To"}
          type="date"
          required
        />
        <Field
          name="format"
          label={lang === "ar" ? "صيغة الملف" : "File Format"}
          required
          options={["pdf", "docx", "xlsx"].map((value) => ({
            value,
            label: value.toUpperCase(),
          }))}
        />
      </CommandForm>
    </Card>
  );
}
