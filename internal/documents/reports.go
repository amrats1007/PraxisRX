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
		title = "حركة الزيارات اليومية / Daily Visits"
		heads = []string{"التاريخ / Date", "عدد الزيارات / Visits"}
		table(report["visitsByDay"], "date", "visits")
	case "diagnoses":
		title = "التشخيصات المدخلة / Entered Diagnoses"
		heads = []string{"التشخيص / Diagnosis", "المرحلة / Stage", "العدد / Count"}
		table(report["diagnoses"], "label", "stage", "count")
	case "workload", "doctorWorkload":
		title = "النشاط السريري حسب المستخدم / Clinical Activity by Staff"
		heads = []string{"المستخدم / Staff Member", "زيارات منتهية / Finished Visits", "سجلات وتعديلات / Records and Revisions"}
		table(report["doctorWorkload"], "actorName", "finishedVisits", "savedRecords")
	case "vaccinations":
		title = "التطعيمات / Vaccinations"
		heads = []string{"التطعيم أو المقياس / Vaccine or Metric", "الاسم التجاري / Brand", "عدد التسجيلات / Registrations", "مقدار الجرعة / Dose Amount", "وحدة الجرعة / Dose Unit", "الكمية المسجلة / Recorded Quantity", "وحدة الكمية / Quantity Unit"}
		v := report["vaccinations"].(map[string]any)
		for _, pair := range [][2]string{{"إعطاء بالعيادة / Clinic Administrations", "clinicAdministrations"}, {"تاريخ مسجل (يشمل خارج العيادة) / History Entries (Including Outside)", "historyEntries"}, {"منها خارج العيادة / Of Which Outside the Clinic", "outsideEntries"}, {"توصيات مسجلة / Recorded Recommendations", "recommendations"}} {
			data = append(data, []string{pair[0], "", reportValue(v[pair[1]]), "", "", "", ""})
		}
		table(v["byProduct"], "productName", "vaccineType", "administrations", "doseAmount", "doseUnit", "units", "legacyUnit")
	case "patient-volume", "patientVolume":
		title = "حجم المرضى / Patient Volume"
		heads = []string{"المقياس / Metric", "العدد / Count"}
		metric("مرضى حضروا / Attending Patients", report["patientVolume"])
		metric("تسجيلات / Registered Patients", report["patientsRegistered"])
		metric("زيارات / Visits", report["visits"])
	case "queue":
		title = "الانتظار / Queue"
		heads = []string{"المقياس / Metric", "القيمة / Value", "الوحدة / Unit", "المقام / Denominator", "العينة / Sample", "غير محسوم / Unresolved", "مستبعد / Excluded"}
		for _, p := range [][2]string{{"مرات دخول الغرفة / Room Entries", "enteredCount"}, {"مرات خروج الغرفة / Room Exits", "completedCount"}, {"منتظرون من زيارات الفترة / Waiting from Period Visits", "waitingCount"}, {"عينات الانتظار الأول / First-Wait Samples", "waitSampleCount"}, {"دقائق الانتظار الأول / First-Wait Minutes", "waitMinutes"}, {"متوسط الانتظار بالدقائق / Average Wait Minutes", "averageWaitMinutes"}, {"انتظار 95% بالدقائق / P95 Wait Minutes", "p95WaitMinutes"}, {"دقائق استخدام الغرفة / Room Minutes", "roomMinutes"}, {"عينات غير صالحة / Invalid Wait Samples", "invalidIntervals"}} {
			canonical(p[0], "queue."+p[1])
		}
	case "financial":
		title = "المالية / Finance"
		heads = []string{"المقياس / Metric", "القيمة / Value", "الوحدة / Unit", "المقام / Denominator", "العينة / Sample", "غير محسوم / Unresolved", "مستبعد / Excluded"}
		for _, p := range [][2]string{{"مستحقات الفترة / Period Charges", "chargesMinor"}, {"مقبوضات / Receipts", "receiptsMinor"}, {"مسترد / Executed Refunds", "refundsMinor"}, {"صافي / Net Receipts", "netMinor"}, {"تخصيصات الفترة / Period Allocations", "allocationsMinor"}, {"متبقي حالي / Current Outstanding", "outstandingMinor"}, {"رصيد مقدم حالي / Current Unallocated", "unallocatedMinor"}, {"رصيد حساب حالي / Current Account Balance", "accountBalanceMinor"}} {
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
