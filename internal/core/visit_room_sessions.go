package core

import (
	"context"
	"database/sql"
	"strings"
)

// AddVisitRoomSessions attaches chronologically paired room times for the
// returned visits. The response excludes room session and staff identifiers.
func AddVisitRoomSessions(ctx context.Context, q interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}, visits []map[string]any) error {
	if len(visits) == 0 {
		return nil
	}
	type roomSession struct {
		EnteredAt string  `json:"enteredAt"`
		ExitedAt  *string `json:"exitedAt"`
	}
	byID := make(map[string]map[string]any, len(visits))
	ids := make([]any, 0, len(visits))
	for _, visit := range visits {
		id := visit["id"].(string)
		byID[id] = visit
		ids = append(ids, id)
		visit["roomSessions"] = []roomSession{}
	}
	placeholders := strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")
	rows, err := q.QueryContext(ctx, `SELECT visit_id,entered_at,exited_at FROM room_sessions WHERE visit_id IN (`+placeholders+`) ORDER BY julianday(entered_at),id`, ids...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var session roomSession
		if err := rows.Scan(&id, &session.EnteredAt, &session.ExitedAt); err != nil {
			return err
		}
		visit := byID[id]
		visit["roomSessions"] = append(visit["roomSessions"].([]roomSession), session)
	}
	return rows.Err()
}
