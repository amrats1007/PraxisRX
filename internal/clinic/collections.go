package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
)

// One read-only snapshot. Registration choices are not receipts; the two bases
// remain separate. Refunds backed by ledger rows appear once, by request group.
const collectionRefundsSQL = `SELECT r.id,r.scope_id,COALESCE(r.visit_id,v.id,'') AS visit_id,r.patient_id,r.amount_minor,r.payment_mode AS method,r.transfer_type,r.reason,r.actor_id,r.created_at AS occurred_at,'registration' AS source,r.payment_label_ar,r.payment_label_en
 FROM reception_refunds r LEFT JOIN visits v ON v.appointment_id=r.appointment_id
 UNION ALL SELECT r.id,COALESCE(v.appointment_id,r.visit_id,''),COALESCE(r.visit_id,''),p.patient_id,r.amount_minor,p.method,'',r.reason,COALESCE(r.executed_by,r.requested_by),r.executed_at,'ledger','',''
 FROM refunds r JOIN payments p ON p.id=r.payment_id LEFT JOIN visits v ON v.id=r.visit_id
 WHERE r.status='executed' AND NOT EXISTS(SELECT 1 FROM reception_refunds x WHERE x.id=r.request_group_id)`

// A generic receipt refund can release several visits' allocations, and can
// also return unallocated credit. Only its exact consultation releases belong
// to visit balances; the original refund remains one full period movement.
const collectionIdentity = `WITH RECURSIVE family(root_id,id) AS (SELECT id,id FROM patients WHERE canonical_id IS NULL UNION SELECT f.root_id,p.id FROM patients p JOIN family f ON p.canonical_id=f.id), returned AS (` + collectionRefundsSQL + `), visit_returns AS (
 SELECT r.*,r.id AS refund_id FROM returned r WHERE r.scope_id<>''
 UNION ALL SELECT r.id||':visit:'||v.id,COALESCE(v.appointment_id,v.id),v.id,r.patient_id,-SUM(a.amount_minor),r.method,r.transfer_type,r.reason,r.actor_id,r.occurred_at,r.source,r.payment_label_ar,r.payment_label_en,r.id
 FROM returned r JOIN refunds original ON original.id=r.id
 JOIN payment_allocations a ON a.payment_id=original.payment_id AND a.amount_minor<0 AND a.reason='Refund '||r.id||': '||r.reason
 JOIN charges c ON c.id=a.charge_id AND c.original_id IS NULL AND c.description='consultation'
 JOIN visits v ON v.id=c.visit_id
 WHERE r.source='ledger' AND original.visit_id IS NULL GROUP BY r.id,v.id
) `

type collectionFilter struct{ Search, Type, Status, Payment, Method string }

func collectionDates(now time.Time, query url.Values) (string, string, time.Time, time.Time, error) {
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return "", "", time.Time{}, time.Time{}, err
	}
	from, to := query.Get("from"), query.Get("to")
	if from == "" {
		from = now.In(loc).Format("2006-01-02")
	}
	if to == "" {
		to = from
	}
	start, err := time.ParseInLocation("2006-01-02", from, loc)
	if err != nil {
		return "", "", time.Time{}, time.Time{}, core.E("invalid_dates", 400)
	}
	last, err := time.ParseInLocation("2006-01-02", to, loc)
	left, _ := time.Parse("2006-01-02", from)
	right, _ := time.Parse("2006-01-02", to)
	if err != nil || last.Before(start) || right.Sub(left) > 366*24*time.Hour {
		return "", "", time.Time{}, time.Time{}, core.E("invalid_dates", 400)
	}
	return from, to, start, last.AddDate(0, 0, 1), nil
}

func collectionFilters(query url.Values) (collectionFilter, error) {
	f := collectionFilter{identity.NormalizeSearch(query.Get("search")), query.Get("type"), query.Get("status"), query.Get("payment"), query.Get("method")}
	if f.Status != "" && !strings.Contains("|waiting|in_room|post_consultation|cancelled|", "|"+f.Status+"|") {
		return f, core.E("invalid_input", 400)
	}
	if f.Payment != "" && f.Payment != "paid" && f.Payment != "unpaid" && f.Payment != "partial" && f.Payment != "refunded" && f.Payment != "unknown" && f.Payment != "free" {
		return f, core.E("invalid_input", 400)
	}
	return f, nil
}

func (s *Service) collections(w http.ResponseWriter, r *http.Request) {
	out, err := s.collectionSnapshot(r.Context(), r.URL.Query())
	core.Handle(w, r, out, err)
}

func (s *Service) collectionSnapshot(ctx context.Context, query url.Values) (map[string]any, error) {
	if err := core.RequireApplicationLevel(core.ActorFrom(ctx), "report-finance", 1); err != nil {
		return nil, err
	}
	from, to, start, end, err := collectionDates(s.E.Now(), query)
	if err != nil {
		return nil, err
	}
	filter, err := collectionFilters(query)
	if err != nil {
		return nil, err
	}
	tx, err := s.proofSnapshot(ctx, "reports.read", "report-finance")
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var sequence int64
	if err = tx.QueryRowContext(ctx, "SELECT COALESCE(MAX(seq),0) FROM outbox").Scan(&sequence); err != nil {
		return nil, err
	}
	a, b := core.Time(start), core.Time(end)
	visits, err := rows(ctx, tx, collectionIdentity+`SELECT v.id,COALESCE(v.appointment_id,v.id) AS scope_id,f.root_id AS patient_id,p.name AS patient_name,COALESCE(CAST(n.number AS TEXT),'') AS patient_number,
 v.arrived_at,v.visit_type,v.status,v.priority,COALESCE(reg.source,a.source,'walk-in') AS source,
 COALESCE(pc.payment_mode,'') AS payment_mode,COALESCE(pc.transfer_type,'') AS transfer_type,
 COALESCE(pc.payment_label_ar,'') AS payment_label_ar,COALESCE(pc.payment_label_en,'') AS payment_label_en,
 CASE WHEN pc.payment_mode IS NULL AND c.id IS NOT NULL THEN max(0,c.amount_minor+COALESCE((SELECT SUM(x.amount_minor) FROM charges x WHERE x.original_id=c.id),0))
 ELSE COALESCE((SELECT fee_minor FROM reception_refunds x WHERE x.scope_id=COALESCE(v.appointment_id,v.id) ORDER BY x.created_at,x.id LIMIT 1),a.price_minor,c.amount_minor,0) END AS fee_minor,
 CASE WHEN a.id IS NOT NULL OR c.id IS NOT NULL OR EXISTS(SELECT 1 FROM reception_refunds x WHERE x.scope_id=COALESCE(v.appointment_id,v.id)) THEN 1 ELSE 0 END AS fee_known,
 CASE WHEN c.id IS NOT NULL THEN 1 ELSE 0 END AS has_ledger,
 COALESCE((SELECT SUM(x.amount_minor) FROM payment_allocations x WHERE x.charge_id=c.id),0) AS allocated_minor,
 COALESCE((SELECT SUM(x.amount_minor) FROM visit_returns x WHERE x.scope_id=COALESCE(v.appointment_id,v.id)),0) AS refunded_minor,
 COALESCE((SELECT group_concat(DISTINCT p.method) FROM payment_allocations x JOIN payments p ON p.id=x.payment_id WHERE x.charge_id=c.id AND x.amount_minor>0),'') AS ledger_methods
 FROM visits v JOIN family f ON f.id=v.patient_id JOIN patients p ON p.id=f.root_id LEFT JOIN patient_numbers n ON n.patient_id=p.id
 LEFT JOIN appointments a ON a.id=v.appointment_id LEFT JOIN appointment_payment_choices pc ON pc.appointment_id=a.id
 LEFT JOIN visit_registration reg ON reg.visit_id=v.id LEFT JOIN charges c ON c.visit_id=v.id AND c.original_id IS NULL AND c.description='consultation'
 WHERE substr(v.arrived_at,1,19)>=substr(?,1,19) AND substr(v.arrived_at,1,19)<substr(?,1,19) ORDER BY v.arrived_at DESC,v.id DESC LIMIT 10001`, a, b)
	if err != nil {
		return nil, err
	}
	if len(visits) > 10000 {
		return nil, core.E("report_too_large_narrow_dates", 422)
	}
	scopes := map[string]bool{}
	selected := []map[string]any{}
	for _, v := range visits {
		fee, refunded := collectionInt(v, "feeMinor"), collectionInt(v, "refundedMinor")
		known := collectionInt(v, "feeKnown") == 1
		v["feeKnown"] = known
		paid := int64(0)
		basis := "unknown"
		method := collectionText(v, "paymentMode")
		if method != "" {
			basis = "registration"
			if config.IsPaidRegistrationChoice(method) {
				paid = max(fee, refunded)
			}
		} else if collectionInt(v, "hasLedger") == 1 {
			basis = "ledger"
			paid = max(int64(0), collectionInt(v, "allocatedMinor")) + refunded
			method = collectionText(v, "ledgerMethods")
			if strings.Contains(method, ",") {
				method = "mixed"
			}
		}
		if collectionText(v, "transferType") != "" {
			method = collectionText(v, "transferType")
		}
		unpaid := max(int64(0), fee-paid)
		// Cancellation does not create a new receivable. Returned money remains a
		// separate column rather than becoming debt a second time.
		if v["status"] == "cancelled" {
			unpaid = 0
		}
		status := "unpaid"
		if !known {
			status = "unknown"
		} else if fee == 0 && paid == 0 {
			status = "free"
		} else if paid >= fee {
			status = "paid"
		} else if paid > 0 {
			status = "partial"
		}
		v["paidMinor"], v["unpaidMinor"], v["netMinor"] = paid, unpaid, paid-refunded
		v["paymentBasis"], v["paymentStatus"], v["paymentMethod"] = basis, status, method
		delete(v, "hasLedger")
		delete(v, "allocatedMinor")
		delete(v, "ledgerMethods")
		if collectionMatch(v, filter, true) {
			selected = append(selected, v)
			scopes[collectionText(v, "scopeId")] = true
		}
	}
	// Return only refunds of the selected visits, at any date; this is their
	// current financial state, explicitly not a historical end-of-period balance.
	refunds, err := rows(ctx, tx, collectionIdentity+`SELECT r.*,p.name AS patient_name,COALESCE(CAST(n.number AS TEXT),'') AS patient_number,COALESCE(u.name,'') AS actor_name FROM visit_returns r
 JOIN family f ON f.id=r.patient_id JOIN patients p ON p.id=f.root_id LEFT JOIN patient_numbers n ON n.patient_id=p.id LEFT JOIN users u ON u.id=r.actor_id
 WHERE EXISTS(SELECT 1 FROM visits v WHERE COALESCE(v.appointment_id,v.id)=r.scope_id AND substr(v.arrived_at,1,19)>=substr(?,1,19) AND substr(v.arrived_at,1,19)<substr(?,1,19)) ORDER BY r.occurred_at DESC,r.id DESC LIMIT 10001`, a, b)
	if err != nil {
		return nil, err
	}
	if len(refunds) > 10000 {
		return nil, core.E("report_too_large_narrow_dates", 422)
	}
	selectedRefunds := []map[string]any{}
	for _, r := range refunds {
		if scopes[collectionText(r, "scopeId")] {
			selectedRefunds = append(selectedRefunds, r)
		}
	}
	movements, err := rows(ctx, tx, collectionIdentity+`, movements AS (
 SELECT p.id,p.patient_id,COALESCE(p.visit_id,'') AS visit_id,p.amount_minor,p.method,'' AS transfer_type,p.reference,'' AS reason,p.actor_id,p.created_at AS occurred_at,'receipt' AS kind,'ledger' AS source,'' AS payment_label_ar,'' AS payment_label_en FROM payments p
 UNION ALL SELECT id,patient_id,visit_id,-amount_minor,method,transfer_type,'',reason,actor_id,occurred_at,'refund',source,payment_label_ar,payment_label_en FROM returned
 ) SELECT m.*,p.name AS patient_name,COALESCE(CAST(n.number AS TEXT),'') AS patient_number,COALESCE(u.name,'') AS actor_name,COALESCE(v.visit_type,'') AS visit_type,COALESCE(v.status,'') AS status
 FROM movements m JOIN family f ON f.id=m.patient_id JOIN patients p ON p.id=f.root_id LEFT JOIN patient_numbers n ON n.patient_id=p.id LEFT JOIN users u ON u.id=m.actor_id LEFT JOIN visits v ON v.id=m.visit_id
 WHERE substr(m.occurred_at,1,19)>=substr(?,1,19) AND substr(m.occurred_at,1,19)<substr(?,1,19) ORDER BY m.occurred_at DESC,m.id DESC LIMIT 10001`, a, b)
	if err != nil {
		return nil, err
	}
	if len(movements) > 10000 {
		return nil, core.E("report_too_large_narrow_dates", 422)
	}
	selectedMovements := []map[string]any{}
	receiptTotal, refundTotal, registrationRefundTotal := int64(0), int64(0), int64(0)
	for _, m := range movements {
		method := collectionText(m, "method")
		if collectionText(m, "transferType") != "" {
			method = collectionText(m, "transferType")
		}
		m["paymentMethod"] = method
		if !collectionMatch(m, filter, false) {
			continue
		}
		selectedMovements = append(selectedMovements, m)
		amount := collectionInt(m, "amountMinor")
		if amount > 0 {
			receiptTotal += amount
		} else {
			refundTotal -= amount
			if m["source"] == "registration" {
				registrationRefundTotal -= amount
			}
		}
	}
	var catalog struct {
		VisitTypes []map[string]any `json:"visitTypes"`
	}
	var raw string
	if err := tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='schedule'").Scan(&raw); err != nil && err != sql.ErrNoRows {
		return nil, err
	}
	_ = json.Unmarshal([]byte(raw), &catalog)
	return map[string]any{"from": from, "to": to, "asOf": s.stamp(), "currency": "EGP", "sourceEventSequence": sequence, "visitTypes": catalog.VisitTypes, "visitBasis": "arrival-current-state", "movementBasis": "receipt-and-executed-refund-date", "visits": selected, "refunds": selectedRefunds, "movements": selectedMovements, "summary": collectionSummary(selected), "movementSummary": map[string]any{"receiptsMinor": receiptTotal, "refundsMinor": refundTotal, "netMinor": receiptTotal - refundTotal, "registrationRefundsMinor": registrationRefundTotal}}, nil
}

func collectionInt(row map[string]any, key string) int64   { v, _ := row[key].(int64); return v }
func collectionText(row map[string]any, key string) string { v, _ := row[key].(string); return v }
func collectionMatch(row map[string]any, f collectionFilter, visit bool) bool {
	if f.Search != "" && !strings.Contains(identity.NormalizeSearch(collectionText(row, "patientName")+" "+collectionText(row, "patientNumber")), f.Search) {
		return false
	}
	if f.Type != "" && row["visitType"] != f.Type || f.Status != "" && row["status"] != f.Status || f.Method != "" && row["paymentMethod"] != f.Method {
		return false
	}
	if visit && f.Payment != "" {
		if f.Payment == "paid" {
			return collectionInt(row, "paidMinor") > 0
		}
		if f.Payment == "refunded" {
			return collectionInt(row, "refundedMinor") > 0
		}
		if f.Payment == "unpaid" {
			return collectionInt(row, "unpaidMinor") > 0
		}
		return row["paymentStatus"] == f.Payment
	}
	return true
}

func collectionSummary(visits []map[string]any) map[string]any {
	out := map[string]any{}
	for _, key := range []string{"visitCount", "patientCount", "feeMinor", "paidMinor", "unpaidMinor", "refundedMinor", "netMinor", "paidCount", "unpaidCount", "partialCount", "cancelledCount", "unknownCount", "freeCount", "refundedCount"} {
		out[key] = int64(0)
	}
	patients := map[string]bool{}
	for _, v := range visits {
		patients[collectionText(v, "patientId")] = true
		out["visitCount"] = out["visitCount"].(int64) + 1
		for _, key := range []string{"feeMinor", "paidMinor", "unpaidMinor", "refundedMinor", "netMinor"} {
			out[key] = out[key].(int64) + collectionInt(v, key)
		}
		for key, yes := range map[string]bool{"paidCount": collectionInt(v, "paidMinor") > 0, "unpaidCount": collectionInt(v, "unpaidMinor") > 0, "partialCount": v["paymentStatus"] == "partial", "cancelledCount": v["status"] == "cancelled", "unknownCount": v["feeKnown"] == false, "freeCount": v["paymentStatus"] == "free", "refundedCount": collectionInt(v, "refundedMinor") > 0} {
			if yes {
				out[key] = out[key].(int64) + 1
			}
		}
	}
	out["patientCount"] = int64(len(patients))
	return out
}
