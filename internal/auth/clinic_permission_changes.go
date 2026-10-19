package auth

import "github.com/misktech/praxisrx/internal/core"

// Legacy single-contact properties mirror the first collection item. Changing
// that mirror as part of adding/removing a row is not an independent edit.
func clinicPermissionChanges(previous, incoming []byte) core.PermissionChanges {
	old, _ := core.DecodeJSON(previous).(map[string]any)
	next, _ := core.DecodeJSON(incoming).(map[string]any)
	for collection, mirror := range map[string]string{"phones": "phone", "emails": "email"} {
		values, ok := next[collection].([]any)
		if !ok {
			continue
		}
		first := ""
		if len(values) > 0 {
			if collection == "phones" {
				if item, ok := values[0].(map[string]any); ok {
					first, _ = item["number"].(string)
				}
			} else {
				first, _ = values[0].(string)
			}
		}
		if actual, _ := next[mirror].(string); actual == first {
			delete(old, mirror)
			delete(next, mirror)
		}
	}
	return core.JSONChanges(old, next)
}
