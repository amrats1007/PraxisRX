package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
)

type taskRule struct {
	RecordKind string   `json:"recordKind"`
	TaskKind   string   `json:"taskKind"`
	Title      string   `json:"title"`
	Enabled    bool     `json:"enabled"`
	BodyFields []string `json:"bodyFields,omitempty"`
}

var taskFields = map[string]bool{"instructions": true, "productId": true, "quantity": true, "doseAmount": true, "doseUnit": true, "discrepancyReason": true, "targetDate": true, "targetAt": true, "timeframe": true, "type": true, "site": true, "route": true, "procedure": true}

// EmitPostTasks runs inside an existing command transaction, only after actual
// room exit. It is shared by operations exit and later clinical signatures.
func EmitPostTasks(ctx context.Context, tx *sql.Tx, e *core.Engine, a core.Actor, visit string, includeDraft bool) error {
	if visit == "" {
		return nil
	}
	var patient string
	var exited int
	err := tx.QueryRowContext(ctx, "SELECT patient_id,(SELECT COUNT(*) FROM room_sessions WHERE visit_id=visits.id AND exited_at IS NOT NULL) FROM visits WHERE id=?", visit).Scan(&patient, &exited)
	if err != nil {
		return err
	}
	if exited == 0 {
		return nil
	}
	var raw string
	rules := []taskRule{}
	err = tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='taskRules'").Scan(&raw)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if raw != "" && json.Unmarshal([]byte(raw), &rules) != nil {
		return core.E("invalid_task_rules", 409)
	}
	status := "r.status='signed'"
	if includeDraft {
		status = "r.status IN ('draft','signed')"
	}
	records, err := rows(ctx, tx, "SELECT r.id,r.kind,r.body,r.status FROM records r WHERE r.visit_id=? AND "+status+" AND NOT EXISTS(SELECT 1 FROM records child WHERE child.source_id=r.id AND child.status='signed')", visit)
	if err != nil {
		return err
	}
	for _, record := range records {
		body, ok := record["body"].(map[string]any)
		if !ok {
			return core.E("invalid_record_body", 409)
		}
		recordID := record["id"].(string)
		if record["kind"] == "followup" && record["status"] == "signed" {
			if err = emitFollowupCoordination(ctx, tx, e, a, patient, visit, recordID, body); err != nil {
				return err
			}
		}
		insert := func(kind, title string, details map[string]any) error {
			// Signed follow-up coordination owns this kind, including explicit/rule duplicates. Draft follow-ups never become bookable.
			if record["kind"] == "followup" && kind == "followup" {
				return nil
			}
			if !required(kind) || !required(title) {
				return core.E("invalid_post_task", 409)
			}
			var alreadyDone int
			err := tx.QueryRowContext(ctx, "WITH RECURSIVE ancestors(id) AS(SELECT source_id FROM records WHERE id=? UNION SELECT r.source_id FROM records r JOIN ancestors a ON r.id=a.id WHERE r.source_id IS NOT NULL) SELECT COUNT(*) FROM tasks WHERE record_id IN(SELECT id FROM ancestors) AND kind=? AND status='completed'", recordID, kind).Scan(&alreadyDone)
			if err != nil {
				return err
			}
			if alreadyDone > 0 {
				return nil
			}
			id := core.ID()
			result, err := tx.ExecContext(ctx, "INSERT OR IGNORE INTO tasks(id,patient_id,visit_id,record_id,title,kind,body,created_at) VALUES(?,?,?,?,?,?,?,?)", id, patient, visit, recordID, title, kind, core.JSON(details), core.Time(e.Now()))
			if err != nil {
				return err
			}
			changed, err := result.RowsAffected()
			if err != nil {
				return err
			}
			if changed == 1 {
				_, err = tx.ExecContext(ctx, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)", core.ID(), a.ID, "task.create", id, core.Time(e.Now()))
			}
			return err
		}
		if value, has := body["postTask"]; has {
			explicit, ok := value.(map[string]any)
			if !ok {
				return core.E("invalid_post_task", 409)
			}
			kind, _ := explicit["kind"].(string)
			title, _ := explicit["title"].(string)
			if err = insert(kind, title, explicit); err != nil {
				return err
			}
		}
		for _, rule := range rules {
			if !rule.Enabled || record["kind"] != rule.RecordKind {
				continue
			}
			projection := map[string]any{}
			for field := range taskFields {
				if value, present := body[field]; present {
					projection[field] = value
				}
			}
			requiresSigned := false
			for _, field := range rule.BodyFields {
				if field == "medicines" || field == "tests" {
					requiresSigned = true
				} else if !taskFields[field] {
					return core.E("task_projection_not_allowed", 409)
				}
				if value, present := body[field]; present {
					projection[field] = value
				}
			}
			if requiresSigned && record["status"] != "signed" {
				continue
			}
			if err = insert(rule.TaskKind, rule.Title, projection); err != nil {
				return err
			}
		}
	}
	return nil
}
func cancelSourceTasks(ctx context.Context, tx *sql.Tx, e *core.Engine, a core.Actor, record, reason string) error {
	tasks, err := rows(ctx, tx, "WITH RECURSIVE ancestors(id) AS(SELECT source_id FROM records WHERE id=? UNION SELECT r.source_id FROM records r JOIN ancestors a ON r.id=a.id WHERE r.source_id IS NOT NULL) SELECT id FROM tasks WHERE record_id IN(SELECT id FROM ancestors) AND status='pending' AND (kind NOT IN ('followup','followup_review') OR EXISTS(SELECT 1 FROM records WHERE id=? AND status='signed'))", record, record)
	if err != nil {
		return err
	}
	for _, task := range tasks {
		id := task["id"].(string)
		if err = New(e).cancelFollowupHistoryTx(core.WithActor(ctx, a), tx, id, record, reason); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE tasks SET status='cancelled',reason=?,completed_by=?,completed_at=?,version=version+1 WHERE id=?", reason, a.ID, core.Time(e.Now()), id); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)", core.ID(), a.ID, "task.cancel", id, core.Time(e.Now())); err != nil {
			return err
		}
	}
	return nil
}
