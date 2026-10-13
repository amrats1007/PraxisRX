package identity

import (
	"context"
	"database/sql"
	"errors"
)

type Queryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

var ErrIdentityCycle = errors.New("patient identity has no canonical root")

// CanonicalPatient follows references with UNION's deduplication, so corrupted
// cycles terminate without a depth limit or silently selecting a source.
func CanonicalPatient(ctx context.Context, q Queryer, id string) (string, error) {
	var count int
	var root sql.NullString
	err := q.QueryRowContext(ctx, `WITH RECURSIVE chain(id,canonical_id) AS (
 SELECT id,canonical_id FROM patients WHERE id=? UNION SELECT p.id,p.canonical_id FROM patients p JOIN chain c ON p.id=c.canonical_id
 ) SELECT COUNT(*),(SELECT id FROM chain WHERE canonical_id IS NULL LIMIT 1) FROM chain`, id).Scan(&count, &root)
	if err != nil {
		return "", err
	}
	if count == 0 {
		return "", sql.ErrNoRows
	}
	if !root.Valid {
		return "", ErrIdentityCycle
	}
	return root.String, nil
}
