package core

import (
	"encoding/json"
	"strings"
)

// ResultHasContent excludes empty JSON containers and whitespace-only text.
// Numeric zero and boolean false are legitimate structured observations.
func ResultHasContent(raw []byte) bool {
	var value any
	if json.Unmarshal(raw, &value) != nil {
		return false
	}
	var has func(any) bool
	has = func(v any) bool {
		switch x := v.(type) {
		case nil:
			return false
		case string:
			return strings.TrimSpace(x) != ""
		case []any:
			for _, child := range x {
				if has(child) {
					return true
				}
			}
			return false
		case map[string]any:
			for _, child := range x {
				if has(child) {
					return true
				}
			}
			return false
		default:
			return true
		}
	}
	return has(value)
}
