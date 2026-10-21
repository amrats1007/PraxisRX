package operations

import (
	"context"
	"strings"
)

// Read room history only for the returned visit page. Keep every entry/exit
// paired, including an open session, without returning staff identities.
func addVisitRoomSessions(ctx context.Context, q queryer, visits []map[string]any) error {
	if len(visits) == 0 {
		return nil
	}
	byID := make(map[string]map[string]any, len(visits))
	ids := make([]any, 0, len(visits))
	for _, visit := range visits {
		id := visit["id"].(string)
		byID[id] = visit
		ids = append(ids, id)
		visit["roomSessions"] = []map[string]any{}
	}
	placeholders := strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")
	sessions, err := rows(ctx, q, `SELECT visit_id,entered_at,exited_at FROM room_sessions WHERE visit_id IN (`+placeholders+`) ORDER BY julianday(entered_at),id`, ids...)
	if err != nil {
		return err
	}
	for _, session := range sessions {
		visit := byID[session["visitId"].(string)]
		delete(session, "visitId")
		visit["roomSessions"] = append(visit["roomSessions"].([]map[string]any), session)
	}
	return nil
}
