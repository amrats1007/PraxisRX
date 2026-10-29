import { parse } from "./api";
import { fileDate } from "./patient-file-date";
import {
  vaccinationAgeLabel,
  vaccinationDoseUnitLabel,
  vaccinationLocationLabel,
  vaccinationStatusLabel,
  type VaccinationScheduleEntry,
} from "./vaccination-model";

type VaccinationPrintData = {
  ar: boolean;
  clinicName: string;
  patientName: string;
  patientNumber?: string | number;
  birthDate: string;
  today: string;
  entries: VaccinationScheduleEntry[];
};

const escape = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!,
  );

export function printVaccinationSchedule(data: VaccinationPrintData): boolean {
  const popup = window.open("", "_blank");
  if (!popup) return false;
  const {
    ar,
    entries,
    patientName,
    patientNumber,
    birthDate,
    today,
    clinicName,
  } = data;
  const text = (arabic: string, english: string) => (ar ? arabic : english);
  const title = text("جدول التطعيمات", "Vaccination schedule");
  const heads = ar
    ? [
        "التطعيم",
        "الجرعة / المرحلة",
        "مقدار الجرعة",
        "ملاحظات الجرعة",
        "العمر المستهدف",
        "الموعد المستهدف",
        "الحالة",
        "داخل/خارج العيادة",
        "بيانات الإعطاء",
      ]
    : [
        "Vaccine",
        "Dose / stage",
        "Dose amount",
        "Dose notes",
        "Target age",
        "Target date",
        "Status",
        "Inside/outside clinic",
        "Administration details",
      ];
  const rows = entries
    .map((entry) => {
      const body = parse(entry.record?.body) || {},
        answers = body.answers || {};
      const administered =
        body.administeredDate ||
        answers.administeredDate ||
        body.administeredAt;
      const product =
        body.vaccineType ||
        answers.vaccineType ||
        body.productName ||
        entry.record?.productName;
      const lot = body.lotNumber || answers.lotNumber;
      const location =
        body.administrationLocation || answers.administrationLocation;
      const administration = entry.record
        ? [
            location === "outside"
              ? text("تم أخذ التطعيم خارج العيادة", "Taken outside the clinic")
              : location === "clinic"
                ? text("تم أخذ التطعيم بالعيادة", "Taken in the clinic")
                : "",
            location === "outside"
              ? ""
              : `${text("تاريخ الإعطاء", "Given on")}: ${typeof administered === "string" ? fileDate(administered) : "—"}`,
            product ? `${text("النوع", "Product")}: ${product}` : "",
            lot ? `${text("التشغيلة", "Lot")}: ${lot}` : "",
          ]
            .filter(Boolean)
            .map((line) => `<div>${escape(line)}</div>`)
            .join("")
        : "—";
      const amount =
        entry.doseAmount != null
          ? `<bdi dir="auto">${escape(entry.doseAmount)} ${escape(vaccinationDoseUnitLabel(entry.doseUnit, ar))}</bdi>`
          : "—";
      return `<tr data-dose-id="${escape(entry.id)}"${entry.current ? ' data-current="true"' : ""}>
      <td><strong>${escape(entry[ar ? "nameAr" : "nameEn"] || entry.nameAr || entry.nameEn)}</strong></td>
      <td>${escape(entry[ar ? "doseAr" : "doseEn"] || entry.doseAr || entry.doseEn)}</td>
      <td>${amount}</td>
      <td class="notes">${escape(entry.notes || "—")}</td>
      <td>${escape(vaccinationAgeLabel(entry, ar, true))}</td>
      <td class="target-date"><bdi dir="ltr">${escape(fileDate(entry.targetDate))}</bdi></td>
      <td>${escape(vaccinationStatusLabel(entry, today, ar))}</td>
      <td data-column="location">${escape(vaccinationLocationLabel(entry.record, ar))}</td>
      <td>${administration}</td>
    </tr>`;
    })
    .join("");
  const ageUnavailable =
    !birthDate ||
    birthDate > today ||
    !entries.some((entry) => entry.targetDate);
  const html = `<!doctype html><html lang="${ar ? "ar" : "en"}" dir="${ar ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} · ${escape(patientName)}</title>
  <style>
    @page{size:A4 portrait;margin:12mm}
    *{box-sizing:border-box}body{margin:0;padding:24px;font:14px/1.6 Arial,sans-serif;color:#183b53;print-color-adjust:exact;-webkit-print-color-adjust:exact}.paper{max-width:186mm;margin:auto}
    header{border-bottom:2px solid #087e82;padding-bottom:12px;margin-bottom:14px}h1{font-size:22px;margin:4px 0}.clinic{font-size:16px;font-weight:700;color:#087e82}
    .patient{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:4px 16px}.patient p{margin:0;overflow-wrap:anywhere}.notice{border:1px solid #91a8b8;padding:8px}
    table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}th,td{border:1px solid #bccbd5;padding:7px;text-align:start;vertical-align:top;overflow-wrap:anywhere}th{background:#e6eef2;font-size:12px}tr{break-inside:avoid;page-break-inside:avoid}tr[data-current]{background:#edf7f5}small{display:block;color:#50697a}.notes{white-space:pre-wrap}
    td.target-date{white-space:nowrap;font-size:12px}footer{margin-top:14px;color:#50697a;font-size:12px}@media print{body{padding:0}}
  </style></head><body><main class="paper"><header><div class="clinic">${escape(clinicName || "PraxisRX")}</div><h1>${escape(title)}</h1><div class="patient">
    <p><strong>${text("المريض", "Patient")}:</strong> ${escape(patientName)}</p>
    ${patientNumber ? `<p><strong>${text("رقم الملف", "Record number")}:</strong> <bdi>${escape(patientNumber)}</bdi></p>` : ""}
    <p><strong>${text("تاريخ الميلاد", "Birth date")}:</strong> <bdi dir="ltr">${escape(fileDate(birthDate))}</bdi></p>
  </div></header>${ageUnavailable ? `<p class="notice">${text("تعذّر تحديد مواعيد التطعيمات؛ راجع تاريخ ميلاد المريض.", "Vaccination dates could not be determined; review the patient's birth date.")}</p>` : ""}
  <table><colgroup><col style="width:14%"><col style="width:8%"><col style="width:8%"><col style="width:13%"><col style="width:9%"><col style="width:12%"><col style="width:8%"><col style="width:12%"><col style="width:16%"></colgroup><thead><tr>${heads.map((head) => `<th scope="col">${escape(head)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>
  <footer>${text("تاريخ الطباعة", "Printed on")}: <bdi dir="ltr">${escape(fileDate(today))}</bdi></footer></main></body></html>`;
  try {
    popup.opener = null;
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    popup.addEventListener("afterprint", () => popup.close(), { once: true });
    void popup.document.fonts.ready.then(() => {
      if (!popup.closed) {
        popup.focus();
        popup.print();
      }
    });
    return true;
  } catch {
    popup.close();
    return false;
  }
}
