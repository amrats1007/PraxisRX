package clinic

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

type collectionSheet struct {
	Name string
	Rows [][]any
}

func (s *Service) collectionsExport(w http.ResponseWriter, r *http.Request) {
	report, err := s.collectionSnapshot(r.Context(), r.URL.Query())
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	ar := r.URL.Query().Get("lang") != "en"
	text := func(a, b string) string {
		if ar {
			return a
		}
		return b
	}
	label := func(value any) string {
		if value == nil {
			return ""
		}
		id := fmt.Sprint(value)
		labels := map[string][2]string{"waiting": {"ينتظر", "Waiting"}, "in_room": {"بالغرفة", "In Room"}, "post_consultation": {"تم الكشف", "Consulted"}, "cancelled": {"ملغى", "Cancelled"}, "cash": {"نقدي", "Cash"}, "transfer": {"تحويل إلكتروني", "Transfer"}, "instapay": {"إنستاباي", "InstaPay"}, "wallet": {"محفظة إلكترونية", "Electronic Wallet"}, "later": {"لم يُدفع", "Unpaid"}, "mixed": {"أكثر من طريقة", "Mixed"}, "registration": {"التسجيل في الاستقبال", "Reception Registration"}, "ledger": {"السجل المالي", "Financial Ledger"}, "unknown": {"غير مسجل", "Not Recorded"}, "receipt": {"إيصال", "Receipt"}, "refund": {"استرداد", "Refund"}}
		if pair, ok := labels[id]; ok {
			return text(pair[0], pair[1])
		}
		return id
	}
	visitType := func(value any) string {
		for _, v := range report["visitTypes"].([]map[string]any) {
			if v["id"] == value {
				key := "nameEn"
				if ar {
					key = "nameAr"
				}
				if name, ok := v[key].(string); ok && name != "" {
					return name
				}
			}
		}
		return fmt.Sprint(value)
	}
	paymentLabel := func(row map[string]any, fallback any) string {
		key := "paymentLabelEn"
		if ar {
			key = "paymentLabelAr"
		}
		if name := collectionText(row, key); name != "" {
			return name
		}
		return label(fallback)
	}
	loc, _ := time.LoadLocation("Africa/Cairo")
	stamp := func(value any) string {
		raw, _ := value.(string)
		v, err := time.Parse(time.RFC3339Nano, raw)
		if err != nil {
			return raw
		}
		return v.In(loc).Format("02/01/2006" + core.DateTimeSeparator + "15:04")
	}
	visits := report["visits"].([]map[string]any)
	refunds := report["refunds"].([]map[string]any)
	movements := report["movements"].([]map[string]any)
	summary := report["summary"].(map[string]any)
	movement := report["movementSummary"].(map[string]any)
	sheets := []collectionSheet{{text("الملخص", "Overview"), [][]any{
		{text("التحصيل والزيارات", "Collections and Visits"), report["from"], report["to"]},
		{text("تاريخ إعداد التقرير", "Report Generated at"), report["asOf"]},
		{text("الفلاتر", "Filters"), r.URL.Query().Get("search"), r.URL.Query().Get("type"), r.URL.Query().Get("status"), r.URL.Query().Get("payment"), r.URL.Query().Get("method")},
		{text("أعداد الزيارات حسب الحضور، والأرصدة هي الحالة الحالية", "Visits by arrival; balances reflect current state")},
		{text("الزيارات", "Visits"), summary["visitCount"]}, {text("المرضى", "Patients"), summary["patientCount"]},
		{text("قيمة الزيارات - ج.م.", "Visit Fees - EGP"), collectionAmount(summary["feeMinor"])},
		{text("المدفوع - ج.م.", "Paid - EGP"), collectionAmount(summary["paidMinor"])},
		{text("غير المدفوع - ج.م.", "Unpaid - EGP"), collectionAmount(summary["unpaidMinor"])},
		{text("المسترد للزيارات - ج.م.", "Visit Refunds - EGP"), collectionAmount(summary["refundedMinor"])},
		{text("صافي المدفوع للزيارات - ج.م.", "Net Visit Paid - EGP"), collectionAmount(summary["netMinor"])},
		{text("إيصالات الفترة - ج.م.", "Period Receipts - EGP"), collectionAmount(movement["receiptsMinor"])},
		{text("استردادات الفترة المنفذة - ج.م.", "Executed Period Refunds - EGP"), collectionAmount(movement["refundsMinor"])},
		{text("صافي حركة الفترة - ج.م.", "Net Period Movements - EGP"), collectionAmount(movement["netMinor"])},
		{text("حالة الدفع بالاستقبال ليست إيصالًا ماليًا. تشمل حركة الفترة الإيصالات والاستردادات المنفذة بتاريخها، بما فيها استردادات الاستقبال.", "Registration payment status is not a receipt. Period movements include dated receipts and executed refunds, including reception refunds.")},
	}}}
	vs := collectionSheet{Name: text("الزيارات", "Visits"), Rows: [][]any{{text("المريض", "Patient"), text("رقم الملف", "File Number"), text("تاريخ الحضور", "Arrived at"), text("نوع الزيارة", "Visit Type"), text("الحالة", "Status"), text("القيمة - ج.م.", "Fee - EGP"), text("المدفوع - ج.م.", "Paid - EGP"), text("المسترد - ج.م.", "Refunded - EGP"), text("غير المدفوع - ج.م.", "Unpaid - EGP"), text("الصافي - ج.م.", "Net - EGP"), text("طريقة الدفع", "Payment Method"), text("مصدر حالة الدفع", "Payment Basis")}}}
	for _, v := range visits {
		fee := any(collectionAmount(v["feeMinor"]))
		if v["feeKnown"] == false {
			fee = text("غير مسجل", "Not Recorded")
		}
		vs.Rows = append(vs.Rows, []any{v["patientName"], v["patientNumber"], stamp(v["arrivedAt"]), visitType(v["visitType"]), label(v["status"]), fee, collectionAmount(v["paidMinor"]), collectionAmount(v["refundedMinor"]), collectionAmount(v["unpaidMinor"]), collectionAmount(v["netMinor"]), paymentLabel(v, v["paymentMethod"]), label(v["paymentBasis"])})
	}
	sheets = append(sheets, vs)
	for _, section := range []struct {
		name string
		rows []map[string]any
	}{{text("استردادات الزيارات", "Visit Refunds"), refunds}, {text("حركة التحصيل", "Period Movements"), movements}} {
		sheet := collectionSheet{Name: section.name, Rows: [][]any{{text("التاريخ", "Date"), text("المريض", "Patient"), text("رقم الملف", "File Number"), text("المبلغ - ج.م.", "Amount - EGP"), text("الطريقة", "Method"), text("النوع", "Kind"), text("المصدر", "Source"), text("المستخدم", "Recorded by"), text("السبب", "Reason"), text("المرجع", "Reference")}}}
		for _, v := range section.rows {
			method := v["method"]
			if transfer, ok := v["transferType"].(string); ok && transfer != "" {
				method = transfer
			}
			sheet.Rows = append(sheet.Rows, []any{stamp(v["occurredAt"]), v["patientName"], v["patientNumber"], collectionAmount(v["amountMinor"]), paymentLabel(v, method), label(v["kind"]), label(v["source"]), v["actorName"], v["reason"], v["reference"]})
		}
		sheets = append(sheets, sheet)
	}
	data, err := collectionWorkbook(sheets, ar)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="PraxisRX-collections-%s-%s.xlsx"`, report["from"], report["to"]))
	w.Header().Set("Cache-Control", "no-store")
	w.Write(data)
}

type collectionDecimal int64

func collectionAmount(value any) collectionDecimal {
	n, _ := value.(int64)
	return collectionDecimal(n)
}
func collectionXML(value any) string {
	var b bytes.Buffer
	xml.EscapeText(&b, []byte(fmt.Sprint(value)))
	return b.String()
}
func collectionWorkbook(sheets []collectionSheet, rtl bool) ([]byte, error) {
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	write := func(name, body string) error {
		w, err := z.Create(name)
		if err != nil {
			return err
		}
		_, err = w.Write([]byte(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + body))
		return err
	}
	content := `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
	book := `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>`
	rels := `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
	for i, sheet := range sheets {
		index := strconv.Itoa(i + 1)
		name := "sheet" + index
		content += `<Override PartName="/xl/worksheets/` + name + `.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
		book += `<sheet name="` + collectionXML(sheet.Name) + `" sheetId="` + index + `" r:id="` + name + `"/>`
		rels += `<Relationship Id="` + name + `" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/` + name + `.xml"/>`
		var body bytes.Buffer
		body.WriteString(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" rightToLeft="` + map[bool]string{true: "1", false: "0"}[rtl] + `"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="20" width="23" customWidth="1"/></cols><sheetData>`)
		for row, values := range sheet.Rows {
			fmt.Fprintf(&body, `<row r="%d">`, row+1)
			for col, value := range values {
				if value == nil {
					value = ""
				}
				ref := collectionColumn(col) + strconv.Itoa(row+1)
				switch v := value.(type) {
				case collectionDecimal:
					fmt.Fprintf(&body, `<c r="%s" s="1"><v>%s</v></c>`, ref, strconv.FormatFloat(float64(v)/100, 'f', 2, 64))
				case int64:
					fmt.Fprintf(&body, `<c r="%s"><v>%d</v></c>`, ref, v)
				default:
					style := "0"
					if row == 0 {
						style = "2"
					}
					fmt.Fprintf(&body, `<c r="%s" t="inlineStr" s="%s"><is><t xml:space="preserve">%s</t></is></c>`, ref, style, collectionXML(value))
				}
			}
			body.WriteString(`</row>`)
		}
		body.WriteString(`</sheetData></worksheet>`)
		if err := write("xl/worksheets/"+name+".xml", body.String()); err != nil {
			return nil, err
		}
	}
	files := map[string]string{"[Content_Types].xml": content + `</Types>`, "_rels/.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="workbook" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`, "xl/workbook.xml": book + `</sheets></workbook>`, "xl/_rels/workbook.xml.rels": rels + `</Relationships>`, "xl/styles.xml": `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`}
	for name, body := range files {
		if err := write(name, body); err != nil {
			return nil, err
		}
	}
	if err := z.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
func collectionColumn(n int) string {
	out := ""
	for n >= 0 {
		out = string(rune('A'+n%26)) + out
		n = n/26 - 1
	}
	return out
}
