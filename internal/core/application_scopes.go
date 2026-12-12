package core

import (
	"context"
	"database/sql"
	"errors"
	"reflect"
	"sort"
	"strings"
)

// securitySettingFields splits the security setting between session and portal
// security and the guardian portal's Messages controls.
var securitySettingFields = map[string]string{"guardianPortalEnabled": "security", "sessionMinutes": "security", "guardianSessionMinutes": "security", "remoteStaffEnabled": "security", "remoteGuardianEnabled": "security", "guardianMessages": "portal-messages"}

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
		fields = map[string]string{"opens": "hours", "closes": "hours", "days": "hours", "weeklyHours": "hours", "workday": "hours", "holidayCalendar": "hours", "visitTypes": "visit-types", "dailyLimits": "booking-capacity", "portalLimits": "booking-capacity"}
	case "clinicalMasterData":
		fields = map[string]string{"medications": "medications", "diagnoses": "diagnoses", "allergens": "allergens", "investigations": "investigations", "investigationCategories": "investigations", "examinationFields": "examination", "clinicalTabs": "clinical-tabs", "medicalHistoryFields": "medical-history", "vaccinationHistoryFields": "vaccinations", "vaccinationAdministrationFields": "vaccinations", "vaccinationSchedule": "vaccinations", "treatmentPlans": "treatment-plans"}
	case "security":
		fields = securitySettingFields
	case "registrationSources":
		return []string{"registration-sources"}
	case "registrationPolicy":
		return []string{"registration-policy"}
	case "paymentMethods":
		return []string{"payment-methods"}
	default:
		application := map[string]string{"notifications": "notifications", "clinic": "clinic", "vitals": "vitals", "growthStandards": "growth-standards", "backup": "backups-local", "r2": "backups-cloud"}[key]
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
		if key == "clinicalMasterData" {
			changed["allergy-conditions"] = true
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
		if key == "clinicalMasterData" && field == "medicalHistoryFields" {
			for _, id := range []string{"medical-history", "allergy-conditions"} {
				if !reflect.DeepEqual(MedicalHistoryApplicationFields(EffectiveMedicalHistoryFields(before), id), MedicalHistoryApplicationFields(EffectiveMedicalHistoryFields(after), id)) {
					changed[id] = true
				}
			}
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
			if key == "clinicalMasterData" {
				changed["allergy-conditions"] = true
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
		funding, err := exists(`SELECT EXISTS(SELECT 1 FROM appointment_advances WHERE appointment_id=? AND state='held')`, id)
		if err != nil {
			return err
		}
		if funding {
			add("payments")
		}
		return nil
	}
	account := func(portal, role string) {
		if portal == "guardian" {
			add("guardians")
		} else if IsAdministrationRole(role) {
			add("administrators")
		} else {
			add("team")
		}
	}
	switch action {
	case "certificate.renew":
		add("system-health")
	case "notification.policy.update":
		add("notifications")
	case "access_role.create", "access_role.update", "access_role.delete", "system_role.create", "system_role.delete":
		add("roles")
	case "system_role.update":
		add("roles")
		if tx == nil {
			add("team", "administrators", "guardians")
			break
		}
		rows, err := tx.QueryContext(ctx, "SELECT id,portal FROM users")
		if err != nil {
			return nil, err
		}
		type member struct{ id, portal string }
		members := []member{}
		for rows.Next() {
			var m member
			if err = rows.Scan(&m.id, &m.portal); err != nil {
				break
			}
			members = append(members, m)
		}
		if err == nil {
			err = rows.Err()
		}
		rows.Close()
		if err != nil {
			return nil, err
		}
		for _, m := range members {
			role, err := ResolveSystemRoleID(ctx, tx, m.id)
			if err != nil {
				return nil, err
			}
			if role == resource {
				account(m.portal, role)
			}
		}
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
	case "policy.version", "policy.footer", "policy.requirement":
		add("policies")
	case "user.create":
		account(text("portal"), text("workspaceRole"))
	case "user.access", "credential.reissue", "guardian.active":
		if tx == nil {
			add("team", "administrators", "guardians")
			break
		}
		var portal, role string
		if err := tx.QueryRowContext(ctx, "SELECT portal,COALESCE((SELECT workspace_role FROM staff_workspace_roles WHERE user_id=users.id),'') FROM users WHERE id=?", resource).Scan(&portal, &role); err != nil {
			return nil, applicationScopeError(err)
		}
		role, err := ResolveSystemRoleID(ctx, tx, resource)
		if err != nil {
			return nil, err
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
	case "appointment.book", "appointment.update", "booking_request.approve":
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
	case "appointment.swap", "appointment.reorder", "appointment.no_show", "booking_request.cancel":
		add("appointments")
	case "booking_request.create", "booking_request.update":
		add("appointments")
		if text("chiefComplaint") != "" || action == "booking_request.update" {
			add("intake")
		}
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
			add("appointments")
		} else {
			var appointment string
			if err := tx.QueryRowContext(ctx, "SELECT COALESCE(appointment_id,'') FROM visits WHERE id=?", resource).Scan(&appointment); err != nil {
				return nil, applicationScopeError(err)
			}
			if appointment != "" {
				add("appointments")
			}
		}
	case "visit.unarrive":
		add("visits", "appointments")
	case "visit.cancel":
		add("visits")
		appointment := ""
		if tx != nil {
			if err := tx.QueryRowContext(ctx, "SELECT COALESCE(appointment_id,'') FROM visits WHERE id=?", resource).Scan(&appointment); err != nil {
				return nil, applicationScopeError(err)
			}
		} else {
			add("appointments", "payments")
		}
		if appointment != "" {
			add("appointments")
			if err := appointmentEffects(appointment); err != nil {
				return nil, err
			}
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
	case "visit.finish":
		add("visits")
	case "diagnosis.catalog.add":
		// Clinicians extend the catalog from the encounter they document.
		add("clinical")
	case "record.create", "record.update", "record.vaccination_history", "record.vaccination_encounter", "profile.create", "test.create", "test.update", "test.cancel":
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
	case "external.capture", "external.correct", "test.result", "test.restrict":
		add("results", "clinical")
		if ids, ok := p["attachmentIds"].([]any); ok && len(ids) > 0 {
			add("attachments")
		}
	case "test.attachment", "external.attachment":
		add("attachments", "results", "clinical")
	case "attachment.upload", "attachment.remove":
		add("attachments")
		if text("testOrderId") != "" || text("externalResultId") != "" {
			add("results", "clinical")
		}
	case "payment.cash", "payment.advance", "payment.allocate", "register.open", "register.close":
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
	case "refund.reception.execute":
		add("refunds")
		// Method-only registrations do not mutate the collection ledger.
		ledger, err := exists(`SELECT EXISTS(SELECT 1 FROM charges c JOIN visits v ON v.id=c.visit_id WHERE (v.appointment_id=? OR v.id=?) AND c.original_id IS NULL AND c.description='consultation') OR EXISTS(SELECT 1 FROM appointment_advances WHERE appointment_id=?)`, resource, resource, resource)
		if err != nil {
			return nil, err
		}
		if ledger {
			add("payments")
		}
	case "record.print":
		add("documents")
	case "print_template.create", "print_template.physical_test", "print_template.publish", "print_template.delete", "print_paper.upload":
		add("print-templates")
	case "backup.snapshot":
		add("backups-local")
	case "backup.export.snapshot":
		add("backup-export")
	case "backup.r2.configure", "backup.r2.upload":
		add("backups-cloud")
	case "backup.recovery.initialize":
		add("recovery-package")
	default:
		// Preserve a safe owner for newly added actions in established domains.
		// Authentication and infrastructure actions intentionally have no owner.
		for prefix, applications := range map[string][]string{
			"patient.": {"patients"}, "binding.": {"guardians"}, "appointment.": {"appointments"}, "booking_request.": {"appointments"}, "visit.": {"visits"}, "record.": {"clinical"}, "profile.": {"clinical"}, "test.": {"clinical", "results"}, "external.": {"results", "clinical"}, "payment.": {"payments"}, "register.": {"payments"}, "charge.": {"charges"}, "refund.": {"refunds"}, "attachment.": {"attachments"}, "print_": {"print-templates"}, "conversation.": {"messages"},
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
