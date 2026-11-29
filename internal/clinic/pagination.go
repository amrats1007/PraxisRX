package clinic

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
)

func pageRows(w http.ResponseWriter, r *http.Request, q queryer, statement string, args ...any) ([]map[string]any, error) {
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		return nil, err
	}
	args = append(args, limit+1, offset)
	out, err := rows(r.Context(), q, statement+" LIMIT ? OFFSET ?", args...)
	if err != nil {
		return nil, err
	}
	more := len(out) > limit
	if more {
		out = out[:limit]
	}
	core.SetPageHeaders(w, limit, offset, more)
	return out, nil
}
func projectGuardianRecord(record map[string]any) {
	for _, key := range []string{"restricted", "restrictionReason", "createdBy", "createdByName", "createdByNameEn"} {
		delete(record, key)
	}
}
func (s *Service) recordDetail(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	where := "id=?"
	args := []any{r.PathValue("id")}
	if a.Portal == "guardian" {
		where += " AND " + visibleRecord + " AND patient_id IN(SELECT b.patient_id FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1)"
		args = append(args, a.ID)
	}
	out, err := one(r.Context(), s.E.DB, "SELECT "+recordCols+" FROM records WHERE "+where+" AND "+externalRecordIntegrity, args...)
	if err == nil && a.Portal == "guardian" {
		projectGuardianRecord(out)
	}
	core.Handle(w, r, out, err)
}

// requestedOrder lets a guardian see a still-pending test that a saved,
// guardian-visible prescription of the same visit asked for. Prescriptions
// without an explicit selection predate it and request every visit test.
const requestedOrder = "status='ordered' AND restricted=0 AND test_orders.visit_id IS NOT NULL AND test_orders.visit_id<>'' AND EXISTS(SELECT 1 FROM records WHERE kind='prescription' AND records.patient_id=test_orders.patient_id AND records.visit_id=test_orders.visit_id AND (json_type(records.body,'$.selectedTestOrderIds') IS NULL OR EXISTS(SELECT 1 FROM json_each(records.body,'$.selectedTestOrderIds') WHERE json_each.value=test_orders.id)) AND " + visibleRecord + ")"

const visibleOrder = "status='resulted' AND restricted=0 AND EXISTS(SELECT 1 FROM records WHERE kind='test_result' AND records.patient_id=test_orders.patient_id AND json_extract(body,'$.testOrderId')=test_orders.id AND status='saved') AND NOT EXISTS(SELECT 1 FROM records WHERE records.patient_id=test_orders.patient_id AND json_extract(body,'$.testOrderId')=test_orders.id AND status<>'superseded' AND (restricted=1 OR NOT (" + visibleRecord + ")))"

func (s *Service) orderDetail(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	columns := staffOrderCols
	where := "id=?"
	args := []any{r.PathValue("id")}
	if a.Portal == "guardian" {
		columns = orderCols
		where += " AND " + visibleOrder + " AND patient_id IN(SELECT b.patient_id FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1)"
		args = append(args, a.ID)
	}
	out, err := one(r.Context(), s.E.DB, "SELECT "+columns+" FROM test_orders WHERE "+where, args...)
	if err == nil && a.Portal == "guardian" {
		delete(out, "restricted")
	}
	core.Handle(w, r, out, err)
}
