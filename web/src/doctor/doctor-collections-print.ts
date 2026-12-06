import type { Row } from "../shared/api";

// Print all matching records, independent of the on-screen pagination. Values
// are escaped before entering the standalone document, including patient names.
export function printCollections(
  title: string,
  subtitle: string,
  heads: string[],
  rows: unknown[][],
  summary: Row,
  ar: boolean,
) {
  const popup = window.open("", "_blank");
  if (!popup) return false;
  const escape = (v: unknown) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c]!,
    );
  const html = `<!doctype html><html lang="${ar ? "ar" : "en"}" dir="${ar ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${escape(title)}</title><style>body{font:13px Arial,sans-serif;color:#183b53;padding:24px}h1{font-size:22px}p{line-height:1.7}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border-bottom:1px solid #dfe6ec;padding:9px;text-align:start;vertical-align:top}th{background:#f1f6f7}thead{display:table-header-group}tr{break-inside:avoid}.summary{display:flex;gap:25px;flex-wrap:wrap;margin:20px 0}footer{margin-top:20px;color:#657a8e;font-size:10px}@page{size:A4 landscape;margin:12mm}@media print{body{padding:0}}</style></head><body><h1>PraxisRX · ${escape(title)}</h1><p>${escape(subtitle)}</p><div class="summary">${Object.entries(
    summary,
  )
    .map(([k, v]) => `<span>${escape(k)}: <strong>${escape(v)}</strong></span>`)
    .join(
      "",
    )}</div><table><thead><tr>${heads.map((h) => `<th>${escape(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((v) => `<td>${escape(v)}</td>`).join("")}</tr>`).join("")}</tbody></table><footer>${escape(ar ? "الزيارات حسب تاريخ الحضور، وحالة السداد هي الحالة الحالية. حالة الدفع المسجلة بالاستقبال ليست إيصالًا ماليًا. حركة التحصيل حسب تاريخ الإيصال أو الاسترداد المنفذ." : "Visits are grouped by arrival; payment state is current. Registration payment status is not a receipt. Movements follow receipt or executed refund dates.")}</footer></body></html>`;
  popup.opener = null;
  popup.document.open();
  popup.document.write(html);
  popup.document.close();
  popup.document.fonts.ready.then(() => {
    popup.focus();
    popup.print();
  });
  return true;
}
