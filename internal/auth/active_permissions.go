package auth

import "github.com/misktech/praxisrx/internal/core"

// Only these formerly supported grants are inert legacy metadata. Unknown
// permissions still participate in dominance and remain invalid assignments.
func retiredPermission(permission string) bool {
	switch permission {
	case "chat.use", "chat.create", "chat.delete", "growth.read", "growth.manage", "growth.create", "growth.delete", "clinical.sign", "clinical.restrict":
		return true
	}
	return core.RetiredOpenPermission(permission)
}

func currentPermissions(permissions []string) []string {
	out := make([]string, 0, len(permissions))
	for _, permission := range permissions {
		if !retiredPermission(permission) {
			out = append(out, permission)
		}
	}
	return out
}

// Retired grants remain understood on existing accounts and audit receipts,
// but are not offered as configurable applications for new access assignments.
func activePermissions() []string {
	return currentPermissions(Permissions)
}
