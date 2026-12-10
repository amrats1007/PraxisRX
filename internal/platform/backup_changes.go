package platform

import (
	"context"
	"database/sql"
	"net/url"
	"path/filepath"
	"strings"
	"time"
)

// A scheduled snapshot is skipped only while the clinic database is provably
// unchanged since the previous published snapshot, and never for longer than
// unchangedSnapshotLimit. The limit also bounds the narrow window between a
// snapshot's integrity check and its own receipt commit, which data_version
// cannot separate from the receipt itself.
const unchangedSnapshotLimit = 6 * time.Hour

// changeWatch reads PRAGMA data_version on one dedicated connection. SQLite
// returns a different value on that connection after any other connection,
// in this process or another, commits a change to the database file.
type changeWatch struct {
	db   *sql.DB
	conn *sql.Conn
}

func openChangeWatch(ctx context.Context, source *sql.DB) (*changeWatch, error) {
	var file string
	if err := source.QueryRowContext(ctx, "SELECT file FROM pragma_database_list WHERE name='main'").Scan(&file); err != nil {
		return nil, err
	}
	if file == "" {
		// In-memory or temporary database: no shared file to observe.
		return nil, nil
	}
	normalized := filepath.ToSlash(file)
	if !strings.HasPrefix(normalized, "/") {
		normalized = "/" + normalized
	}
	uri := url.URL{Scheme: "file", Path: normalized, RawQuery: url.Values{"_pragma": {"query_only(1)", "busy_timeout(5000)"}}.Encode()}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	conn, err := db.Conn(ctx)
	if err != nil {
		db.Close()
		return nil, err
	}
	return &changeWatch{db: db, conn: conn}, nil
}

func (w *changeWatch) version(ctx context.Context) (int64, error) {
	var v int64
	err := w.conn.QueryRowContext(ctx, "PRAGMA data_version").Scan(&v)
	return v, err
}

func (w *changeWatch) close() {
	w.conn.Close()
	w.db.Close()
}

// currentVersion opens the watch on first use. Any failure drops the watch and
// the baseline, so the next scheduled run takes a full snapshot.
func (b *Backup) currentVersion(ctx context.Context) (int64, bool) {
	if b.watch == nil {
		w, err := openChangeWatch(ctx, b.e.DB)
		if err != nil || w == nil {
			return 0, false
		}
		b.watch = w
	}
	v, err := b.watch.version(ctx)
	if err != nil {
		b.watch.close()
		b.watch = nil
		b.baselineOK = false
		return 0, false
	}
	return v, true
}

// unchangedSinceLastSnapshot must be called with b.mu held.
func (b *Backup) unchangedSinceLastSnapshot(ctx context.Context) bool {
	if !b.baselineOK || len(b.catalog) == 0 {
		return false
	}
	newest := ""
	for _, m := range b.catalog {
		if m.CreatedAt > newest {
			newest = m.CreatedAt
		}
	}
	stamp, err := time.Parse(time.RFC3339Nano, newest)
	if err != nil || b.e.Now().Sub(stamp) >= unchangedSnapshotLimit {
		return false
	}
	v, ok := b.currentVersion(ctx)
	return ok && v == b.baseline
}

// retentionPlan returns the indexes of stamps to keep: every stamp within six
// hours, the newest of each clock hour within 48 hours, the newest of each of
// the 30 most recent days and the newest of each of the 12 most recent months.
func retentionPlan(stamps []time.Time, now time.Time) []bool {
	order := make([]int, len(stamps))
	for i := range order {
		order[i] = i
	}
	// Newest first; stable insertion keeps equal stamps in input order.
	for i := 1; i < len(order); i++ {
		for j := i; j > 0 && stamps[order[j]].After(stamps[order[j-1]]); j-- {
			order[j], order[j-1] = order[j-1], order[j]
		}
	}
	keep := make([]bool, len(stamps))
	hours, days, months := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, i := range order {
		stamp := stamps[i]
		age := now.Sub(stamp)
		hour, day, month := stamp.Format("2006-01-02T15"), stamp.Format("2006-01-02"), stamp.Format("2006-01")
		hourly := age <= 48*time.Hour && !hours[hour]
		daily := !days[day] && len(days) < 30
		monthly := !months[month] && len(months) < 12
		if hourly {
			hours[hour] = true
		}
		if daily {
			days[day] = true
		}
		if monthly {
			months[month] = true
		}
		keep[i] = age <= 6*time.Hour || hourly || daily || monthly
	}
	return keep
}
