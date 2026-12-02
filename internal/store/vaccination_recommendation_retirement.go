package store

import (
	"context"
	"database/sql"
	"fmt"
)

const vaccinationRecommendationRetirementMigration = "vaccination-recommendations-retired-v1"

// Doctors no longer record a "next vaccination" recommendation: the next dose
// comes only from the clinic's vaccination schedule. Saved recommendations,
// including the older vaccine_plan kind, are permanently removed with their
// restrictions, print artifacts, attachments, command receipts and settings.
// The audit trail and outbox carry only generic metadata and stay intact.
func applyVaccinationRecommendationRetirement(ctx context.Context, tx *sql.Tx) error {
	var applied bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key=?)`, vaccinationRecommendationRetirementMigration).Scan(&applied); err != nil || applied {
		return err
	}
	if _, err := tx.ExecContext(ctx, `CREATE TEMP TABLE retired_vaccination_recommendations(id TEXT PRIMARY KEY);
INSERT INTO retired_vaccination_recommendations SELECT id FROM records WHERE kind IN ('vaccination_recommendation','vaccine_plan')`); err != nil {
		return err
	}
	defer tx.ExecContext(ctx, `DROP TABLE IF EXISTS temp.retired_vaccination_recommendations`)
	retired := `(SELECT id FROM retired_vaccination_recommendations)`
	// A file another document still uses (an external result or payment proof)
	// stays; it is only detached from the removed recommendation.
	if _, err := tx.ExecContext(ctx, `CREATE TEMP TABLE retired_vaccination_recommendation_files(id TEXT PRIMARY KEY,blob_key TEXT NOT NULL);
INSERT INTO retired_vaccination_recommendation_files SELECT a.id,a.blob_key FROM attachments a WHERE a.record_id IN `+retired+`
AND NOT EXISTS(SELECT 1 FROM external_result_files f WHERE f.attachment_id=a.id)
AND NOT EXISTS(SELECT 1 FROM payment_reports p WHERE p.proof_id=a.id)`); err != nil {
		return err
	}
	defer tx.ExecContext(ctx, `DROP TABLE IF EXISTS temp.retired_vaccination_recommendation_files`)
	files := `(SELECT id FROM retired_vaccination_recommendation_files)`
	// Never delete a deduplicated blob still used by another product document.
	if _, err := tx.ExecContext(ctx, `CREATE TEMP TABLE retired_vaccination_recommendation_blobs(blob_key TEXT PRIMARY KEY);
INSERT OR IGNORE INTO retired_vaccination_recommendation_blobs(blob_key)
SELECT blob_key FROM (SELECT blob_key FROM retired_vaccination_recommendation_files UNION SELECT blob_key FROM print_artifacts WHERE record_id IN `+retired+`) r
WHERE NOT EXISTS(SELECT 1 FROM attachments a WHERE a.blob_key=r.blob_key AND a.id NOT IN `+files+`)
AND NOT EXISTS(SELECT 1 FROM print_artifacts p WHERE p.blob_key=r.blob_key AND p.record_id NOT IN `+retired+`)
AND NOT EXISTS(SELECT 1 FROM public_assets p WHERE p.blob_key=r.blob_key)
AND NOT EXISTS(SELECT 1 FROM print_paper_assets p WHERE p.blob_key=r.blob_key)`); err != nil {
		return err
	}
	defer tx.ExecContext(ctx, `DROP TABLE IF EXISTS temp.retired_vaccination_recommendation_blobs`)
	var hasBlobs bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM retired_vaccination_recommendation_blobs)`).Scan(&hasBlobs); err != nil {
		return err
	}
	if hasBlobs {
		// The app consumes this durable queue after Vault is available.
		if _, err := tx.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS pending_blob_deletions(blob_key TEXT PRIMARY KEY);
INSERT OR IGNORE INTO pending_blob_deletions(blob_key) SELECT blob_key FROM retired_vaccination_recommendation_blobs`); err != nil {
			return err
		}
	}
	for _, statement := range []string{
		`DELETE FROM print_artifacts WHERE record_id IN ` + retired,
		`DELETE FROM attachments WHERE id IN ` + files,
		`UPDATE attachments SET record_id=NULL WHERE record_id IN ` + retired,
		`DELETE FROM record_restrictions WHERE record_id IN ` + retired,
		`UPDATE records SET source_id=NULL WHERE source_id IN ` + retired + ` AND id NOT IN ` + retired,
		`DELETE FROM records WHERE id IN ` + retired,
		// Idempotency receipts replay the saved clinical content; remove them.
		`CREATE TEMP TABLE retired_vaccination_recommendation_commands(actor_id TEXT NOT NULL,command_key TEXT NOT NULL,PRIMARY KEY(actor_id,command_key))`,
		`INSERT INTO retired_vaccination_recommendation_commands SELECT actor_id,command_key FROM commands
WHERE action='record.vaccination_recommendation'
OR (action='record.update' AND json_valid(response) AND json_extract(response,'$.kind') IN ('vaccination_recommendation','vaccine_plan'))`,
		`DELETE FROM command_permissions WHERE (actor_id,command_key) IN (SELECT actor_id,command_key FROM retired_vaccination_recommendation_commands)`,
		`DELETE FROM command_applications WHERE (actor_id,command_key) IN (SELECT actor_id,command_key FROM retired_vaccination_recommendation_commands)`,
		`DELETE FROM command_access WHERE (actor_id,command_key) IN (SELECT actor_id,command_key FROM retired_vaccination_recommendation_commands)`,
		`DELETE FROM commands WHERE (actor_id,command_key) IN (SELECT actor_id,command_key FROM retired_vaccination_recommendation_commands)`,
		`DROP TABLE temp.retired_vaccination_recommendation_commands`,
		// Retired events would otherwise reach the bell and live projections.
		`CREATE TEMP TABLE retired_vaccination_recommendation_events(id TEXT PRIMARY KEY)`,
		`INSERT INTO retired_vaccination_recommendation_events SELECT id FROM outbox WHERE action='record.vaccination_recommendation'`,
		`DELETE FROM notification_decisions WHERE event_id IN (SELECT id FROM retired_vaccination_recommendation_events)`,
		`DELETE FROM notification_reads WHERE event_id IN (SELECT id FROM retired_vaccination_recommendation_events)`,
		`DELETE FROM notification_unread WHERE event_id IN (SELECT id FROM retired_vaccination_recommendation_events)`,
		`DELETE FROM outbox WHERE id IN (SELECT id FROM retired_vaccination_recommendation_events)`,
		`DROP TABLE temp.retired_vaccination_recommendation_events`,
		`UPDATE commands SET response=json_remove(response,'$.next') WHERE action='record.vaccination_encounter' AND json_valid(response) AND json_type(response,'$.next') IS NOT NULL`,
		`UPDATE settings SET value=json_remove(value,'$.vaccinationRecommendationFields'),version=version+1
WHERE key='clinicalMasterData' AND json_valid(value) AND json_type(value,'$.vaccinationRecommendationFields') IS NOT NULL`,
		`UPDATE settings SET value=json_set(value,'$.rules',json((SELECT json_group_array(json(value)) FROM json_each(settings.value,'$.rules')
WHERE NOT (COALESCE(json_extract(value,'$.scope'),'')='event' AND COALESCE(json_extract(value,'$.target'),'')='record.vaccination_recommendation'))))
WHERE key='notifications' AND json_valid(value) AND EXISTS(SELECT 1 FROM json_each(settings.value,'$.rules')
WHERE json_extract(value,'$.scope')='event' AND json_extract(value,'$.target')='record.vaccination_recommendation')`,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return fmt.Errorf("retire vaccination recommendations: %w", err)
		}
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, vaccinationRecommendationRetirementMigration)
	return err
}
