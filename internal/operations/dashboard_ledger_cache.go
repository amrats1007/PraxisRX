package operations

import (
	"context"
	"database/sql"
	"sync"

	"github.com/misktech/praxisrx/internal/core"
)

// dashboardLedger holds the clinic-wide balances shown on the dashboard. They
// aggregate the whole ledger history, so they are recomputed only when the
// outbox advances: every ledger and patient-merge write commits an outbox row
// in the same transaction.
type dashboardLedger struct {
	Outstanding, ChargeOutstanding, UnallocatedCredit int64
}

type dashboardLedgerCache struct {
	mu    sync.Mutex
	seq   int64
	valid bool
	value dashboardLedger
}

func (s *Service) dashboardLedger(ctx context.Context) (dashboardLedger, error) {
	// One read snapshot: the watermark and the balances describe the same commit.
	tx, err := s.e.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return dashboardLedger{}, err
	}
	defer tx.Rollback()
	var seq int64
	if err = tx.QueryRowContext(ctx, "SELECT COALESCE(MAX(seq),0) FROM outbox").Scan(&seq); err != nil {
		return dashboardLedger{}, err
	}
	cache := &s.ledgerCache
	cache.mu.Lock()
	if cache.valid && cache.seq == seq {
		value := cache.value
		cache.mu.Unlock()
		return value, nil
	}
	cache.mu.Unlock()
	var value dashboardLedger
	for _, item := range []struct {
		sql string
		out *int64
	}{{dashboardOutstandingSQL, &value.Outstanding}, {core.ChargeOutstandingSQL, &value.ChargeOutstanding}, {core.UnallocatedCreditSQL, &value.UnallocatedCredit}} {
		if err = tx.QueryRowContext(ctx, item.sql).Scan(item.out); err != nil {
			return dashboardLedger{}, err
		}
	}
	cache.mu.Lock()
	// Never replace a newer snapshot with an older one computed concurrently.
	if !cache.valid || seq >= cache.seq {
		cache.seq, cache.value, cache.valid = seq, value, true
	}
	cache.mu.Unlock()
	return value, nil
}
