package clinic

import (
	"context"
	"database/sql"
	"github.com/misktech/praxisrx/internal/core"
	"math"
	"sort"
	"time"
)

const ReportMaxDays = 366

// ReportData supplies one coherent read snapshot to HTTP and document exporters.
// Callers enforce reports.read at their own authenticated boundary.
func ReportData(ctx context.Context, e *core.Engine, from, to string) (map[string]any, error) {
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return nil, err
	}
	if from == "" {
		from = e.Now().In(loc).Format("2006-01-02")
	}
	if to == "" {
		to = from
	}
	start, err := time.ParseInLocation("2006-01-02", from, loc)
	if err != nil {
		return nil, core.E("invalid_dates", 400)
	}
	last, err := time.ParseInLocation("2006-01-02", to, loc)
	if err != nil || last.Before(start) {
		return nil, core.E("invalid_dates", 400)
	}
	calendarStart, _ := time.Parse("2006-01-02", from)
	calendarEnd, _ := time.Parse("2006-01-02", to)
	if calendarEnd.Sub(calendarStart) > (ReportMaxDays-1)*24*time.Hour {
		return nil, core.E("invalid_dates", 400)
	}
	tx, err := e.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var sequence int64
	if err = tx.QueryRowContext(ctx, "SELECT COALESCE(MAX(seq),0) FROM outbox").Scan(&sequence); err != nil {
		return nil, err
	}
	// Construct the next civil midnight independently: Cairo's spring-forward
	// midnight is normalized to 01:00, which AddDate would carry into tomorrow.
	end := time.Date(last.Year(), last.Month(), last.Day()+1, 0, 0, 0, 0, loc)
	out, err := New(e).reportData(ctx, tx, start, end, from, to)
	if err != nil {
		return nil, err
	}
	out["sourceEventSequence"] = sequence
	return out, nil
}

const reportFamilies = "WITH RECURSIVE family(root_id,id) AS (SELECT id,id FROM patients WHERE canonical_id IS NULL UNION SELECT f.root_id,p.id FROM patients p JOIN family f ON p.canonical_id=f.id) "
const periodCreated = "substr(created_at,1,19)>=substr(?,1,19) AND substr(created_at,1,19)<substr(?,1,19)"

const reportAppointments = " FROM appointments a LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id WHERE "
const periodAppointments = "((bp.booking_day>=? AND bp.booking_day<=?) OR (bp.appointment_id IS NULL AND substr(a.start_at,1,19)>=substr(?,1,19) AND substr(a.start_at,1,19)<substr(?,1,19)))"

func (s *Service) reportData(ctx context.Context, tx *sql.Tx, start, end time.Time, from, to string) (map[string]any, error) {
	a, b := coreTime(start), coreTime(end)
	out := map[string]any{"from": from, "to": to, "asOf": s.stamp()}
	counts := map[string]int64{}
	queries := []struct {
		Key, SQL string
		Args     []any
	}{
		{"visits", "SELECT COUNT(*) FROM visits WHERE substr(arrived_at,1,19)>=substr(?,1,19) AND substr(arrived_at,1,19)<substr(?,1,19)", []any{a, b}},
		{"patientVolume", reportFamilies + "SELECT COUNT(DISTINCT f.root_id) FROM visits v JOIN family f ON f.id=v.patient_id WHERE substr(v.arrived_at,1,19)>=substr(?,1,19) AND substr(v.arrived_at,1,19)<substr(?,1,19)", []any{a, b}},
		{"patientsRegistered", "SELECT COUNT(*) FROM patients WHERE " + periodCreated, []any{a, b}},
		{"appointmentCount", "SELECT COUNT(*)" + reportAppointments + periodAppointments, []any{from, to, a, b}},
		{"cancelledAppointments", "SELECT COUNT(*)" + reportAppointments + "a.status='cancelled' AND " + periodAppointments, []any{from, to, a, b}},
		{"noShows", "SELECT COUNT(*)" + reportAppointments + "a.status IN ('no_show','noshow') AND " + periodAppointments, []any{from, to, a, b}},
		{"lateArrivals", "SELECT COUNT(*)" + reportAppointments + "a.status IN ('no_show','noshow') AND a.arrived_at IS NOT NULL AND " + periodAppointments, []any{from, to, a, b}},
		{"receiptsMinor", "SELECT COALESCE(SUM(amount_minor),0) FROM payments WHERE " + periodCreated, []any{a, b}},
		{"refundsMinor", "SELECT COALESCE(SUM(amount_minor),0) FROM refunds WHERE status='executed' AND substr(executed_at,1,19)>=substr(?,1,19) AND substr(executed_at,1,19)<substr(?,1,19)", []any{a, b}},
		{"chargesMinor", "SELECT COALESCE(SUM(amount_minor),0) FROM charges WHERE " + periodCreated, []any{a, b}},
		{"allocationsMinor", "SELECT COALESCE(SUM(amount_minor),0) FROM payment_allocations WHERE " + periodCreated, []any{a, b}},
		{"netAllocatedMinor", "SELECT COALESCE(SUM(amount_minor),0) FROM payment_allocations", nil},
		{"outstandingMinor", "SELECT COALESCE(SUM(c.amount_minor+COALESCE((SELECT SUM(x.amount_minor) FROM charges x WHERE x.original_id=c.id),0)-COALESCE((SELECT SUM(x.amount_minor) FROM payment_allocations x WHERE x.charge_id=c.id),0)),0) FROM charges c WHERE c.original_id IS NULL", nil},
		{"accountBalanceMinor", "SELECT COALESCE((SELECT SUM(amount_minor) FROM charges),0)-COALESCE((SELECT SUM(amount_minor) FROM payments),0)+COALESCE((SELECT SUM(amount_minor) FROM refunds WHERE status='executed'),0)", nil},
		{"unallocatedMinor", "SELECT COALESCE(SUM(p.amount_minor-COALESCE((SELECT SUM(r.amount_minor) FROM refunds r WHERE r.payment_id=p.id AND r.status='executed'),0)-COALESCE((SELECT SUM(a.amount_minor) FROM payment_allocations a WHERE a.payment_id=p.id),0)),0) FROM payments p", nil},
		{"recommendations", "SELECT COUNT(*) FROM records r WHERE kind='vaccination_recommendation' AND status='saved' AND NOT EXISTS(SELECT 1 FROM records child WHERE child.source_id=r.id AND child.status='saved' AND child.patient_id=r.patient_id AND child.kind=r.kind AND COALESCE(child.visit_id,'')=COALESCE(r.visit_id,'')) AND " + periodCreated, []any{a, b}},
		{"waitingCount", "SELECT COUNT(*) FROM visits WHERE status='waiting' AND substr(arrived_at,1,19)>=substr(?,1,19) AND substr(arrived_at,1,19)<substr(?,1,19)", []any{a, b}},
		{"cancelledVisits", "SELECT COUNT(*) FROM visits WHERE status='cancelled' AND substr(arrived_at,1,19)>=substr(?,1,19) AND substr(arrived_at,1,19)<substr(?,1,19)", []any{a, b}},
	}
	for _, q := range queries {
		var n int64
		if err := tx.QueryRowContext(ctx, q.SQL, q.Args...).Scan(&n); err != nil {
			return nil, err
		}
		counts[q.Key] = n
	}
	for _, key := range []string{"visits", "patientVolume", "patientsRegistered", "appointmentCount", "cancelledAppointments", "cancelledVisits", "noShows", "lateArrivals", "receiptsMinor", "refundsMinor", "chargesMinor", "outstandingMinor"} {
		out[key] = counts[key]
	}
	out["netMinor"] = counts["receiptsMinor"] - counts["refundsMinor"]
	rate := float64(0)
	eligible := counts["appointmentCount"] - counts["cancelledAppointments"]
	if eligible > 0 {
		rate = float64(counts["noShows"]) / float64(eligible)
	}
	out["noShowRate"] = rate
	out["unarrivedNoShows"] = counts["noShows"] - counts["lateArrivals"]
	activity, err := reportVisitActivity(ctx, tx, start, end, from, to)
	if err != nil {
		return nil, err
	}
	for key, value := range activity {
		out[key] = value
	}
	sessions, err := rows(ctx, tx, "SELECT rs.entered_at,rs.exited_at,v.arrived_at,NOT EXISTS(SELECT 1 FROM room_sessions prior WHERE prior.visit_id=rs.visit_id AND (julianday(prior.entered_at)<julianday(rs.entered_at) OR (julianday(prior.entered_at)=julianday(rs.entered_at) AND prior.id<rs.id))) AS first_entry,EXISTS(SELECT 1 FROM room_session_closures automatic WHERE automatic.session_id=rs.id) AS automatic_release FROM room_sessions rs JOIN visits v ON v.id=rs.visit_id WHERE substr(rs.entered_at,1,19)<substr(?,1,19) AND (rs.exited_at IS NULL OR substr(rs.exited_at,1,19)>=substr(?,1,19))", b, a)
	if err != nil {
		return nil, err
	}
	var roomMinutes, waitTotal float64
	var enteredCount, completedCount, invalidIntervals int
	waits := []float64{}
	for _, session := range sessions {
		entered, err := parseTime(session["enteredAt"].(string))
		if err != nil {
			return nil, err
		}
		exited := s.E.Now()
		if value, ok := session["exitedAt"].(string); ok {
			exited, err = parseTime(value)
			if err != nil {
				return nil, err
			}
			if session["automaticRelease"] != int64(1) && !exited.Before(start) && exited.Before(end) {
				completedCount++
			}
		}
		left, right := entered, exited
		if left.Before(start) {
			left = start
		}
		if right.After(end) {
			right = end
		}
		if right.After(left) {
			roomMinutes += right.Sub(left).Minutes()
		}
		if !entered.Before(start) && entered.Before(end) {
			enteredCount++
			if session["firstEntry"] != int64(1) {
				continue
			}
			arrived, err := parseTime(session["arrivedAt"].(string))
			if err != nil {
				return nil, err
			}
			if entered.Before(arrived) {
				invalidIntervals++
				continue
			}
			wait := entered.Sub(arrived).Minutes()
			waits = append(waits, wait)
			waitTotal += wait
		}
	}
	average, p95 := float64(0), float64(0)
	if len(waits) > 0 {
		average = waitTotal / float64(len(waits))
		sort.Float64s(waits)
		p95 = waits[int(math.Ceil(float64(len(waits))*0.95))-1]
	}
	out["queue"] = map[string]any{"enteredCount": enteredCount, "completedCount": completedCount, "waitingCount": counts["waitingCount"], "waitMinutes": waitTotal, "averageWaitMinutes": average, "p95WaitMinutes": p95, "waitSampleCount": len(waits), "roomMinutes": roomMinutes, "invalidIntervals": invalidIntervals}
	out["roomMinutes"] = roomMinutes
	out["queueWaitMinutes"] = waitTotal
	byMethod, err := rows(ctx, tx, "SELECT method,COUNT(*) AS count,SUM(amount_minor) AS total_minor FROM payments WHERE "+periodCreated+" GROUP BY method ORDER BY method", a, b)
	if err != nil {
		return nil, err
	}
	allocations, err := rows(ctx, tx, "SELECT * FROM payment_allocations WHERE "+periodCreated+" ORDER BY rowid", a, b)
	if err != nil {
		return nil, err
	}
	out["financial"] = map[string]any{"chargesMinor": counts["chargesMinor"], "receiptsMinor": counts["receiptsMinor"], "refundsMinor": counts["refundsMinor"], "netMinor": counts["receiptsMinor"] - counts["refundsMinor"], "allocationsMinor": counts["allocationsMinor"], "netAllocatedMinor": counts["netAllocatedMinor"], "unallocatedMinor": counts["unallocatedMinor"], "outstandingMinor": counts["outstandingMinor"], "accountBalanceMinor": counts["accountBalanceMinor"], "receiptsByMethod": byMethod, "allocations": allocations}
	clinical, err := rows(ctx, tx, "SELECT r.id,r.visit_id,r.body FROM records r LEFT JOIN visits v ON v.id=r.visit_id WHERE r.status='saved' AND NOT EXISTS(SELECT 1 FROM records child WHERE child.source_id=r.id AND child.status='saved' AND child.patient_id=r.patient_id AND child.kind=r.kind AND COALESCE(child.visit_id,'')=COALESCE(r.visit_id,'')) AND ((v.id IS NOT NULL AND substr(v.arrived_at,1,19)>=substr(?,1,19) AND substr(v.arrived_at,1,19)<substr(?,1,19)) OR (v.id IS NULL AND substr(r.created_at,1,19)>=substr(?,1,19) AND substr(r.created_at,1,19)<substr(?,1,19)))", a, b, a, b)
	if err != nil {
		return nil, err
	}
	diagnosisCounts := map[string]int{}
	diagnosisMetadata := map[string]diagnosisEntry{}
	seen := map[string]bool{}
	for _, record := range clinical {
		body, ok := record["body"].(map[string]any)
		if !ok {
			continue
		}
		identity := record["id"].(string)
		if visit, ok := record["visitId"].(string); ok {
			identity = visit
		}
		for _, entry := range diagnosisLabels(body) {
			key := entry.Stage + "\x00" + entry.Label
			diagnosisMetadata[key] = entry
			dedup := identity + "\x00" + key
			if !seen[dedup] {
				seen[dedup] = true
				diagnosisCounts[key]++
			}
		}
	}
	keys := []string{}
	for key := range diagnosisCounts {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	diagnoses := []map[string]any{}
	for _, key := range keys {
		for i := range key {
			if key[i] == 0 {
				metadata := diagnosisMetadata[key]
				diagnoses = append(diagnoses, map[string]any{"stage": key[:i], "label": key[i+1:], "labelAr": metadata.LabelAr, "labelEn": metadata.LabelEn, "count": diagnosisCounts[key]})
				break
			}
		}
	}
	out["diagnoses"] = diagnoses
	workload, err := rows(ctx, tx, "SELECT u.id AS actor_id,u.name AS actor_name,(SELECT COUNT(DISTINCT a.resource) FROM audit a WHERE a.actor_id=u.id AND a.action='visit.finish' AND substr(a.created_at,1,19)>=substr(?,1,19) AND substr(a.created_at,1,19)<substr(?,1,19)) AS finished_visits,(SELECT COUNT(*) FROM records r WHERE r.created_by=u.id AND substr(r.created_at,1,19)>=substr(?,1,19) AND substr(r.created_at,1,19)<substr(?,1,19)) AS saved_records FROM users u WHERE u.portal='staff' ORDER BY u.name,u.id", a, b, a, b)
	if err != nil {
		return nil, err
	}
	activeWorkload := []map[string]any{}
	for _, item := range workload {
		if item["finishedVisits"].(int64) > 0 || item["savedRecords"].(int64) > 0 {
			activeWorkload = append(activeWorkload, item)
		}
	}
	out["doctorWorkload"] = activeWorkload
	products, err := rows(ctx, tx, "SELECT p.id,p.name,p.unit,p.low_stock,COALESCE((SELECT SUM(quantity) FROM stock_movements m WHERE m.product_id=p.id),0) AS total_balance FROM stock_products p ORDER BY p.name,p.id")
	if err != nil {
		return nil, err
	}
	containers, err := rows(ctx, tx, "SELECT id FROM stock_containers ORDER BY id")
	if err != nil {
		return nil, err
	}
	available := map[string]int64{}
	alerts := []map[string]any{}
	now := s.E.Now()
	days, err := nearExpiryDays(ctx, tx)
	if err != nil {
		return nil, err
	}
	out["nearExpiryDays"] = days
	for _, item := range containers {
		id := item["id"].(string)
		c, err := container(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		expiry, err := parseTime(c.ExpiresAt)
		if err != nil {
			return nil, err
		}
		expired := !now.Before(expiry)
		if c.UsableUntil.Valid {
			until, err := parseTime(c.UsableUntil.String)
			if err != nil {
				return nil, err
			}
			expired = expired || !now.Before(until)
		}
		if !expired && !c.Quarantined && !c.LotQuarantined {
			available[c.ProductID] += c.Balance
		}
		if expired && c.Balance > 0 {
			alerts = append(alerts, map[string]any{"kind": "expired", "containerId": id, "lotId": c.LotID, "productId": c.ProductID, "balance": c.Balance, "expiresAt": c.ExpiresAt, "usableUntil": nullable(c.UsableUntil.String)})
		}
		near, err := c.nearExpiry(now, days)
		if err != nil {
			return nil, err
		}
		if near {
			alerts = append(alerts, map[string]any{"kind": "near_expiry", "containerId": id, "lotId": c.LotID, "productId": c.ProductID, "balance": c.Balance, "expiresAt": c.ExpiresAt, "usableUntil": nullable(c.UsableUntil.String), "thresholdDays": days})
		}
		if (c.Quarantined || c.LotQuarantined) && c.Balance > 0 {
			alerts = append(alerts, map[string]any{"kind": "quarantined", "containerId": id, "lotId": c.LotID, "productId": c.ProductID, "balance": c.Balance})
		}
	}
	for _, p := range products {
		balance := available[p["id"].(string)]
		p["balance"] = balance
		p["low"] = balance <= p["lowStock"].(int64)
		if p["low"] == true {
			alerts = append(alerts, map[string]any{"kind": "low_stock", "productId": p["id"], "balance": balance, "threshold": p["lowStock"]})
		}
	}
	out["inventory"] = products
	out["stockAlerts"] = alerts
	movements, err := rows(ctx, tx, "SELECT * FROM stock_movements WHERE "+periodCreated+" ORDER BY rowid", a, b)
	if err != nil {
		return nil, err
	}
	out["stockMovements"] = movements
	stockFlow, err := rows(ctx, tx, "SELECT p.id AS product_id,p.name AS product_name,p.unit,SUM(CASE WHEN m.kind='receipt' THEN m.quantity ELSE 0 END) AS receipts,SUM(CASE WHEN m.kind IN ('administration','reconciliation') THEN -m.quantity ELSE 0 END) AS used,SUM(CASE WHEN m.kind='waste' THEN -m.quantity ELSE 0 END) AS wasted,SUM(CASE WHEN m.kind='adjust' THEN m.quantity ELSE 0 END) AS adjusted,SUM(m.quantity) AS net_change FROM stock_movements m JOIN stock_products p ON p.id=m.product_id WHERE substr(m.created_at,1,19)>=substr(?,1,19) AND substr(m.created_at,1,19)<substr(?,1,19) GROUP BY p.id ORDER BY p.name,p.id", a, b)
	if err != nil {
		return nil, err
	}
	out["stockFlow"] = stockFlow
	discrepancies, err := rows(ctx, tx, "SELECT * FROM stock_discrepancies WHERE status='unresolved' ORDER BY created_at,id")
	if err != nil {
		return nil, err
	}
	out["discrepancies"] = discrepancies
	vaccinations, err := reportVaccinationRegistrations(ctx, tx, a, b)
	if err != nil {
		return nil, err
	}
	vaccinations["recommendations"] = counts["recommendations"]
	out["vaccinations"] = vaccinations
	return out, nil
}
func coreTime(t time.Time) string { return t.UTC().Format(time.RFC3339Nano) }

type diagnosisEntry struct{ Label, Stage, LabelAr, LabelEn string }

func diagnosisLabels(body map[string]any) []diagnosisEntry {
	out := []diagnosisEntry{}
	if required(textField(body, "diagnosisId")) {
		ar, en := textField(body, "diagnosisNameAr"), textField(body, "diagnosisNameEn")
		label := ar
		if label == "" {
			label = en
		} else if en != "" && en != ar {
			label += " / " + en
		}
		if required(label) {
			stage := textField(body, "diagnosisType")
			if stage == "" {
				stage = "assessment"
			}
			out = append(out, diagnosisEntry{Label: label, Stage: stage, LabelAr: ar, LabelEn: en})
		}
	}
	var extract func(any, string)
	extract = func(value any, stage string) {
		switch v := value.(type) {
		case string:
			if required(v) {
				out = append(out, diagnosisEntry{Label: v, Stage: stage})
			}
		case []any:
			for _, entry := range v {
				extract(entry, stage)
			}
		case map[string]any:
			if s, ok := v["stage"].(string); ok && required(s) {
				stage = s
			}
			label, _ := v["name"].(string)
			if label == "" {
				label, _ = v["label"].(string)
			}
			if label == "" {
				label, _ = v["text"].(string)
			}
			if required(label) {
				out = append(out, diagnosisEntry{Label: label, Stage: stage})
			}
		}
	}
	extract(body["diagnosis"], "assessment")
	extract(body["diagnoses"], "assessment")
	extract(body["provisionalDiagnosis"], "provisional")
	extract(body["finalDiagnosis"], "final")
	return out
}
