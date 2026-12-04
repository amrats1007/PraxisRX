package store

import (
	"context"
	"database/sql"
	_ "embed"
	"fmt"
	"github.com/misktech/praxisrx/internal/localstorage"
	_ "modernc.org/sqlite"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// SchemaVersion is the executable's current persisted schema contract.
const SchemaVersion = 1

//go:embed schema.sql
var Schema string

func Open(ctx context.Context, path string) (*sql.DB, error) {
	if err := localstorage.Validate(path); err != nil {
		return nil, err
	}
	var err error
	path, err = filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	if err = checkSchemaCompatibility(ctx, path); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", databaseURI(path, url.Values{"_pragma": {"foreign_keys(1)", "busy_timeout(5000)", "synchronous(FULL)", "wal_autocheckpoint(1000)"}}))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(8)
	// Keep the bounded pool warm after bursts; opening SQLite connections also
	// rebuilds their schema/page caches. The default idle limit of two churned
	// hundreds of connections during ten-client clinic traffic.
	db.SetMaxIdleConns(8)
	fail := func(err error) (*sql.DB, error) { db.Close(); return nil, err }
	var version string
	if err = db.QueryRowContext(ctx, "SELECT sqlite_version()").Scan(&version); err != nil {
		return fail(err)
	}
	p := strings.Split(version, ".")
	if len(p) < 3 {
		return fail(fmt.Errorf("unsupported SQLite runtime"))
	}
	major, _ := strconv.Atoi(p[0])
	minor, _ := strconv.Atoi(p[1])
	patch, _ := strconv.Atoi(p[2])
	if major < 3 || (major == 3 && (minor < 51 || (minor == 51 && patch < 3))) {
		return fail(fmt.Errorf("SQLite runtime %s lacks required WAL fix", version))
	}
	if _, err = db.ExecContext(ctx, "PRAGMA journal_mode=WAL"); err != nil {
		return fail(err)
	}
	var migrated int
	err = db.QueryRowContext(ctx, "SELECT MAX(version) FROM schema_version").Scan(&migrated)
	if err == nil && migrated > SchemaVersion {
		return fail(fmt.Errorf("database schema is newer than executable"))
	}
	if err = backupBeforeMeasurementCatalog(ctx, db, path); err != nil {
		return fail(err)
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return fail(err)
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, Schema); err != nil {
		return fail(err)
	}
	if err = applySetupAdministrator(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyUserEmail(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyUserPreferences(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyPatientBirthProvenance(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyPatientNationalID(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyTemplateRevisions(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyRefundVisitScope(ctx, tx); err != nil {
		return fail(err)
	}
	numbered, err := applyPatientNumbers(ctx, tx)
	if err != nil {
		return fail(err)
	}
	if err = applyReceptionSchema(ctx, tx, numbered); err != nil {
		return fail(err)
	}
	if err = applyPatientSearchIndex(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyPermissionSplit(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyApplicationAccessUpgrade(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyRegistrationPolicySplit(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyGuardianMessagesGrant(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyGuardianRegistrationClaims(ctx, tx); err != nil {
		return fail(err)
	}
	if err = retireConversationStatus(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyMessageReadIndexes(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyHistorySettingsAccessUpgrade(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyClinicalTabsAccessUpgrade(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyTreatmentPlansAccessUpgrade(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyClinicCollectionIDs(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applySystemMeasurementCatalog(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyTaskRetirement(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyClinicalDirectSave(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyWorkday(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyNotificationUnread(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyConversationRetirement(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyInventoryRetirement(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyManualCloseRetirement(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyChildRequestRetirement(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyVaccinationRecommendationRetirement(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyPolicyTitleRename(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyBookingCapacityMerge(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyClinicianRoleRetirement(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyManagementRoleSchema(ctx, tx); err != nil {
		return fail(err)
	}
	if err = applyJSONWriteGuards(ctx, tx); err != nil {
		return fail(err)
	}
	if _, err = tx.ExecContext(ctx, "INSERT OR IGNORE INTO schema_version(version,applied_at) VALUES(1,strftime('%Y-%m-%dT%H:%M:%fZ','now'))"); err != nil {
		return fail(err)
	}
	if err = tx.Commit(); err != nil {
		return fail(err)
	}
	return db, nil
}
