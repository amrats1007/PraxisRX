package config

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"github.com/google/uuid"
)

// ClinicCollectionIDs supplies stable identities for older phone/service rows.
// It retains the original JSON object, including independent clinic metadata.
func ClinicCollectionIDs(raw json.RawMessage) (json.RawMessage, error) {
	if len(raw) == 0 {
		return raw, nil
	}
	var value map[string]json.RawMessage
	changed := false
	if json.Unmarshal(raw, &value) != nil || value == nil {
		return nil, fmt.Errorf("invalid clinic")
	}
	for _, collection := range []string{"phones", "services"} {
		encoded, exists := value[collection]
		if !exists || string(encoded) == "null" {
			continue
		}
		var items []map[string]any
		if json.Unmarshal(encoded, &items) != nil {
			return nil, fmt.Errorf("invalid clinic collection")
		}
		seen := map[string]bool{}
		for index, item := range items {
			if item == nil {
				return nil, fmt.Errorf("invalid clinic row")
			}
			id, ok := item["id"].(string)
			if !ok || id == "" {
				changed = true
				delete(item, "id")
				canonical, _ := json.Marshal(item)
				sum := sha256.Sum256([]byte(fmt.Sprintf("%s:%d:%s", collection, index, canonical)))
				id = "clinic_" + hex.EncodeToString(sum[:12])
				item["id"] = id
			}
			if len(id) > 80 || seen[id] {
				return nil, fmt.Errorf("invalid clinic row identity")
			}
			seen[id] = true
		}
		value[collection], _ = json.Marshal(items)
	}
	if !changed {
		return raw, nil
	}
	return json.Marshal(value)
}

// NormalizeClinicCollectionUpdate accepts retained server identities, reuses
// unchanged legacy rows, and gives every actual addition its own server ID.
func NormalizeClinicCollectionUpdate(previous, incoming json.RawMessage) (json.RawMessage, json.RawMessage, error) {
	oldCanonical, err := ClinicCollectionIDs(previous)
	if err != nil {
		return nil, nil, err
	}
	var old, next map[string]json.RawMessage
	changed := false
	if len(oldCanonical) > 0 {
		if json.Unmarshal(oldCanonical, &old) != nil {
			return nil, nil, fmt.Errorf("invalid clinic")
		}
	}
	if json.Unmarshal(incoming, &next) != nil || next == nil {
		return nil, nil, fmt.Errorf("invalid clinic")
	}
	for _, collection := range []string{"phones", "services"} {
		raw, exists := next[collection]
		if !exists || string(raw) == "null" {
			continue
		}
		var before, after []map[string]any
		if old[collection] != nil && json.Unmarshal(old[collection], &before) != nil {
			return nil, nil, fmt.Errorf("invalid clinic")
		}
		if json.Unmarshal(raw, &after) != nil {
			return nil, nil, fmt.Errorf("invalid clinic")
		}
		oldIDs := map[string]bool{}
		unchanged := map[string][]string{}
		fingerprint := func(item map[string]any) string {
			copy := map[string]any{}
			for key, value := range item {
				if key != "id" {
					copy[key] = value
				}
			}
			encoded, _ := json.Marshal(copy)
			return string(encoded)
		}
		for _, item := range before {
			id, _ := item["id"].(string)
			oldIDs[id] = true
			key := fingerprint(item)
			unchanged[key] = append(unchanged[key], id)
		}
		seen := map[string]bool{}
		for _, item := range after {
			if item == nil {
				return nil, nil, fmt.Errorf("invalid clinic row")
			}
			id, _ := item["id"].(string)
			if id != "" && !oldIDs[id] {
				return nil, nil, fmt.Errorf("unknown clinic row identity")
			}
			if id == "" {
				changed = true
				for _, candidate := range unchanged[fingerprint(item)] {
					if !seen[candidate] {
						id = candidate
						break
					}
				}
				if id == "" {
					id = uuid.NewString()
				}
				item["id"] = id
			}
			if seen[id] {
				return nil, nil, fmt.Errorf("duplicate clinic row identity")
			}
			seen[id] = true
		}
		next[collection], _ = json.Marshal(after)
	}
	if !changed {
		return oldCanonical, incoming, nil
	}
	normalized, err := json.Marshal(next)
	return oldCanonical, normalized, err
}
