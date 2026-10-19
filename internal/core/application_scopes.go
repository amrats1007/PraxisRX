package core

import (
	"context"
	"database/sql"
	"errors"
	"reflect"
	"sort"
	"strings"
)

// SettingsApplications classifies changed definitions, not the applications that
// read those definitions. Call it with the same canonical values used for CRUD
// authorization. A shared settings key must not couple otherwise separate apps.
func SettingsApplications(key string, previous, incoming any) []string {
	previous = DecodeJSON([]byte(JSON(previous)))
	incoming = DecodeJSON([]byte(JSON(incoming)))
	if reflect.DeepEqual(previous, incoming) {
		return nil
	}
	var fields map[string]string
	switch key {
	case "schedule":
		fields = map[string]string{"opens": "hours", "closes": "hours", "days": "hours", "weeklyHours": "hours", "visitTypes": "visit-types", "dailyLimits": "daily-capacity", "portalLimits": "portal-capacity"}
	case "clinicalMasterData":
		fields = map[string]string{"medications": "medications", "diagnoses": "diagnoses", "allergens": "allergens", "investigations": "investigations", "examinationFields": "examination", "medicalHistoryFields": "medical-history"}
	default:
		application := map[string]string{"clinic": "clinic", "vitals": "vitals", "security": "security", "taskRules": "task-rules", "refundPolicy": "refund-policy", "paymentChannels": "payment-channels", "stock": "expiry-alerts", "backup": "backups-local", "r2": "backups-cloud"}[key]
		if application == "" {
			return nil // Unknown keys are rejected by settings validation.
		}
		return []string{application}
	}
	old, oldOK := previous.(map[string]any)
	next, nextOK := incoming.(map[string]any)
	if previous == nil {
		old, oldOK = map[string]any{}, true
	}
	if incoming == nil {
		next, nextOK = map[string]any{}, true
	}
	changed := map[string]bool{}
	if !oldOK || !nextOK {
		for _, application := range fields {
			changed[application] = true
		}
		return applicationNames(changed)
	}
	keys := map[string]bool{}
	for field := range old {
		keys[field] = true
	}
	for field := range next {
		keys[field] = true
	}
	for field := range keys {
		before, beforePresent := old[field]
		after, afterPresent := next[field]
		if beforePresent == afterPresent && reflect.DeepEqual(before, after) {
			continue
		}
		if application := fields[field]; application != "" {
			changed[application] = true
		} else {
			// A future shared-key field must not silently bypass closure until it
			// has an explicit owner. Current strict validators reject such fields.
			for _, application := range fields {
				changed[application] = true
			}
		}
	}
	return applicationNames(changed)
}

// CommandApplications returns every business application a fresh command can
// mutate. It deliberately applies to guardian actors as well as staff. Audit,
// outbox, search indexes and operational history are intrinsic to their command;
// merely reading a patient, catalog or template does not make it a write scope.
// Persist the result with the command receipt: replay must use the original set.
func CommandApplications(ctx context.Context, tx *sql.Tx, actor Actor, action, resource string, payload any) ([]string, error) {
	p, _ := DecodeJSON([]byte(JSON(payload))).(map[string]any)
	// Reviewed merges wrap the input so the review token is part of the receipt.
	// Their binding decisions still determine which applications they mutate.
	if action == "patient.merge" {
		if input, ok := p["input"].(map[string]any); ok {
			p = input
		}
	}
	text := func(field string) string { value, _ := p[field].(string); return value }
	scopes := map[string]bool{}
	add := func(applications ...string) {
		for _, application := range applications {
			if application != "" {
				scopes[application] = true
			}
		}
	}
	exists := func(query string, args ...any) (bool, error) {
		if tx == nil {
			return true, nil // Conservative for callers without transaction state.
		}
		var found bool
		err := tx.QueryRowContext(ctx, query, args...).Scan(&found)
		return found, err
	}
	appointmentEffects := func(id string) error {
		funding, err := exists(`SELECT EXISTS(SELECT 1 FROM appointment_advances WHERE appointment_id=? AND state='held') OR EXISTS(SELECT 1 FROM appointment_transfer_reports WHERE appointment_id=? AND state='linked')`, id, id)
		if err != nil {
			return err
		}
		if funding {
			add("payments")
		}
		tasks, err := exists(`SELECT EXISTS(SELECT 1 FROM task_appointments WHERE appointment_id=? AND active=1)`, id)
		if tasks {
			add("tasks")
		}
		return err
	}
	vaccination := func() {
		add("clinical")
		if text("containerId") != "" {
			add("containers", "stock-movements")
		}
		// Invalid/unselected stock with an explicit reason creates a discrepancy.
		// With selected stock and a reason, usability can depend on Engine.Now;
		// conservatively retain both possible effects rather than using wall time.
		if text("containerId") == "" || text("discrepancyReason") != "" || action == "task.complete" && text("reason") != "" {
			add("stock-reconciliation")
		}
	}
	account := func(portal, role string) {
		if portal == "guardian" {
			add("guardians")
		} else if role == "admin" {
			add("administrators")
		} else {
			add("team")
		}
	}
	switch action {
	case "clinic.setup", "administrator.recover", "password.change", "policies.acknowledge", "reception.preferences":
		return nil, nil // Bootstrap, recovery and personal/session state remain usable.
	case "guardian.register", "profile.update":
		add("guardians")
	case "account.profile.update":
		account(actor.Portal, actor.WorkspaceRole)
	case "settings.update":
		var previous any
		if tx != nil {
			var raw string
			err := tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key=?", resource).Scan(&raw)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return nil, err
			}
			if err == nil {
				previous = DecodeJSON([]byte(raw))
			}
		}
		return SettingsApplications(resource, previous, p["value"]), nil
	case "branding.upload":
		if actor.ID != "installation" {
			add("clinic")
		}
	case "policy.version":
		add("policies")
	case "user.create":
		account(text("portal"), text("workspaceRole"))
	case "user.access", "credential.reissue":
		if tx == nil {
			add("team", "administrators", "guardians")
			break
		}
		var portal, role string
		if err := tx.QueryRowContext(ctx, "SELECT portal,COALESCE((SELECT workspace_role FROM staff_workspace_roles WHERE user_id=users.id),'') FROM users WHERE id=?", resource).Scan(&portal, &role); err != nil {
			return nil, applicationScopeError(err)
		}
		account(portal, role)
		if action == "user.access" {
			if nextRole, present := p["workspaceRole"]; present && nextRole != nil {
				account(portal, text("workspaceRole"))
			}
		}
	case "patient.create", "patient.update", "patient.guardian_demographics":
		add("patients")
	case "child.request":
		add("guardians")
	case "patient.merge":
		add("patients")
		for _, value := range applicationList(p["bindingResolutions"]) {
			if decision, ok := value.(map[string]any); ok && decision["action"] == "revoke" {
				add("guardians")
			}
		}
	case "binding.verify", "binding.revoke":
		add("guardians")
	case "appointment.book", "appointment.update":
		add("appointments")
		// A nil/absent complaint preserves existing private intake; an explicit
		// empty value clears it and therefore still targets the intake app.
		if complaint, present := p["chiefComplaint"]; present && complaint != nil {
			add("intake")
		}
	case "appointment.cancel":
		add("appointments")
		if err := appointmentEffects(resource); err != nil {
			return nil, err
		}
	case "appointment.restore":
		add("appointments")
		tasks, err := exists("SELECT EXISTS(SELECT 1 FROM task_appointments WHERE appointment_id=?)", resource)
		if err != nil {
			return nil, err
		}
		if tasks {
			add("tasks")
		}
	case "appointment.swap", "appointment.reorder", "appointment.no_show", "booking_request.approve", "booking_request.reject", "booking_request.cancel":
		add("appointments")
	case "booking_request.create":
		add("appointments")
		if text("chiefComplaint") != "" {
			add("intake")
		}
	case "task.book":
		add("tasks", "appointments")
	case "visit.arrive":
		add("visits", "appointments")
		intake := text("chiefComplaint") != "" || len(applicationMap(p["observations"])) > 0
		if !intake && text("appointmentId") != "" {
			var err error
			intake, err = exists(`SELECT EXISTS(SELECT 1 FROM appointment_intake WHERE appointment_id=? AND chief_complaint<>'') OR EXISTS(SELECT 1 FROM booking_requests WHERE appointment_id=? AND status='approved' AND chief_complaint<>'')`, text("appointmentId"), text("appointmentId"))
			if err != nil {
				return nil, err
			}
		}
		if intake {
			add("intake")
		}
	case "visit.restore":
		add("visits")
		if tx == nil {
			add("appointments", "tasks")
		} else {
			var appointment string
			if err := tx.QueryRowContext(ctx, "SELECT COALESCE(appointment_id,'') FROM visits WHERE id=?", resource).Scan(&appointment); err != nil {
				return nil, applicationScopeError(err)
			}
			if appointment != "" {
				add("appointments")
				tasks, err := exists("SELECT EXISTS(SELECT 1 FROM task_appointments WHERE appointment_id=?)", appointment)
				if err != nil {
					return nil, err
				}
				if tasks {
					add("tasks")
				}
			}
		}
	case "visit.cancel":
		add("visits")
		appointment := ""
		if tx != nil {
			if err := tx.QueryRowContext(ctx, "SELECT COALESCE(appointment_id,'') FROM visits WHERE id=?", resource).Scan(&appointment); err != nil {
				return nil, applicationScopeError(err)
			}
		} else {
			add("appointments", "payments", "tasks")
		}
		if appointment != "" {
			add("appointments")
			if err := appointmentEffects(appointment); err != nil {
				return nil, err
			}
		}
		tasks, err := exists("SELECT EXISTS(SELECT 1 FROM tasks WHERE visit_id=? AND status='pending')", resource)
		if err != nil {
			return nil, err
		}
		if tasks {
			add("tasks")
		}
	case "visit.observations":
		add("intake")
		entered, err := exists("SELECT EXISTS(SELECT 1 FROM room_sessions WHERE visit_id=?)", resource)
		if err != nil {
			return nil, err
		}
		if entered || len(applicationList(p["additionalRequired"])) > 0 {
			add("clinical")
		}
	case "visit.queue", "visit.room_entry", "visit.payment_choice", "visit.carry_forward":
		add("visits")
	case "visit.registration":
		add("visits")
		if text("visitType") != "" {
			changed, err := applicationRegistrationIntakeChanges(ctx, tx, resource, text("visitType"))
			if err != nil {
				return nil, err
			}
			if changed {
				add("intake")
			}
		}
	case "visit.room_exit":
		add("visits")
		if text("status") == "post_consultation" || text("status") == "" {
			effects, err := applicationPostTaskEffects(ctx, tx, resource, "", true, true, false)
			if err != nil {
				return nil, err
			}
			if effects {
				add("tasks")
			}
		}
	case "visit.finalize":
		add("clinical", "visits")
		exit, _ := p["exitRoom"].(bool)
		effects, err := applicationPostTaskEffects(ctx, tx, resource, "", false, exit, true)
		if err != nil {
			return nil, err
		}
		if effects {
			add("tasks")
		}
	case "record.sign":
		add("clinical")
		visit := ""
		if tx != nil {
			var kind string
			if err := tx.QueryRowContext(ctx, "SELECT COALESCE(visit_id,''),kind FROM records WHERE id=?", resource).Scan(&visit, &kind); err != nil {
				return nil, applicationScopeError(err)
			}
			if kind == "test_result" || kind == "external_test_result" {
				add("results")
			}
		}
		effects, err := applicationPostTaskEffects(ctx, tx, visit, resource, false, false, false)
		if err != nil {
			return nil, err
		}
		if effects {
			add("tasks")
		}
	case "record.revise_draft":
		add("clinical")
		// The replacement draft cancels pending non-followup tasks on its
		// source and ancestors, even before another clinical signature.
		tasks, err := exists(`WITH RECURSIVE ancestors(id) AS(SELECT id FROM records WHERE id=? UNION SELECT r.source_id FROM records r JOIN ancestors a ON r.id=a.id WHERE r.source_id IS NOT NULL) SELECT EXISTS(SELECT 1 FROM tasks WHERE record_id IN(SELECT id FROM ancestors) AND status='pending' AND kind NOT IN ('followup','followup_review'))`, resource)
		if err != nil {
			return nil, err
		}
		if tasks {
			add("tasks")
		}
	case "record.create", "record.amend", "record.vaccination_history", "record.vaccination_recommendation", "profile.create", "test.create", "test.update", "test.cancel", "chat.save_clinical":
		add("clinical")
	case "record.restrict":
		add("clinical")
		result, err := exists("SELECT EXISTS(SELECT 1 FROM records WHERE id=? AND kind IN ('test_result','external_test_result'))", resource)
		if err != nil {
			return nil, err
		}
		if result {
			add("results")
		}
	case "external.capture", "external.correct", "external.review", "test.result", "test.review":
		add("results", "clinical")
	case "test.attachment", "external.attachment":
		add("attachments", "results", "clinical")
	case "attachment.upload":
		add("attachments")
		if text("testOrderId") != "" || text("externalResultId") != "" {
			add("results", "clinical")
		} else if text("threadId") != "" {
			add("chat")
		}
	case "task.complete":
		add("tasks")
		if text("status") == "completed" {
			kind := "vaccine" // Conservative without transaction state.
			if tx != nil {
				if err := tx.QueryRowContext(ctx, "SELECT kind FROM tasks WHERE id=?", resource).Scan(&kind); err != nil {
					return nil, applicationScopeError(err)
				}
			}
			if kind == "vaccine" || kind == "vaccination" || kind == "administer_vaccine" {
				vaccination()
			}
		}
	case "vaccine.administer":
		vaccination()
	case "stock.product.create":
		add("products")
	case "stock.receive":
		add("stock-receipts", "containers", "stock-movements")
	case "stock.containers.open", "stock.containers.quarantine", "stock.containers.release", "stock.lots.quarantine", "stock.lots.release":
		add("containers", "stock-movements")
	case "stock.containers.waste":
		add("stock-movements", "containers")
	case "stock.containers.adjust", "stock.discrepancy.resolve":
		add("stock-reconciliation", "stock-movements", "containers")
	case "payment.cash", "payment.advance", "payment.allocate", "transfer.report", "transfer.verify", "transfer.reject", "register.open", "register.close":
		add("payments")
	case "charge.adjust":
		add("charges")
		allocated, err := exists("SELECT EXISTS(SELECT 1 FROM payment_allocations WHERE charge_id=?)", resource)
		if err != nil {
			return nil, err
		}
		if allocated {
			add("payments")
		}
	case "refund.request", "refund.visit.request", "refund.approve", "refund.reject":
		add("refunds")
	case "refund.execute":
		add("refunds", "payments")
	case "chat.create", "chat.message":
		add("chat")
	case "record.print":
		add("documents")
	case "print_template.create", "print_template.physical_test", "print_template.publish", "print_paper.upload":
		add("print-templates")
	case "backup.snapshot":
		add("backups-local")
	case "backup.r2.configure", "backup.r2.upload":
		add("backups-cloud")
	case "backup.recovery.initialize":
		add("recovery-package")
	default:
		// Preserve a safe owner for newly added actions in established domains.
		// Authentication and infrastructure actions intentionally have no owner.
		for prefix, applications := range map[string][]string{
			"patient.": {"patients"}, "binding.": {"guardians"}, "appointment.": {"appointments"}, "booking_request.": {"appointments"}, "visit.": {"visits"}, "record.": {"clinical"}, "profile.": {"clinical"}, "test.": {"clinical", "results"}, "external.": {"results", "clinical"}, "task.": {"tasks"}, "stock.": {"products", "stock-receipts", "containers", "stock-reconciliation", "stock-movements"}, "payment.": {"payments"}, "transfer.": {"payments"}, "register.": {"payments"}, "charge.": {"charges"}, "refund.": {"refunds"}, "chat.": {"chat"}, "attachment.": {"attachments"}, "print_": {"print-templates"},
			"backup.": {"backups-local", "backups-cloud", "recovery-package"}, "user.": {"team", "administrators", "guardians"}, "policy.": {"policies"}, "branding.": {"clinic"},
		} {
			if strings.HasPrefix(action, prefix) {
				add(applications...)
			}
		}
	}
	return applicationNames(scopes), nil
}

func applicationNames(scopes map[string]bool) []string {
	var applications []string
	for application, changed := range scopes {
		if changed {
			applications = append(applications, application)
		}
	}
	sort.Strings(applications)
	return applications
}

func applicationMap(value any) map[string]any {
	result, _ := value.(map[string]any)
	return result
}

func applicationList(value any) []any {
	result, _ := value.([]any)
	return result
}

func applicationScopeError(err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return E("not_found", 404)
	}
	return err
}

// Registration can change a visit's captured requirements when its type changes.
// This reads the relevant definitions without making either catalog a write scope.
func applicationRegistrationIntakeChanges(ctx context.Context, tx *sql.Tx, visit, nextType string) (bool, error) {
	if tx == nil {
		return true, nil
	}
	var oldType, previous string
	if err := tx.QueryRowContext(ctx, "SELECT visit_type,requirements FROM visits WHERE id=?", visit).Scan(&oldType, &previous); err != nil {
		return false, applicationScopeError(err)
	}
	if oldType == nextType {
		return false, nil
	}
	settings := map[string]map[string]any{}
	for _, key := range []string{"vitals", "schedule"} {
		var raw string
		if err := tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key=?", key).Scan(&raw); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return true, nil // Fresh validation will report missing configuration.
			}
			return false, err
		}
		settings[key] = applicationMap(DecodeJSON([]byte(raw)))
	}
	next := []any{}
	seen := map[string]bool{}
	add := func(value any) {
		if key, ok := value.(string); ok && key != "" && !seen[key] {
			next = append(next, key)
			seen[key] = true
		}
	}
	for _, value := range applicationList(settings["vitals"]["fields"]) {
		field := applicationMap(value)
		if field["required"] == true {
			add(field["key"])
		}
	}
	for _, value := range applicationList(settings["schedule"]["visitTypes"]) {
		kind := applicationMap(value)
		if kind["id"] == nextType {
			for _, required := range applicationList(kind["requiredFields"]) {
				add(required)
			}
		}
	}
	return !reflect.DeepEqual(DecodeJSON([]byte(previous)), next), nil
}

// A clinical signature or room exit may emit tasks or cancel an ancestor's
// pending tasks. Reading taskRules alone is not a mutation of the rules app.
func applicationPostTaskEffects(ctx context.Context, tx *sql.Tx, visit, signingRecord string, includeDraft, forceExited, finalize bool) (bool, error) {
	if tx == nil {
		return true, nil
	}
	if signingRecord != "" {
		var pending bool
		if err := tx.QueryRowContext(ctx, `WITH RECURSIVE ancestors(id) AS(SELECT source_id FROM records WHERE id=? UNION SELECT r.source_id FROM records r JOIN ancestors a ON r.id=a.id WHERE r.source_id IS NOT NULL) SELECT EXISTS(SELECT 1 FROM tasks WHERE record_id IN(SELECT id FROM ancestors) AND status='pending')`, signingRecord).Scan(&pending); err != nil {
			return false, err
		}
		if pending {
			return true, nil
		}
	}
	if finalize {
		var pending bool
		if err := tx.QueryRowContext(ctx, `WITH RECURSIVE ancestors(id) AS(SELECT source_id FROM records WHERE visit_id=? AND status='draft' AND kind NOT IN ('test_result','external_test_result') UNION SELECT r.source_id FROM records r JOIN ancestors a ON r.id=a.id WHERE r.source_id IS NOT NULL) SELECT EXISTS(SELECT 1 FROM tasks WHERE record_id IN(SELECT id FROM ancestors) AND status='pending')`, visit).Scan(&pending); err != nil {
			return false, err
		}
		if pending {
			return true, nil
		}
	}
	if visit == "" {
		return false, nil
	}
	if !forceExited {
		var exited bool
		if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM room_sessions WHERE visit_id=? AND exited_at IS NOT NULL)", visit).Scan(&exited); err != nil {
			return false, err
		}
		if !exited {
			return false, nil
		}
	}
	var raw string
	err := tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='taskRules'").Scan(&raw)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return false, err
	}
	rules := applicationList(DecodeJSON([]byte(raw)))
	rows, err := tx.QueryContext(ctx, "SELECT id,kind,body,status FROM records r WHERE visit_id=? AND status IN ('draft','signed') AND NOT EXISTS(SELECT 1 FROM records child WHERE child.source_id=r.id AND child.status='signed')", visit)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	for rows.Next() {
		var id, kind, body, status string
		if err := rows.Scan(&id, &kind, &body, &status); err != nil {
			return false, err
		}
		signed := status == "signed" || id == signingRecord || finalize && kind != "test_result" && kind != "external_test_result"
		if !signed && !includeDraft {
			continue
		}
		if kind == "followup" && signed {
			return true, nil
		}
		value := applicationMap(DecodeJSON([]byte(body)))
		if len(applicationMap(value["postTask"])) > 0 {
			return true, nil
		}
		for _, value := range rules {
			rule := applicationMap(value)
			if rule["enabled"] == true && rule["recordKind"] == kind {
				return true, nil
			}
		}
	}
	return false, rows.Err()
}
