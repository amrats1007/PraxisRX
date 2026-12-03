// Package measurements defines the closed, shared intake-settings schema.
package measurements

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"math"
	"regexp"
	"strings"
	"time"
)

type Option struct {
	Value  string `json:"value"`
	NameAr string `json:"nameAr"`
	NameEn string `json:"nameEn"`
}

type LinkedField struct {
	Key          string   `json:"key"`
	NameAr       string   `json:"nameAr"`
	NameEn       string   `json:"nameEn"`
	Unit         string   `json:"unit,omitempty"`
	Type         string   `json:"type,omitempty"`
	Required     bool     `json:"required"`
	Options      []Option `json:"options,omitempty"`
	DefaultValue any      `json:"defaultValue,omitempty"`
}

type Definition struct {
	Key                   string        `json:"key"`
	NameAr                string        `json:"nameAr"`
	NameEn                string        `json:"nameEn"`
	Unit                  string        `json:"unit"`
	Required              bool          `json:"required"`
	Type                  string        `json:"type,omitempty"`
	Options               []Option      `json:"options,omitempty"`
	DefaultPosture        string        `json:"defaultPosture,omitempty"`
	LinkedFields          []LinkedField `json:"linkedFields,omitempty"`
	Protected             bool          `json:"protected,omitempty"`
	ExcludeFromComparison bool          `json:"excludeFromComparison,omitempty"`
}

type Settings struct {
	Fields                            []Definition `json:"fields"`
	AllowRoomEntryWithoutMeasurements bool         `json:"allowRoomEntryWithoutMeasurements"`
	AllowRoomEntryWithoutComplaint    bool         `json:"allowRoomEntryWithoutComplaint"`
}

var keyPattern = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_]{0,63}$`)
var Units = map[string]string{"weight": "kg", "height": "cm", "bmi": "kg/m²", "temperature": "°C", "headCircumference": "cm", "pulse": "bpm", "heartRate": "bpm", "respiratoryRate": "/min", "oxygenSaturation": "%", "systolic": "mmHg", "diastolic": "mmHg"}
var errInvalid = errors.New("invalid measurement definition or value")

func FieldType(kind string) string {
	if kind == "" {
		return "number"
	}
	return kind
}

// Parse accepts blank keys only for an incoming editor draft. They are assigned
// within the save transaction by NormalizeUpdate, never by a browser client.
func Parse(raw json.RawMessage, allowNew bool) (Settings, error) {
	var settings Settings
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&settings) != nil || decoder.Decode(new(any)) != io.EOF {
		return settings, errInvalid
	}
	if len(settings.Fields) == 0 || len(settings.Fields) > 100 {
		return settings, errInvalid
	}
	seen := map[string]bool{}
	complaint := false
	for _, f := range settings.Fields {
		if f.Protected && !IsProtected(f.Key) {
			return settings, errInvalid
		}
		if !validKey(f.Key, allowNew) || f.Key == "posture" || (f.Key != "" && seen[f.Key]) || len(f.NameAr) > 200 || len(f.NameEn) > 200 || len(f.Unit) > 40 {
			return settings, errInvalid
		}
		if f.Key != "" {
			seen[f.Key] = true
		}
		if f.Key == "chiefComplaint" {
			if !f.Required || f.Unit != "" || (f.Type != "" && f.Type != "textarea") || len(f.LinkedFields) > 0 || len(f.Options) > 0 || f.DefaultPosture != "" || f.ExcludeFromComparison {
				return settings, errInvalid
			}
			complaint = true
			continue
		}
		if f.DefaultPosture != "" && (f.Key != "height" || (f.DefaultPosture != "standing" && f.DefaultPosture != "recumbent")) {
			return settings, errInvalid
		}
		if unit, known := Units[f.Key]; known {
			if f.Unit != unit || FieldType(f.Type) != "number" {
				return settings, errInvalid
			}
		} else if strings.TrimSpace(f.NameAr) == "" || strings.TrimSpace(f.NameEn) == "" {
			return settings, errInvalid
		}
		if !validInput(f.Type, f.Options) || (FieldType(f.Type) != "number" && f.Unit != "") || len(f.LinkedFields) > 30 {
			return settings, errInvalid
		}
		linked := map[string]bool{}
		for _, link := range f.LinkedFields {
			if !validKey(link.Key, allowNew) || (link.Key != "" && linked[link.Key]) || (f.Key == "height" && link.Key == "posture") || strings.TrimSpace(link.NameAr) == "" || strings.TrimSpace(link.NameEn) == "" || len(link.NameAr) > 200 || len(link.NameEn) > 200 || len(link.Unit) > 40 || !validInput(link.Type, link.Options) || (FieldType(link.Type) != "number" && link.Unit != "") {
				return settings, errInvalid
			}
			if link.Key != "" {
				linked[link.Key] = true
			}
			if link.DefaultValue != nil && !validTypedValue(link.Type, link.Options, link.DefaultValue) {
				return settings, errInvalid
			}
		}
	}
	if !complaint {
		return settings, errInvalid
	}
	return settings, nil
}

func validKey(key string, allowNew bool) bool {
	return (allowNew && key == "") || keyPattern.MatchString(key)
}

func validInput(kind string, options []Option) bool {
	switch FieldType(kind) {
	case "number", "text", "textarea", "date", "boolean":
		return len(options) == 0
	case "select":
		if len(options) == 0 || len(options) > 100 {
			return false
		}
		seen := map[string]bool{}
		for _, option := range options {
			if strings.TrimSpace(option.Value) == "" || len(option.Value) > 200 || seen[option.Value] || strings.TrimSpace(option.NameAr) == "" || strings.TrimSpace(option.NameEn) == "" || len(option.NameAr) > 200 || len(option.NameEn) > 200 {
				return false
			}
			seen[option.Value] = true
		}
		return true
	default:
		return false
	}
}

func newKey(prefix string, seen map[string]bool) (string, error) {
	for {
		var data [10]byte
		if _, err := rand.Read(data[:]); err != nil {
			return "", err
		}
		key := prefix + hex.EncodeToString(data[:])
		if !seen[key] {
			seen[key] = true
			return key, nil
		}
	}
}

// NormalizeUpdate keeps existing identities immutable and assigns all additions.
// Unknown nonempty keys cannot disguise a rename or choose a system metric.
func NormalizeUpdate(previousRaw, incomingRaw json.RawMessage) (json.RawMessage, error) {
	next, err := Parse(incomingRaw, true)
	if err != nil {
		return nil, err
	}
	var previous Settings
	if len(previousRaw) > 0 && string(previousRaw) != "null" {
		if json.Unmarshal(previousRaw, &previous) != nil {
			return nil, errInvalid
		}
	} else {
		// First-save system identities come from the unsaved catalog. Custom
		// identities and linked keys still have to be generated below.
		for _, canonical := range DefaultSettings().Fields {
			seed := canonical
			seed.Protected = false
			previous.Fields = append(previous.Fields, seed)
			if !canonical.Protected {
				continue
			}
			for i, field := range next.Fields {
				if field.Key == canonical.Key {
					canonical.Required = field.Required
					canonical.LinkedFields = field.LinkedFields
					canonical.DefaultPosture = field.DefaultPosture
					canonical.ExcludeFromComparison = field.ExcludeFromComparison
					next.Fields[i] = canonical
					break
				}
			}
		}
	}
	old := map[string]Definition{}
	seen := map[string]bool{}
	for _, field := range previous.Fields {
		old[field.Key] = field
		seen[field.Key] = true
	}
	for key, field := range old {
		if !field.Protected {
			continue
		}
		var retained *Definition
		for i := range next.Fields {
			if next.Fields[i].Key == key {
				retained = &next.Fields[i]
				break
			}
		}
		if retained == nil {
			return nil, errInvalid
		}
		// Intake requirements and comparison visibility can change independently of the protected definition.
		field.Required = retained.Required
		field.ExcludeFromComparison = retained.ExcludeFromComparison
		before, _ := json.Marshal(field)
		after, _ := json.Marshal(retained)
		if !bytes.Equal(before, after) {
			return nil, errInvalid
		}
	}
	for i := range next.Fields {
		field := &next.Fields[i]
		before, exists := old[field.Key]
		if field.Key == "" {
			field.Key, err = newKey("measurement_", seen)
			if err != nil {
				return nil, err
			}
		} else if !exists && field.Key != "chiefComplaint" {
			return nil, errInvalid
		}
		oldLinks := map[string]bool{}
		linkSeen := map[string]bool{}
		for _, link := range before.LinkedFields {
			oldLinks[link.Key] = true
			linkSeen[link.Key] = true
		}
		for j := range field.LinkedFields {
			link := &field.LinkedFields[j]
			if link.Key == "" {
				link.Key, err = newKey("field_", linkSeen)
				if err != nil {
					return nil, err
				}
			} else if !oldLinks[link.Key] {
				return nil, errInvalid
			}
		}
	}
	normalized, err := json.Marshal(next)
	if err != nil {
		return nil, err
	}
	if _, err = Parse(normalized, false); err != nil {
		return nil, err
	}
	return normalized, nil
}

// Number accepts native numeric literals used by Go callers and decoded JSON
// numbers; strings and booleans never acquire a numeric meaning implicitly.
func Number(value any) (float64, bool) {
	var number float64
	switch v := value.(type) {
	case float64:
		number = v
	case float32:
		number = float64(v)
	case int:
		number = float64(v)
	case int64:
		number = float64(v)
	case json.Number:
		var err error
		number, err = v.Float64()
		if err != nil {
			return 0, false
		}
	default:
		return 0, false
	}
	return number, !math.IsNaN(number) && !math.IsInf(number, 0)
}

func Primitive(value any) bool {
	if _, ok := Number(value); ok {
		return true
	}
	switch v := value.(type) {
	case bool:
		return true
	case string:
		return strings.TrimSpace(v) != "" && len(v) <= 10000
	default:
		return false
	}
}

func validTypedValue(kind string, options []Option, value any) bool {
	switch FieldType(kind) {
	case "number":
		_, ok := Number(value)
		return ok
	case "boolean":
		_, ok := value.(bool)
		return ok
	case "text", "textarea":
		v, ok := value.(string)
		limit := 2000
		if kind == "textarea" {
			limit = 10000
		}
		return ok && strings.TrimSpace(v) != "" && len(v) <= limit
	case "date":
		v, ok := value.(string)
		if !ok {
			return false
		}
		parsed, err := time.Parse("2006-01-02", v)
		return err == nil && parsed.Format("2006-01-02") == v
	case "select":
		v, ok := value.(string)
		if !ok {
			return false
		}
		for _, option := range options {
			if option.Value == v {
				return true
			}
		}
		return false
	default:
		return false
	}
}

// ValueError identifies the input to correct without echoing clinical values.
type ValueError struct {
	LinkedKey string
	Reason    string
}

func (e *ValueError) Error() string { return errInvalid.Error() }
func (e *ValueError) Unwrap() error { return errInvalid }

func ValidateValue(field Definition, value any, linked map[string]any) error {
	if !validTypedValue(field.Type, field.Options, value) {
		return &ValueError{Reason: FieldType(field.Type)}
	}
	definitions := map[string]LinkedField{}
	for _, link := range field.LinkedFields {
		definitions[link.Key] = link
		if link.Required {
			if _, ok := linked[link.Key]; !ok {
				return &ValueError{LinkedKey: link.Key, Reason: "required"}
			}
		}
	}
	for key, value := range linked {
		link, ok := definitions[key]
		if !ok {
			return &ValueError{LinkedKey: key, Reason: "unknown_field"}
		}
		if !validTypedValue(link.Type, link.Options, value) {
			return &ValueError{LinkedKey: key, Reason: FieldType(link.Type)}
		}
	}
	return nil
}
