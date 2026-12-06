package store

import (
	"context"
	"database/sql"
)

// applyLegacyBaseline is migration 2. It is FROZEN: it reproduces, in their
// original order, every idempotent upgrade that executables before the
// migration ledger ran on each open while recording schema 1. Running it once
// converges any such database, whichever of these steps it had already seen,
// and builds a new database. Never add, remove or edit a step here: append a
// new migration instead. The individual steps guard themselves with schema
// checks and data_migrations keys, so a repeated step is a no-op.
//
// schema.sql (Schema) and reception_schema.sql belong to this frozen baseline
// as well: a new table, column or index is a new migration, not an edit there.
func applyLegacyBaseline(ctx context.Context, tx *sql.Tx) error {
	var err error
	if _, err = tx.ExecContext(ctx, Schema); err != nil {
		return err
	}
	if err = applySetupAdministrator(ctx, tx); err != nil {
		return err
	}
	if err = applyUserEmail(ctx, tx); err != nil {
		return err
	}
	if err = applyUserPreferences(ctx, tx); err != nil {
		return err
	}
	if err = applyPatientBirthProvenance(ctx, tx); err != nil {
		return err
	}
	if err = applyPatientNationalID(ctx, tx); err != nil {
		return err
	}
	if err = applyTemplateRevisions(ctx, tx); err != nil {
		return err
	}
	if err = applyRefundVisitScope(ctx, tx); err != nil {
		return err
	}
	numbered, err := applyPatientNumbers(ctx, tx)
	if err != nil {
		return err
	}
	if err = applyReceptionSchema(ctx, tx, numbered); err != nil {
		return err
	}
	if err = applyPatientSearchIndex(ctx, tx); err != nil {
		return err
	}
	if err = applyPermissionSplit(ctx, tx); err != nil {
		return err
	}
	if err = applyApplicationAccessUpgrade(ctx, tx); err != nil {
		return err
	}
	if err = applyRegistrationPolicySplit(ctx, tx); err != nil {
		return err
	}
	if err = applyGuardianMessagesGrant(ctx, tx); err != nil {
		return err
	}
	if err = applyGuardianRegistrationClaims(ctx, tx); err != nil {
		return err
	}
	if err = retireConversationStatus(ctx, tx); err != nil {
		return err
	}
	if err = applyMessageReadIndexes(ctx, tx); err != nil {
		return err
	}
	if err = applyHistorySettingsAccessUpgrade(ctx, tx); err != nil {
		return err
	}
	if err = applyClinicalTabsAccessUpgrade(ctx, tx); err != nil {
		return err
	}
	if err = applyTreatmentPlansAccessUpgrade(ctx, tx); err != nil {
		return err
	}
	if err = applyClinicCollectionIDs(ctx, tx); err != nil {
		return err
	}
	if err = applySystemMeasurementCatalog(ctx, tx); err != nil {
		return err
	}
	if err = applyTaskRetirement(ctx, tx); err != nil {
		return err
	}
	if err = applyClinicalDirectSave(ctx, tx); err != nil {
		return err
	}
	if err = applyWorkday(ctx, tx); err != nil {
		return err
	}
	if err = applyNotificationUnread(ctx, tx); err != nil {
		return err
	}
	if err = applyConversationRetirement(ctx, tx); err != nil {
		return err
	}
	if err = applyInventoryRetirement(ctx, tx); err != nil {
		return err
	}
	if err = applyManualCloseRetirement(ctx, tx); err != nil {
		return err
	}
	if err = applyChildRequestRetirement(ctx, tx); err != nil {
		return err
	}
	if err = applyVaccinationRecommendationRetirement(ctx, tx); err != nil {
		return err
	}
	if err = applyPolicyTitleRename(ctx, tx); err != nil {
		return err
	}
	if err = applyBookingCapacityMerge(ctx, tx); err != nil {
		return err
	}
	if err = applyClinicianRoleRetirement(ctx, tx); err != nil {
		return err
	}
	if err = applyManagementRoleSchema(ctx, tx); err != nil {
		return err
	}
	if err = applyJSONWriteGuards(ctx, tx); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "INSERT OR IGNORE INTO schema_version(version,applied_at) VALUES(1,strftime('%Y-%m-%dT%H:%M:%fZ','now'))"); err != nil {
		return err
	}
	return nil
}
