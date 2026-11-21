package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"math"
	"net/mail"
	"net/url"
	"strings"
	"time"
)

func validExaminationAnswer(field config.ExaminationField, value any) bool {
	if value == nil {
		return !field.Required
	}
	if s, ok := value.(string); ok && strings.TrimSpace(s) == "" {
		return !field.Required
	}
	selected := func(id string) bool {
		for _, option := range field.Options {
			if option.ID == id {
				return true
			}
		}
		return false
	}
	switch field.Type {
	case "number":
		v, ok := value.(float64)
		return ok && !math.IsNaN(v) && !math.IsInf(v, 0)
	case "checkbox":
		v, ok := value.(bool)
		return ok && (!field.Required || v)
	case "multiselect":
		values, ok := value.([]any)
		if !ok || (field.Required && len(values) == 0) {
			return false
		}
		seen := map[string]bool{}
		for _, v := range values {
			id, ok := v.(string)
			if !ok || !selected(id) || seen[id] {
				return false
			}
			seen[id] = true
		}
		return true
	default:
		s, ok := value.(string)
		if !ok || len(s) > 20000 {
			return false
		}
		switch field.Type {
		case "radio", "select":
			return selected(s)
		case "date":
			return clinicalDate(s)
		case "time":
			_, e := time.Parse("15:04", s)
			return e == nil
		case "datetime-local":
			_, e := time.Parse("2006-01-02T15:04", s)
			return e == nil
		case "email":
			a, e := mail.ParseAddress(s)
			return e == nil && a.Name == "" && a.Address == s
		case "url":
			u, e := url.Parse(s)
			return e == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Hostname() != ""
		}
		return true
	}
}
func examinationDefinitions(body map[string]any) ([]config.ExaminationField, bool) {
	var fields []config.ExaminationField
	raw, e := json.Marshal(body["fields"])
	if e != nil || json.Unmarshal(raw, &fields) != nil || len(fields) == 0 || !config.ValidExaminationFields(fields) {
		return nil, false
	}
	return fields, true
}
func validConfiguredExamination(body map[string]any) bool {
	fields, ok := examinationDefinitions(body)
	if !ok {
		return false
	}
	answers, ok := body["answers"].(map[string]any)
	if !ok || len(answers) == 0 {
		return false
	}
	known := map[string]bool{}
	visible := config.VisibleExaminationFields(fields, answers)
	for _, field := range fields {
		known[field.ID] = true
		// Hidden conditional fields are never required and never answered.
		if !visible[field.ID] {
			if historyValuePresent(answers[field.ID]) {
				return false
			}
			continue
		}
		if !validExaminationAnswer(field, answers[field.ID]) {
			return false
		}
	}
	for id := range answers {
		if !known[id] {
			return false
		}
	}
	return true
}
func normalizeExamination(ctx context.Context, tx *sql.Tx, body map[string]any, source string) (json.RawMessage, error) {
	var fields []config.ExaminationField
	if source != "" {
		var raw string
		if e := tx.QueryRowContext(ctx, "SELECT body FROM records WHERE id=?", source).Scan(&raw); e != nil {
			return nil, e
		}
		var previous map[string]any
		if json.Unmarshal([]byte(raw), &previous) != nil {
			return nil, core.E("invalid_configuration", 409)
		}
		if _, ok := previous["fields"]; ok {
			var valid bool
			fields, valid = examinationDefinitions(previous)
			if !valid {
				return nil, core.E("invalid_configuration", 409)
			}
		}
	}
	if len(fields) == 0 {
		var raw string
		e := tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='clinicalMasterData'").Scan(&raw)
		if e != nil && e != sql.ErrNoRows {
			return nil, e
		}
		var catalog config.ClinicalMasters
		if raw != "" && (json.Unmarshal([]byte(raw), &catalog) != nil || !catalog.Valid()) {
			return nil, core.E("invalid_configuration", 409)
		}
		fields = config.ActiveExaminationFields(catalog.ExaminationFields)
	}
	body["fields"] = fields
	if answers, ok := body["answers"].(map[string]any); ok {
		config.RemoveHiddenExaminationAnswers(fields, answers)
	}
	// Validate against the canonical/saved definitions, never the caller's labels.
	encoded := core.JSON(body)
	var normalized map[string]any
	json.Unmarshal([]byte(encoded), &normalized)
	if !validConfiguredExamination(normalized) {
		return nil, core.E("clinical_fields_required", 400)
	}
	return json.RawMessage(encoded), nil
}
