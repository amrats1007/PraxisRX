package core

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
)

// Guardian messaging modes chosen by administration in the portal-messages application.
const (
	GuardianMessagingEnabled  = "enabled"
	GuardianMessagingReadOnly = "readOnly"
	GuardianMessagingDisabled = "disabled"
)

// GuardianMessaging controls the guardian portal's Messages application. It is
// stored as "guardianMessages" inside the security setting; an absent value
// keeps the original behaviour (enabled, every attachment type, any time).
type GuardianMessaging struct {
	Mode             string `json:"mode"`
	Photos           bool   `json:"photos"`
	Files            bool   `json:"files"`
	Voice            bool   `json:"voice"`
	WorkingHoursOnly bool   `json:"workingHoursOnly"`
}

func DefaultGuardianMessaging() GuardianMessaging {
	return GuardianMessaging{Mode: GuardianMessagingEnabled, Photos: true, Files: true, Voice: true}
}

// ParseGuardianMessaging strictly decodes a complete stored value.
func ParseGuardianMessaging(raw json.RawMessage) (GuardianMessaging, error) {
	var out GuardianMessaging
	if len(bytes.TrimSpace(raw)) == 0 || bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		return out, fmt.Errorf("guardian messaging required")
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil {
		return out, fmt.Errorf("invalid guardian messaging")
	}
	for _, name := range []string{"mode", "photos", "files", "voice", "workingHoursOnly"} {
		if _, ok := fields[name]; !ok {
			return out, fmt.Errorf("missing %s", name)
		}
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if err := d.Decode(&out); err != nil {
		return out, err
	}
	if d.Decode(new(any)) != io.EOF {
		return out, fmt.Errorf("trailing data")
	}
	switch out.Mode {
	case GuardianMessagingEnabled, GuardianMessagingReadOnly, GuardianMessagingDisabled:
	default:
		return out, fmt.Errorf("invalid mode")
	}
	return out, nil
}

// GuardianMessagingFromSecurity reads the value from a stored security setting.
func GuardianMessagingFromSecurity(raw string) (GuardianMessaging, error) {
	if raw == "" {
		return DefaultGuardianMessaging(), nil
	}
	var security map[string]json.RawMessage
	if err := json.Unmarshal([]byte(raw), &security); err != nil {
		return GuardianMessaging{}, err
	}
	value, ok := security["guardianMessages"]
	if !ok {
		return DefaultGuardianMessaging(), nil
	}
	return ParseGuardianMessaging(value)
}

func ReadGuardianMessaging(ctx context.Context, q AccessQueryer) (GuardianMessaging, error) {
	var raw string
	err := q.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='security'").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return DefaultGuardianMessaging(), nil
	}
	if err != nil {
		return GuardianMessaging{}, err
	}
	return GuardianMessagingFromSecurity(raw)
}
