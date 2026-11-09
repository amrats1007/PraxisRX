package app

import (
	"database/sql"
	"github.com/misktech/praxisrx/internal/platform"
	"runtime"
)

// Counters are sampled on the authorized health request, never on a new poller.
// Wait time and CPU time are cumulative, not instantaneous utilization.
func resourceHealth(db *sql.DB) map[string]any {
	var memory runtime.MemStats
	runtime.ReadMemStats(&memory)
	pool := db.Stats()
	return map[string]any{
		"heapAllocatedBytes":  memory.HeapAlloc,
		"heapReservedBytes":   memory.HeapSys,
		"goroutines":          runtime.NumGoroutine(),
		"gcCycles":            memory.NumGC,
		"gcPauseTotalSeconds": float64(memory.PauseTotalNs) / 1e9,
		"process":             platform.ProcessResources(),
		"databasePool": map[string]any{
			"maxOpen": pool.MaxOpenConnections, "open": pool.OpenConnections,
			"inUse": pool.InUse, "idle": pool.Idle,
			"waitCount": pool.WaitCount, "waitTotalSeconds": pool.WaitDuration.Seconds(),
		},
	}
}
