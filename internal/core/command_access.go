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
	if action == "attachment.upload" {
		p := applicationMap(DecodeJSON([]byte(JSON(payload))))
		text := func(key string) string { value, _ := p[key].(string); return value }
		if PureThreadAttachment(text("patientId"), text("recordId"), text("testOrderId"), text("threadId"), text("externalResultId")) && text("resultVisitId") == "" {
			return map[string]int{"chat": 2}, nil
		}
	}
	if action == "certificate.renew" {
		levels["system-health"] = 3
		return levels, nil
	}
	if action == "backup.export.snapshot" {
		levels["backup-export"] = 1
		return levels, nil
	}
	// Editing one's own contact details is a personal account operation.
	// Administration scopes still identify its data lock, not its authority.
	if action == "account.profile.update" {
		return levels, nil
	}
	p := applicationMap(DecodeJSON([]byte(JSON(payload))))
	if action == "data.close" || action == "data.open" {
		target := applicationMap(p["resource"])
		id, _ := target["applicationId"].(string)
		level := 3
		if action == "data.open" {
			level = 4
		}
		levels[id] = level
		return levels, nil
	}
	if strings.HasPrefix(action, "application.") {
		minimum := 3
		if action == "application.open" {
			minimum = 4
		}
		levels[resource] = minimum
		return levels, nil
	}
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
	// classification supplies their actual operation (chat, attachments, print).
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
	if p == "applications."+id+".open" {
		return 4
	}
	return 0
}

func defaultCommandApplicationLevel(action, id string) int {
	switch action {
	case "patient.create", "binding.verify", "appointment.book", "booking_request.create", "user.create", "access_role.create", "record.create", "record.vaccination_history", "record.vaccination_recommendation", "test.create", "chat.save_clinical", "external.capture", "attachment.upload", "external.attachment", "chat.create", "chat.message", "payment.cash", "payment.advance", "register.open", "refund.request", "refund.visit.request", "record.print", "backup.snapshot", "backup.r2.upload", "print_paper.upload":
		return 2
	case "visit.arrive":
		if id == "visits" || id == "intake" {
			return 2
		}
	case "appointment.cancel", "booking_request.cancel", "visit.cancel", "binding.revoke", "patient.merge", "test.cancel", "access_role.delete":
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
		fields = map[string]string{"opens": "hours", "closes": "hours", "days": "hours", "weeklyHours": "hours", "workday": "hours", "holidayCalendar": "hours", "visitTypes": "visit-types", "dailyLimits": "daily-capacity", "portalLimits": "portal-capacity"}
	case "clinicalMasterData":
		fields = map[string]string{"medications": "medications", "diagnoses": "diagnoses", "allergens": "allergens", "investigations": "investigations", "investigationCategories": "investigations", "examinationFields": "examination", "medicalHistoryFields": "medical-history", "vaccinationHistoryFields": "vaccinations", "vaccinationAdministrationFields": "vaccinations", "vaccinationRecommendationFields": "vaccinations", "vaccinationSchedule": "vaccinations"}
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
