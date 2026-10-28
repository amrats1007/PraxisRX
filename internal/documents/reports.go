package documents

import (
	"context"
	"fmt"
	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/core"
	"strconv"
	"time"
)

// Export tables retain the summary API's source algorithms and snapshot meaning.
// Event lists use UTC whole-second bounds so fractional RFC3339 timestamps at
// the first second of the Cairo civil day are included correctly.
func (s *Service) exportReport(ctx context.Context, kind string, start, end time.Time, from, to string) (string, []string, [][]string, error) {
	if actor := core.ActorFrom(ctx); actor.ApplicationLevels != nil {
		application := ""
		switch kind {
		case "visits", "appointments", "no-shows", "noShows", "patient-volume", "patientVolume", "daily-visits":
			application = "report-visits"
		case "queue":
			application = "report-queue"
		case "payments", "charges", "refunds", "outstanding", "allocations", "payment-allocations", "financial":
			application = "report-finance"
		case "diagnoses", "vaccinations", "workload", "doctorWorkload":
			application = "report-clinical"
		case "inventory", "stock-movements", "stockMovements", "stock-flow", "discrepancies":
			application = "report-stock"
		default:
			return "", nil, nil, core.E("invalid_report", 400)
		}
		if err := core.RequireApplicationLevel(actor, application, 1); err != nil {
			return "", nil, nil, err
		}
	}
	var title, query string
	var heads []string
	args := []any{core.Time(start), core.Time(end)}
	bounds := func(column string) string {
		return "substr(" + column + ",1,19)>=substr(?,1,19) AND substr(" + column + ",1,19)<substr(?,1,19)"
	}
	switch kind {
	case "appointments", "no-shows", "noShows":
		title = "المواعيد / Appointments"
		heads = []string{"المريض / Patient", "التاريخ أو الموعد / Date or start", "النوع / Type", "الحالة / Status", "جنيه / EGP", "دور الحجز / Booking position"}
		filter := ""
		if kind != "appointments" {
			title = "التغيب / No-shows"
			filter = " AND a.status IN ('no_show','noshow')"
		}
		query = "SELECT p.name,CASE WHEN bp.appointment_id IS NOT NULL THEN bp.booking_day ELSE a.start_at END,a.visit_type,a.status,printf('%.2f',a.price_minor/100.0),COALESCE(CAST(bp.booking_order AS TEXT),'') FROM appointments a JOIN patients p ON p.id=a.patient_id LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id WHERE ((bp.booking_day>=? AND bp.booking_day<=?) OR (bp.appointment_id IS NULL AND " + bounds("a.start_at") + "))" + filter + " ORDER BY COALESCE(bp.booking_day,a.start_at),bp.booking_order,a.id"
		args = []any{from, to, core.Time(start), core.Time(end)}
	case "visits":
		title = "الزيارات / Visits"
		heads = []string{"المريض / Patient", "الحضور / Arrival", "النوع / Type", "الحالة / Status"}
		query = "SELECT p.name,v.arrived_at,v.visit_type,v.status FROM visits v JOIN patients p ON p.id=v.patient_id WHERE " + bounds("v.arrived_at") + " ORDER BY v.arrived_at,v.id"
	case "payments":
		title = "المدفوعات / Payments"
		heads = []string{"المريض / Patient", "التاريخ / Date", "الطريقة / Method", "جنيه / EGP"}
		query = "SELECT p.name,a.created_at,a.method,printf('%.2f',a.amount_minor/100.0) FROM payments a JOIN patients p ON p.id=a.patient_id WHERE " + bounds("a.created_at") + " ORDER BY a.created_at,a.id"
	case "charges":
		title = "المستحقات / Charges"
		heads = []string{"المريض / Patient", "التاريخ / Date", "الوصف / Description", "جنيه / EGP"}
		query = "SELECT p.name,a.created_at,a.description,printf('%.2f',a.amount_minor/100.0) FROM charges a JOIN patients p ON p.id=a.patient_id WHERE " + bounds("a.created_at") + " ORDER BY a.created_at,a.id"
	case "refunds":
		title = "المبالغ المستردة المنفذة / Executed refunds"
		heads = []string{"المريض / Patient", "التنفيذ / Executed", "جنيه / EGP", "السبب / Reason", "المرجع / Reference"}
		query = "SELECT p.name,r.executed_at,printf('%.2f',r.amount_minor/100.0),r.reason,r.reference FROM refunds r JOIN payments pay ON pay.id=r.payment_id JOIN patients p ON p.id=pay.patient_id WHERE r.status='executed' AND " + bounds("r.executed_at") + " ORDER BY r.executed_at,r.id"
	case "outstanding":
		title = "المتبقي الحالي لمستحقات الفترة / Current outstanding for period charges"
		heads = []string{"المريض / Patient", "الاستحقاق / Charge date", "الوصف / Description", "جنيه متبقي / Outstanding EGP"}
		query = "SELECT p.name,c.created_at,c.description,printf('%.2f',(c.amount_minor+COALESCE((SELECT SUM(x.amount_minor) FROM charges x WHERE x.original_id=c.id),0)-COALESCE((SELECT SUM(a.amount_minor) FROM payment_allocations a WHERE a.charge_id=c.id),0))/100.0) FROM charges c JOIN patients p ON p.id=c.patient_id WHERE c.original_id IS NULL AND " + bounds("c.created_at") + " AND c.amount_minor+COALESCE((SELECT SUM(x.amount_minor) FROM charges x WHERE x.original_id=c.id),0)-COALESCE((SELECT SUM(a.amount_minor) FROM payment_allocations a WHERE a.charge_id=c.id),0)>0 ORDER BY c.created_at,c.id"
	case "allocations", "payment-allocations":
		title = "تخصيصات المدفوعات / Payment allocations"
		heads = []string{"المريض / Patient", "التاريخ / Date", "دفعة / Payment", "استحقاق / Charge", "جنيه / EGP", "السبب / Reason"}
		query = "SELECT p.name,a.created_at,a.payment_id,a.charge_id,printf('%.2f',a.amount_minor/100.0),a.reason FROM payment_allocations a JOIN payments pay ON pay.id=a.payment_id JOIN patients p ON p.id=pay.patient_id WHERE " + bounds("a.created_at") + " ORDER BY a.created_at,a.id"
	}
	if query != "" {
		rows, err := s.e.DB.QueryContext(ctx, query+" LIMIT 10001", args...)
		if err != nil {
			return "", nil, nil, err
		}
		defer rows.Close()
		data := [][]string{}
		for rows.Next() {
			row := make([]string, len(heads))
			ptr := make([]any, len(row))
			for i := range row {
				ptr[i] = &row[i]
			}
			if err = rows.Scan(ptr...); err != nil {
				return "", nil, nil, err
			}
			data = append(data, row)
		}
		return title + " (" + from + " - " + to + ")", heads, data, rows.Err()
	}
	known := map[string]bool{"daily-visits": true, "diagnoses": true, "vaccinations": true, "inventory": true, "stock-movements": true, "stockMovements": true, "stock-flow": true, "discrepancies": true, "workload": true, "doctorWorkload": true, "patient-volume": true, "patientVolume": true, "queue": true, "financial": true}
	if !known[kind] {
		return "", nil, nil, core.E("invalid_report", 400)
	}
	report, err := clinic.ReportData(ctx, s.e, from, to)
	if err != nil {
		return "", nil, nil, err
	}
	data := [][]string{}
	table := func(items any, keys ...string) {
		list, _ := items.([]map[string]any)
		for _, item := range list {
			row := []string{}
			for _, key := range keys {
				if key == "doseAmount" {
					if amount, ok := item[key].(float64); ok {
						row = append(row, strconv.FormatFloat(amount, 'f', -1, 64))
						continue
					}
				}
				row = append(row, reportValue(item[key]))
			}
			data = append(data, row)
		}
	}
	metric := func(label string, value any) { data = append(data, []string{label, reportValue(value)}) }
	switch kind {
	case "daily-visits":
		title = "حركة الزيارات اليومية / Daily visits"
		heads = []string{"التاريخ / Date", "عدد الزيارات / Visits"}
		table(report["visitsByDay"], "date", "visits")
	case "diagnoses":
		title = "التشخيصات المدخلة / Entered diagnoses"
		heads = []string{"التشخيص / Diagnosis", "المرحلة / Stage", "العدد / Count"}
		table(report["diagnoses"], "label", "stage", "count")
	case "workload", "doctorWorkload":
		title = "النشاط السريري حسب المستخدم / Clinical activity by staff"
		heads = []string{"المستخدم / Staff member", "زيارات منتهية / Finished visits", "سجلات وتعديلات / Records and revisions"}
		table(report["doctorWorkload"], "actorName", "finishedVisits", "savedRecords")
	case "inventory":
		title = "المخزون الحالي / Current inventory"
		heads = []string{"المنتج / Product", "الوحدة / Unit", "الرصيد الفعلي / Physical balance", "الصالح / Usable", "حد منخفض / Low threshold"}
		table(report["inventory"], "name", "unit", "totalBalance", "balance", "lowStock")
	case "stock-movements", "stockMovements":
		title = "حركات المخزون / Stock movements"
		heads = []string{"التاريخ / Date", "المنتج / Product ID", "الدفعة / Lot ID", "النوع / Kind", "الكمية / Quantity", "السبب / Reason"}
		table(report["stockMovements"], "createdAt", "productId", "lotId", "kind", "quantity", "reason")
	case "stock-flow":
		title = "تدفق المخزون / Stock flow"
		heads = []string{"المنتج / Product", "الوحدة / Unit", "الوارد / Received", "المستخدم / Used", "الهالك / Wasted", "التعديل / Adjusted", "التغير / Net"}
		table(report["stockFlow"], "productName", "unit", "receipts", "used", "wasted", "adjusted", "netChange")
	case "discrepancies":
		title = "فروقات غير مسواة حالية / Current unresolved discrepancies"
		heads = []string{"التاريخ / Date", "السجل / Record ID", "المنتج / Product ID", "الكمية / Quantity", "السبب / Reason", "الحالة / Status"}
		table(report["discrepancies"], "createdAt", "recordId", "productId", "quantity", "reason", "status")
	case "vaccinations":
		title = "التطعيمات / Vaccinations"
		heads = []string{"التطعيم أو المقياس / Vaccine or metric", "الاسم التجاري / Brand", "عدد التسجيلات / Registrations", "مقدار الجرعة / Dose amount", "وحدة الجرعة / Dose unit", "الكمية المسجلة / Recorded quantity", "وحدة الكمية / Quantity unit"}
		v := report["vaccinations"].(map[string]any)
		for _, pair := range [][2]string{{"إعطاء بالعيادة / Clinic administrations", "clinicAdministrations"}, {"تاريخ مسجل (يشمل خارج العيادة) / History entries (including outside)", "historyEntries"}, {"منها خارج العيادة / Of which outside the clinic", "outsideEntries"}, {"توصيات مسجلة / Recorded recommendations", "recommendations"}} {
			data = append(data, []string{pair[0], "", reportValue(v[pair[1]]), "", "", "", ""})
		}
		table(v["byProduct"], "productName", "vaccineType", "administrations", "doseAmount", "doseUnit", "units", "legacyUnit")
	case "patient-volume", "patientVolume":
		title = "حجم المرضى / Patient volume"
		heads = []string{"المقياس / Metric", "العدد / Count"}
		metric("مرضى حضروا / Attending patients", report["patientVolume"])
		metric("تسجيلات / Registered patients", report["patientsRegistered"])
		metric("زيارات / Visits", report["visits"])
	case "queue":
		title = "الانتظار / Queue"
		heads = []string{"المقياس / Metric", "القيمة / Value"}
		q := report["queue"].(map[string]any)
		for _, p := range [][2]string{{"مرات دخول الغرفة / Room entries", "enteredCount"}, {"مرات خروج الغرفة / Room exits", "completedCount"}, {"منتظرون من زيارات الفترة / Waiting from period visits", "waitingCount"}, {"عينات الانتظار الأول / First-wait samples", "waitSampleCount"}, {"دقائق الانتظار الأول / First-wait minutes", "waitMinutes"}, {"متوسط الانتظار بالدقائق / Average wait minutes", "averageWaitMinutes"}, {"انتظار 95% بالدقائق / P95 wait minutes", "p95WaitMinutes"}, {"دقائق استخدام الغرفة / Room minutes", "roomMinutes"}, {"عينات غير صالحة / Invalid wait samples", "invalidIntervals"}} {
			value := q[p[1]]
			if (p[1] == "averageWaitMinutes" || p[1] == "p95WaitMinutes") && q["waitSampleCount"] == 0 {
				value = "—"
			}
			metric(p[0], value)
		}
	case "financial":
		title = "المالية / Finance"
		heads = []string{"المقياس / Metric", "قرش / EGP minor units"}
		f := report["financial"].(map[string]any)
		for _, p := range [][2]string{{"مستحقات الفترة / Period charges", "chargesMinor"}, {"مقبوضات / Receipts", "receiptsMinor"}, {"مسترد / Executed refunds", "refundsMinor"}, {"صافي / Net receipts", "netMinor"}, {"تخصيصات الفترة / Period allocations", "allocationsMinor"}, {"متبقي حالي / Current outstanding", "outstandingMinor"}, {"رصيد مقدم حالي / Current unallocated", "unallocatedMinor"}, {"رصيد حساب حالي / Current account balance", "accountBalanceMinor"}} {
			metric(p[0], f[p[1]])
		}
	}
	return title + " (" + from + " - " + to + "; as of " + reportValue(report["asOf"]) + ")", heads, data, nil
}
func reportValue(v any) string {
	if v == nil {
		return ""
	}
	switch n := v.(type) {
	case float64:
		return fmt.Sprintf("%.2f", n)
	default:
		return fmt.Sprint(v)
	}
}
