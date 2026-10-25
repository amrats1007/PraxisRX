package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"sync"
)

// Application state freezes business writes, not reads or use of saved catalogs.
// Permission names remain exact grants; entering an application is not editing it.
type Application struct {
	ID     string `json:"id"`
	NameAr string `json:"nameAr"`
	NameEn string `json:"nameEn"`
	Edit   string `json:"-"`
	Delete string `json:"-"`
}

func Applications() []Application {
	settings := func(id, ar, en string) Application {
		return Application{id, ar, en, "settings.manage", "settings.delete"}
	}
	return []Application{
		settings("clinic", "هوية العيادة", "Clinic identity"),
		settings("hours", "ساعات العمل", "Working hours"),
		settings("visit-types", "أنواع الزيارات والأسعار", "Visit types and fees"),
		settings("registration-sources", "مصادر التسجيل والحجز", "Registration and booking sources"),
		settings("daily-capacity", "سعة الحجز اليومية", "Daily capacity"),
		settings("portal-capacity", "حجز بوابة العائلة", "Family portal booking"),
		{"team", "فريق العيادة", "Clinic team", "users.manage", "users.delete"},
		{"administrators", "حسابات الإدارة", "Administrator accounts", "users.manage", "users.delete"},
		{"roles", "إدارة الأدوار", "Access roles", "users.manage", "users.delete"},
		settings("security", "أمان الجلسات والوصول", "Session and access security"),
		{"system-health", "حالة النظام والتخزين", "System and storage health", "settings.manage", ""},
		settings("notifications", "الإشعارات", "Notifications"),
		settings("vitals", "الشكوى والقياسات والعلامات الحيوية", "Complaint, measurements and vital signs"),
		settings("growth-standards", "مراجع ومعايير النمو", "Growth references and standards"),
		settings("medications", "دليل الأدوية", "Medication catalog"),
		settings("examination", "الفحص الطبى", "Medical examination"),
		settings("medical-history", "التاريخ المرضى", "Medical history"),
		settings("allergy-conditions", "الحساسية والأمراض المزمنة", "Allergies & chronic conditions"),
		settings("vaccinations", "التطعيمات", "Vaccinations"),
		settings("diagnoses", "دليل التشخيصات", "Diagnosis catalog"),
		settings("allergens", "مسببات الحساسية", "Allergen catalog"),
		settings("investigations", "الفحوص والتحاليل", "Investigation catalog"),
		settings("policies", "سياسات العيادة", "Clinic policies"),
		settings("payment-channels", "قنوات الدفع", "Payment channels"),
		{"payments", "المدفوعات", "Payments", "payments.record|payments.verify", "payments.delete"},
		{"charges", "الرسوم والأرصدة", "Charges and balances", "payments.record", "payments.delete"},
		{"refunds", "الاسترداد", "Refunds", "refunds.approve|refunds.execute", "refunds.delete"},
		settings("refund-policy", "قواعد اعتماد الاسترداد", "Refund approval rules"),
		{"products", "المنتجات", "Products", "stock.manage", "stock.delete"},
		{"stock-receipts", "التوريدات والدفعات", "Stock receipts and batches", "stock.manage", "stock.delete"},
		{"containers", "العبوات والعزل", "Containers and quarantine", "stock.manage", "stock.delete"},
		{"stock-reconciliation", "الجرد والتسويات", "Counts and reconciliation", "stock.manage", "stock.delete"},
		{"stock-movements", "الهالك وحركة المخزون", "Waste and movements", "stock.manage", "stock.delete"},
		settings("expiry-alerts", "تنبيهات الصلاحية", "Expiry alerts"),
		{"print-templates", "قوالب الطباعة", "Print templates", "printing.manage", "printing.delete"},
		{"backups-local", "النسخ الاحتياطي المحلي", "Local backups", "backup.manage", "backup.delete"},
		{"backups-cloud", "النسخ الاحتياطي السحابي", "Cloud backups", "backup.manage", "backup.delete"},
		{"recovery-package", "حزمة الاسترداد", "Recovery package", "backup.manage", "backup.delete"},
		{"patients", "المرضى", "Patients", "patients.register", "patients.delete"},
		{"guardians", "أولياء الأمر", "Guardians", "guardians.manage", "guardians.delete"},
		{"appointments", "المواعيد", "Appointments", "appointments.manage", "appointments.delete"},
		{"visits", "الزيارات والانتظار", "Visits and queue", "visits.manage|queue.manage", "visits.delete"},
		{"intake", "قياسات الاستقبال", "Intake measurements", "visits.intake|clinical.write", "visits.intake.delete|clinical.delete"},
		{"clinical", "السجلات السريرية", "Clinical records", "clinical.write", "clinical.delete"},
		{"results", "نتائج الفحوص", "Test results", "results.capture|clinical.write", "results.delete"},
		{"chat", "المحادثات", "Conversations", "chat.create", "chat.delete"},
		{"attachments", "المرفقات", "Attachments", "attachments.upload", "attachments.delete"},
		{"documents", "مستندات السجل", "Record documents", "records.print", "documents.delete"},
	}
}

func ApplicationByID(id string) (Application, bool) {
	for _, app := range Applications() {
		if app.ID == id {
			return app, true
		}
	}
	return Application{}, false
}

func ApplicationPermissions() []string {
	out := []string{"patients.delete", "results.delete", "stock.delete", "payments.delete", "refunds.delete", "printing.delete", "backup.delete", "chat.delete", "attachments.delete", "documents.delete"}
	for _, app := range Applications() {
		out = append(out, "applications."+app.ID+".open")
	}
	return out
}

// This expansion is migration/preset-only. Runtime checks never expand grants.
func UpgradeApplicationPermissions(previous []string) []string {
	out := append([]string{}, previous...)
	seen := map[string]bool{}
	for _, p := range previous {
		seen[p] = true
	}
	if seen["*"] {
		return out
	}
	add := func(p string) {
		if !seen[p] {
			seen[p] = true
			out = append(out, p)
		}
	}
	// No new hard-delete operation is introduced. New deletion authorities are
	// seeded only for existing full access administrators, never from a domain's
	// edit grant alone. Existing independently assigned grants remain exact.
	fullAdministrator := seen["users.manage"] && seen["users.create"] && seen["users.delete"] && seen["settings.manage"] && seen["settings.create"] && seen["settings.delete"]
	for _, pair := range [][2]string{{"patients.merge", "patients.delete"}, {"results.capture", "results.delete"}, {"stock.manage", "stock.delete"}, {"payments.record", "payments.delete"}, {"refunds.execute", "refunds.delete"}, {"printing.manage", "printing.delete"}, {"backup.manage", "backup.delete"}, {"chat.create", "chat.delete"}, {"attachments.upload", "attachments.delete"}, {"records.print", "documents.delete"}} {
		if fullAdministrator && seen[pair[0]] {
			add(pair[1])
		}
	}
	a := Actor{Permissions: out}
	for _, app := range Applications() {
		if CanAny(a, app.Delete) {
			add("applications." + app.ID + ".open")
		}
	}
	return out
}

type ApplicationState struct {
	ID       string `json:"id"`
	NameAr   string `json:"nameAr"`
	NameEn   string `json:"nameEn"`
	Closed   bool   `json:"closed"`
	Version  int64  `json:"version"`
	CanClose bool   `json:"canClose"`
	CanOpen  bool   `json:"canOpen"`
}

func ApplicationRequirements(id string, opening bool) (PermissionRequirements, error) {
	app, ok := ApplicationByID(id)
	if !ok {
		return nil, E("not_found", 404)
	}
	if opening {
		return PermissionRequirements{"applications." + id + ".open", app.Delete}, nil
	}
	return PermissionRequirements{app.Edit}, nil
}

func (e *Engine) ApplicationStates(ctx context.Context, a Actor) ([]ApplicationState, error) {
	rows, err := e.DB.QueryContext(ctx, "SELECT application_id,closed,version FROM application_access")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	stored := map[string]ApplicationState{}
	for rows.Next() {
		var v ApplicationState
		if err = rows.Scan(&v.ID, &v.Closed, &v.Version); err != nil {
			return nil, err
		}
		stored[v.ID] = v
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	out := []ApplicationState{}
	for _, app := range Applications() {
		v := stored[app.ID]
		v.ID = app.ID
		v.NameAr = app.NameAr
		v.NameEn = app.NameEn
		v.CanClose = a.Portal == "staff" && CanAny(a, app.Edit)
		v.CanOpen = a.Portal == "staff" && a.Can("applications."+app.ID+".open") && CanAny(a, app.Delete)
		if a.ApplicationLevels != nil {
			v.CanClose = a.Portal == "staff" && RequireApplicationLevel(a, app.ID, 3) == nil
			v.CanOpen = a.Portal == "staff" && RequireApplicationLevel(a, app.ID, 4) == nil
		}
		out = append(out, v)
	}
	return out, nil
}

func (e *Engine) SetApplicationClosed(ctx context.Context, a Actor, key, id string, version int64, closed bool) (ApplicationState, error) {
	app, ok := ApplicationByID(id)
	if !ok {
		return ApplicationState{}, E("not_found", 404)
	}
	action := "application.open"
	if closed {
		action = "application.close"
	}
	result, err := e.Command(ctx, a, key, action, id, map[string]any{"version": version}, func(tx *sql.Tx) (any, error) {
		var oldVersion int64
		err := tx.QueryRowContext(ctx, "SELECT version FROM application_access WHERE application_id=?", id).Scan(&oldVersion)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		if version != oldVersion {
			return nil, E("conflict", 409)
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(application_id) DO UPDATE SET closed=excluded.closed,version=excluded.version,updated_by=excluded.updated_by,updated_at=excluded.updated_at`, id, closed, version+1, a.ID, Time(e.Now()))
		state := ApplicationState{ID: id, NameAr: app.NameAr, NameEn: app.NameEn, Closed: closed, Version: version + 1, CanClose: CanAny(a, app.Edit), CanOpen: a.Can("applications."+id+".open") && CanAny(a, app.Delete)}
		if a.ApplicationLevels != nil {
			state.CanClose = RequireApplicationLevel(a, id, 3) == nil
			state.CanOpen = RequireApplicationLevel(a, id, 4) == nil
		}
		return state, err
	})
	if err != nil {
		return ApplicationState{}, err
	}
	var state ApplicationState
	err = json.Unmarshal([]byte(JSON(result)), &state)
	return state, err
}

type applicationScopesKey struct{}

func WithApplicationScopes(ctx context.Context, resolve func(*sql.Tx) ([]string, error)) context.Context {
	return context.WithValue(ctx, applicationScopesKey{}, resolve)
}
func resolveApplicationScopes(ctx context.Context, tx *sql.Tx, a Actor, action, resource string, payload any) ([]string, error) {
	if resolve, ok := ctx.Value(applicationScopesKey{}).(func(*sql.Tx) ([]string, error)); ok {
		return resolve(tx)
	}
	return CommandApplications(ctx, tx, a, action, resource, payload)
}

func legacyApplicationScopes(ctx context.Context, a Actor, action, resource string, payload any) ([]string, error) {
	if action == "settings.update" {
		// A missing property in an old full-object save may have deleted a
		// sibling. Its original value is unavailable, so include every owner.
		switch resource {
		case "schedule":
			return []string{"hours", "visit-types", "daily-capacity", "portal-capacity"}, nil
		case "clinicalMasterData":
			return []string{"medications", "diagnoses", "allergens", "investigations", "examination", "medical-history", "allergy-conditions", "vaccinations"}, nil
		}
	}
	return CommandApplications(ctx, nil, a, action, resource, payload)
}

func checkApplicationScopes(ctx context.Context, tx *sql.Tx, ids []string) error {
	for _, id := range ids {
		if _, ok := catalogApplication(id); !ok {
			return E("invalid_application", 400)
		}
		var closed bool
		err := tx.QueryRowContext(ctx, "SELECT closed FROM application_access WHERE application_id=?", id).Scan(&closed)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if closed {
			return WithDetails(E("application_closed", 423), map[string]string{"applicationId": id})
		}
	}
	return nil
}

type applicationLeaseKey struct{}
type applicationLease struct {
	engine *Engine
	ids    map[string]bool
}

// BeginApplicationWork prevents closure racing with file/network effects that
// precede their command receipt. Nested backup work reuses its existing lease.
func (e *Engine) BeginApplicationWork(ctx context.Context, ids ...string) (context.Context, func(), error) {
	if lease, ok := ctx.Value(applicationLeaseKey{}).(*applicationLease); ok && lease.engine == e {
		covered := true
		for _, id := range ids {
			covered = covered && lease.ids[id]
		}
		if covered {
			return ctx, func() {}, nil
		}
		return ctx, nil, E("application_lease_conflict", 409)
	}
	ids = append([]string{}, ids...)
	sort.Strings(ids)
	locks := []*sync.RWMutex{}
	seen := map[string]bool{}
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		lock := e.applicationLock(id)
		lock.RLock()
		locks = append(locks, lock)
	}
	release := func() {
		for i := len(locks) - 1; i >= 0; i-- {
			locks[i].RUnlock()
		}
	}
	tx, err := e.DB.BeginTx(ctx, nil)
	if err != nil {
		release()
		return ctx, nil, err
	}
	err = checkApplicationScopes(ctx, tx, ids)
	tx.Rollback()
	if err != nil {
		release()
		return ctx, nil, err
	}
	lease := &applicationLease{e, map[string]bool{}}
	for _, id := range ids {
		lease.ids[id] = true
	}
	return context.WithValue(ctx, applicationLeaseKey{}, lease), release, nil
}

func (e *Engine) applicationLock(id string) *sync.RWMutex {
	e.applicationMu.Lock()
	defer e.applicationMu.Unlock()
	if e.applicationLocks == nil {
		e.applicationLocks = map[string]*sync.RWMutex{}
	}
	if e.applicationLocks[id] == nil {
		e.applicationLocks[id] = &sync.RWMutex{}
	}
	return e.applicationLocks[id]
}

func (e *Engine) commandApplicationBarrier(ctx context.Context, action, resource string) (func(), error) {
	lease, leased := ctx.Value(applicationLeaseKey{}).(*applicationLease)
	if strings.HasPrefix(action, "application.") {
		if leased && lease.engine == e {
			return nil, E("application_lease_conflict", 409)
		}
		lock := e.applicationLock(resource)
		lock.Lock()
		return lock.Unlock, nil
	}
	if leased && lease.engine == e {
		return func() {}, nil
	}
	// Ordinary business commands and closure serialize through Engine.mu. Only
	// external effects need a read lease spanning work outside that transaction.
	return func() {}, nil
}
