package core

import "strings"

// Read grants are independent catalog entries. They are admitted only by a
// nonmutating resource entry, never by PermissionEntry or command authorization.
var ReadPermissions = []string{
	"settings.read", "users.read", "guardians.read", "appointments.read",
	"visits.read", "visits.intake.read", "results.read", "tasks.read", "stock.read",
	"payments.read", "refunds.read", "printing.read", "backup.read",
}

var resourceReadPermission = map[string]string{
	"settings.manage": "settings.read", "settings.create": "settings.read", "settings.delete": "settings.read",
	"users.manage": "users.read", "users.create": "users.read", "users.delete": "users.read",
	"guardians.manage": "guardians.read", "guardians.create": "guardians.read", "guardians.delete": "guardians.read",
	"appointments.manage": "appointments.read", "appointments.create": "appointments.read", "appointments.delete": "appointments.read", "appointments.review": "appointments.read",
	"queue.read": "visits.read", "queue.manage": "visits.read", "visits.manage": "visits.read", "visits.create": "visits.read", "visits.delete": "visits.read",
	"visits.intake": "visits.intake.read", "visits.intake.create": "visits.intake.read", "visits.intake.delete": "visits.intake.read",
	"results.capture": "results.read", "results.create": "results.read",
	"tasks.manage": "tasks.read", "tasks.delete": "tasks.read",
	"stock.manage": "stock.read", "stock.create": "stock.read",
	"payments.record": "payments.read", "payments.create": "payments.read", "payments.verify": "payments.read",
	"refunds.request": "refunds.read", "refunds.approve": "refunds.read", "refunds.execute": "refunds.read",
	"printing.manage": "printing.read", "printing.create": "printing.read",
	"backup.manage": "backup.read", "backup.create": "backup.read",
}

func ReadPermissionEntry(expression string) string {
	entries := strings.Split(PermissionEntry(expression), "|")
	seen := map[string]bool{}
	out := []string{}
	for _, permission := range entries {
		for _, value := range []string{permission, resourceReadPermission[permission]} {
			if value != "" && !seen[value] {
				out = append(out, value)
				seen[value] = true
			}
		}
	}
	return strings.Join(out, "|")
}

// UpgradeReadPermissions is a one-time durable migration/preset operation.
// Authentication and exact mutation checks must never call it implicitly.
func UpgradeReadPermissions(previous []string) []string {
	out := append([]string{}, previous...)
	seen := map[string]bool{}
	for _, permission := range previous {
		seen[permission] = true
	}
	if seen["*"] {
		return out
	}
	for _, permission := range previous {
		read := resourceReadPermission[permission]
		if permission == "queue.read" {
			continue
		}
		if read != "" && !seen[read] {
			out = append(out, read)
			seen[read] = true
		}
	}
	return out
}
