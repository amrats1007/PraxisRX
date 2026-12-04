package clinic

import (
	"context"
	"database/sql"

	"github.com/misktech/praxisrx/internal/core"
)

const reportRefundPeriod = "status='executed' AND substr(executed_at,1,19)>=substr(?,1,19) AND substr(executed_at,1,19)<substr(?,1,19)"

func reportFinanceActivity(ctx context.Context, tx *sql.Tx, out map[string]any, start, end string, includeAllocationRows bool) error {
	financial := map[string]any{}
	period := []any{start, end}
	for _, query := range []struct {
		key, sql string
		args     []any
	}{
		{"receiptsMinor", "SELECT COALESCE(SUM(amount_minor),0) FROM payments WHERE " + periodCreated, period},
		{"refundsMinor", "SELECT COALESCE(SUM(amount_minor),0) FROM refunds WHERE " + reportRefundPeriod, period},
		{"chargesMinor", "SELECT COALESCE(SUM(amount_minor),0) FROM charges WHERE " + periodCreated, period},
		{"allocationsMinor", "SELECT COALESCE(SUM(amount_minor),0) FROM payment_allocations WHERE " + periodCreated, period},
		{"netAllocatedMinor", "SELECT COALESCE(SUM(amount_minor),0) FROM payment_allocations", nil},
		{"outstandingMinor", core.ChargeOutstandingSQL, nil},
		{"unallocatedMinor", core.UnallocatedCreditSQL, nil},
		{"accountBalanceMinor", "SELECT COALESCE((SELECT SUM(amount_minor) FROM charges),0)-COALESCE((SELECT SUM(amount_minor) FROM payments),0)+COALESCE((SELECT SUM(amount_minor) FROM refunds WHERE status='executed'),0)", nil},
	} {
		var value int64
		if err := tx.QueryRowContext(ctx, query.sql, query.args...).Scan(&value); err != nil {
			return err
		}
		financial[query.key] = value
	}
	financial["netMinor"] = financial["receiptsMinor"].(int64) - financial["refundsMinor"].(int64)
	byMethod, err := rows(ctx, tx, "SELECT method,COUNT(*) AS count,SUM(amount_minor) AS total_minor FROM payments WHERE "+periodCreated+" GROUP BY method ORDER BY method", start, end)
	if err != nil {
		return err
	}
	financial["receiptsByMethod"] = byMethod
	if includeAllocationRows {
		allocations, err := rows(ctx, tx, "SELECT * FROM payment_allocations WHERE "+periodCreated+" ORDER BY rowid", start, end)
		if err != nil {
			return err
		}
		financial["allocations"] = allocations
	}
	out["financial"] = financial
	for _, key := range []string{"receiptsMinor", "refundsMinor", "chargesMinor", "outstandingMinor", "netMinor"} {
		out[key] = financial[key]
	}
	return nil
}
