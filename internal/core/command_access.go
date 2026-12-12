package core

import (
	"context"
	"database/sql"
	"strings"
)

// Command access records the authority of the original effect, not an effect
// recomputed against the already-mutated state on idempotent retry.
func commandApplicationLevels(ctx context.Context, tx *sql.Tx, a Actor, action, resource string, payload any, scopes []string, required PermissionRequirements) (map[string]int, error) {
	levels := map[string]int{}
	if action == "certificate.renew" {
		levels["system-health"] = 3
		return levels, nil
	}
	if action == "backup.export.snapshot" {
		levels["backup-export"] = 1
		return levels, nil
	}
	// Editing one's own contact details is a personal account operation.
	if action == "account.profile.update" {
		return levels, nil
	}
	p := applicationMap(DecodeJSON([]byte(JSON(payload))))
	for _, id := range scopes {
		level := defaultCommandApplicationLevel(action, id)
		found := false
		for _, clause := range required {
			clauseMinimum := 6
			for _, permission := range strings.Split(clause, "|") {
				if n := applicationPermissionLevel(id, permission); n > 0 && n < clauseMinimum {
					clauseMinimum = n
				}
			}
			if clauseMinimum < 6 {
				if level != 5 && !found || clauseMinimum > level {
					level = clauseMinimum
				}
				found = true
			}
		}
		levels[id] = level
	}
	if action == "settings.update" {
		var raw string
		err := tx.QueryRowContext(ctx, `SELECT value FROM settings WHERE key=?`, resource).Scan(&raw)
		if err != nil && err != sql.ErrNoRows {
			return nil, err
		}
		old := DecodeJSON([]byte(raw))
		next := p["value"]
		for _, id := range scopes {
			// The first payment-method save creates its versioned catalog,
			// including when the administrator chooses an empty catalog.
			if resource == "paymentMethods" && err == sql.ErrNoRows {
				levels[id] = 2
				continue
			}
			before, after := settingsApplicationValue(resource, id, old), settingsApplicationValue(resource, id, next)
			// First-time creation of an owned partition inside the shared security
			// setting (e.g. adding guardianMessages after setup created session
			// settings) requires Create (level 2), not Edit (level 3).
			if resource == "security" && len(applicationMap(before)) == 0 && len(applicationMap(after)) > 0 {
				levels[id] = 2
				continue
			}
			changes := JSONChanges(before, after)
			level := 1
			if changes.Create {
				level = 2
			}
			if changes.Update {
				level = 3
			}
			if changes.Delete {
				level = 5
			}
			// A no-op still needs admission to the scoped app but no fictitious edit.
			levels[id] = level
		}
	}
	return levels, nil
}

func applicationPermissionLevel(id, p string) int {
	g := grantsForApplication(id)
	// Some legacy grants serve both append and edit routes. Contextual default
	// classification supplies their actual operation (attachments, print).
	for _, group := range []struct {
		level      int
		expression string
	}{{1, g.read}, {2, g.create}, {3, g.edit}, {5, g.remove}} {
		for _, grant := range strings.Split(group.expression, "|") {
			if grant != "" && grant == p {
				return group.level
			}
		}
	}
	return 0
}

func defaultCommandApplicationLevel(action, id string) int {
	switch action {
	case "patient.create", "binding.verify", "appointment.book", "booking_request.create", "user.create", "access_role.create", "record.create", "diagnosis.catalog.add", "record.vaccination_history", "test.create", "external.capture", "attachment.upload", "external.attachment", "payment.cash", "payment.advance", "register.open", "refund.request", "refund.visit.request", "record.print", "backup.snapshot", "backup.r2.upload", "print_paper.upload", "conversation.message":
		return 2
	case "visit.arrive":
		if id == "visits" || id == "intake" {
			return 2
		}
	case "visit.unarrive":
		if id == "visits" {
			return 5
		}
	case "appointment.cancel", "booking_request.cancel", "visit.cancel", "binding.revoke", "patient.merge", "test.cancel", "access_role.delete", "print_template.delete":
		return 5
	case "print_template.create":
		return 2
	}
	return 3
}

func settingsApplicationValue(key, id string, value any) any {
	fields := map[string]string{}
	switch key {
	case "schedule":
		fields = map[string]string{"opens": "hours", "closes": "hours", "days": "hours", "weeklyHours": "hours", "workday": "hours", "holidayCalendar": "hours", "visitTypes": "visit-types", "dailyLimits": "booking-capacity", "portalLimits": "booking-capacity"}
	case "clinicalMasterData":
		fields = map[string]string{"medications": "medications", "diagnoses": "diagnoses", "allergens": "allergens", "investigations": "investigations", "investigationCategories": "investigations", "examinationFields": "examination", "clinicalTabs": "clinical-tabs", "medicalHistoryFields": "medical-history", "vaccinationHistoryFields": "vaccinations", "vaccinationAdministrationFields": "vaccinations", "vaccinationSchedule": "vaccinations", "treatmentPlans": "treatment-plans"}
	case "security":
		fields = securitySettingFields
	default:
		return value
	}
	result := map[string]any{}
	if key == "clinicalMasterData" && (id == "medical-history" || id == "allergy-conditions") {
		result["medicalHistoryFields"] = MedicalHistoryApplicationFields(EffectiveMedicalHistoryFields(applicationMap(value)["medicalHistoryFields"]), id)
	}
	for field, v := range applicationMap(value) {
		if key == "clinicalMasterData" && field == "medicalHistoryFields" {
			continue
		}
		if fields[field] == id {
			result[field] = v
		}
	}
	return result
}

func requireCommandApplicationLevels(snapshot, current Actor, levels map[string]int) error {
	if snapshot.Portal != "staff" {
		return nil
	}
	for id, minimum := range levels {
		for _, actor := range []Actor{snapshot, current} {
			if actor.ApplicationLevels == nil {
				continue
			} // Exact legacy grants checked separately.
			if err := RequireApplicationLevel(actor, id, minimum); err != nil {
				return err
			}
		}
	}
	return nil
}
