package app

import (
	"context"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

func guardianAttachmentPatientScope(ctx context.Context, q sqlQuery, guardian, patient string) error {
	var count int
	if err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.guardian_id=? AND b.patient_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1", guardian, patient).Scan(&count); err != nil {
		return err
	}
	if count != 1 {
		return core.E("not_found", 404)
	}
	return nil
}

func guardianFeatureEnabled(user core.Actor, features ...string) bool {
	if user.Portal != "guardian" || user.ApplicationLevels == nil {
		return true
	}
	for _, feature := range features {
		if feature == "guardian-chat" && core.MessagingAvailable(user) {
			return true
		}
		if user.ApplicationLevels[feature] == 1 {
			return true
		}
	}
	return false
}

// Collection refreshes and notifications obey the same feature revocation as
// their HTTP resources. Binding revocation still clears cached family data.
func guardianEventAllowed(user core.Actor, action string) bool {
	if user.Portal != "guardian" || user.ApplicationLevels == nil || action == "binding.revoke" || action == "profile.update" {
		return true
	}
	prefix, _, _ := strings.Cut(action, ".")
	switch prefix {
	case "patient", "binding":
		return guardianFeatureEnabled(user, "guardian-children", "guardian-appointments", "guardian-records", "guardian-payments", "guardian-chat")
	case "child":
		return guardianFeatureEnabled(user, "guardian-children")
	case "record", "clinical", "test", "external", "vaccine", "vaccination", "profile":
		if action == "record.print" {
			return guardianFeatureEnabled(user, "guardian-documents")
		}
		return guardianFeatureEnabled(user, "guardian-records")
	case "appointment", "booking_request", "holiday":
		return guardianFeatureEnabled(user, "guardian-appointments")
	case "visit", "room", "queue":
		return guardianFeatureEnabled(user, "guardian-appointments")
	case "payment", "charge", "refund", "register":
		return guardianFeatureEnabled(user, "guardian-payments")
	case "chat", "message":
		return guardianFeatureEnabled(user, "guardian-chat")
	case "attachment":
		return guardianFeatureEnabled(user, "guardian-records", "guardian-payments", "guardian-chat")
	case "print", "template":
		return guardianFeatureEnabled(user, "guardian-documents")
	}
	return true
}
