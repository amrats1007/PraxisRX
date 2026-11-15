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
		default:
			return "", nil, nil, core.E("invalid_report", 400)
		}
		if err := core.RequireApplicationLevel(actor, application, 1); err != nil {
			return "", nil, nil, err
		}
	}
	var title string
	var heads []string
	known := map[string]bool{"visits": true, "appointments": true, "no-shows": true, "noShows": true, "payments": true, "charges": true, "refunds": true, "outstanding": true, "allocations": true, "payment-allocations": true, "daily-visits": true, "diagnoses": true, "vaccinations": true, "workload": true, "doctorWorkload": true, "patient-volume": true, "patientVolume": true, "queue": true, "financial": true}
	if !known[kind] {
		return "", nil, nil, core.E("invalid_report", 400)
	}
	report, err := clinic.ReportExportData(ctx, s.e, from, to, kind)
	if err != nil {
		return "", nil, nil, err
	}
	metadata := " (" + from + " - " + to + "; Africa/Cairo; snapshot " + reportValue(report["asOf"]) + "; seq=" + reportValue(report["sourceEventSequence"]) + "; dictionary=2026-11-14.1)"
	if kind == "appointments" || kind == "no-shows" || kind == "noShows" {
		metric := report["metricResults"].(map[string]any)["noShowRate"].(map[string]any)
		rate := reportValue(metric["value"])
		if metric["availability"] == "no_denominator" {
			rate = "N/A"
		}
		metadata += " [no-show ratio=" + rate + "; denominator=" + reportValue(metric["denominator"]) + "; sample=" + reportValue(metric["sampleCount"]) + "; unresolved=" + reportValue(metric["unknownCount"]) + "; excluded=" + reportValue(metric["excludedCount"]) + "]"
	}
	if table, ok := report["exportTable"].(clinic.ReportExportTable); ok {
		return table.Title + metadata, table.Headers, table.Rows, nil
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
	canonical := func(label, key string) {
		results := report["metricResults"].(map[string]any)
		result := results[key].(map[string]any)
		value := reportValue(result["value"])
		if result["availability"] == "no_denominator" {
			value = "N/A"
		}
		unit := ""
		for _, definition := range report["metricDictionary"].([]clinic.ReportMetricDefinition) {
			if definition.ID == key {
				unit = definition.Unit
				break
			}
		}
		data = append(data, []string{label, value, unit, reportValue(result["denominator"]), reportValue(result["sampleCount"]), reportValue(result["unknownCount"]), reportValue(result["excludedCount"])})
	}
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
		heads = []string{"المقياس / Metric", "القيمة / Value", "الوحدة / Unit", "المقام / Denominator", "العينة / Sample", "غير محسوم / Unresolved", "مستبعد / Excluded"}
		for _, p := range [][2]string{{"مرات دخول الغرفة / Room entries", "enteredCount"}, {"مرات خروج الغرفة / Room exits", "completedCount"}, {"منتظرون من زيارات الفترة / Waiting from period visits", "waitingCount"}, {"عينات الانتظار الأول / First-wait samples", "waitSampleCount"}, {"دقائق الانتظار الأول / First-wait minutes", "waitMinutes"}, {"متوسط الانتظار بالدقائق / Average wait minutes", "averageWaitMinutes"}, {"انتظار 95% بالدقائق / P95 wait minutes", "p95WaitMinutes"}, {"دقائق استخدام الغرفة / Room minutes", "roomMinutes"}, {"عينات غير صالحة / Invalid wait samples", "invalidIntervals"}} {
			canonical(p[0], "queue."+p[1])
		}
	case "financial":
		title = "المالية / Finance"
		heads = []string{"المقياس / Metric", "القيمة / Value", "الوحدة / Unit", "المقام / Denominator", "العينة / Sample", "غير محسوم / Unresolved", "مستبعد / Excluded"}
		for _, p := range [][2]string{{"مستحقات الفترة / Period charges", "chargesMinor"}, {"مقبوضات / Receipts", "receiptsMinor"}, {"مسترد / Executed refunds", "refundsMinor"}, {"صافي / Net receipts", "netMinor"}, {"تخصيصات الفترة / Period allocations", "allocationsMinor"}, {"متبقي حالي / Current outstanding", "outstandingMinor"}, {"رصيد مقدم حالي / Current unallocated", "unallocatedMinor"}, {"رصيد حساب حالي / Current account balance", "accountBalanceMinor"}} {
			canonical(p[0], "financial."+p[1])
		}
	}
	return title + metadata, heads, data, nil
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
