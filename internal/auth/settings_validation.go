package auth

import (
	"bytes"
	"encoding/json"
	"io"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/measurements"
)

func strictSetting(raw json.RawMessage, v any) bool {
	if len(raw) == 0 || bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		return false
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if d.Decode(v) != nil {
		return false
	}
	return d.Decode(new(any)) == io.EOF
}
func validateSetting(key string, raw json.RawMessage) bool {
	switch key {
	case "clinic":
		var c config.Clinic
		return strictSetting(raw, &c) && c.Validate() == nil
	case "schedule":
		var c config.Schedule
		return strictSetting(raw, &c) && c.Validate() == nil
	case "clinicalMasterData":
		var m config.ClinicalMasters
		if !strictSetting(raw, &m) || !m.Valid() {
			return false
		}
		for _, plan := range m.TreatmentPlans {
			if _, err := core.ParsePlanDocument(plan.Document, plan.Instructions); err != nil {
				return false
			}
		}
		return true
	case "vitals":
		_, err := measurements.Parse(raw, true)
		return err == nil
	case "growthStandards":
		_, err := config.ParseGrowthStandards(raw)
		return err == nil
	case "registrationSources":
		_, err := config.ParseRegistrationSources(raw)
		return err == nil
	case "registrationPolicy":
		_, err := config.ParseRegistrationPolicy(raw)
		return err == nil
	case "paymentMethods":
		_, err := config.ParsePaymentMethods(raw)
		return err == nil
	case "security":
		var v map[string]any
		if !strictSetting(raw, &v) {
			return false
		}
		for key, x := range v {
			switch key {
			// remoteStaffEnabled/remoteGuardianEnabled are legacy keys from the
			// manual tunnel; accepted so stored rows still save, ignored by routing.
			case "remoteStaffEnabled", "remoteGuardianEnabled", "guardianPortalEnabled":
				if _, ok := x.(bool); !ok {
					return false
				}
			case "guardianMessages":
				raw, err := json.Marshal(x)
				if err != nil {
					return false
				}
				if _, err := core.ParseGuardianMessaging(raw); err != nil {
					return false
				}
			case "sessionMinutes", "guardianSessionMinutes":
				n, ok := x.(float64)
				if !ok || n < 5 || n > 1440 || n != float64(int(n)) {
					return false
				}
			default:
				return false
			}
		}
		return true
	case "backup":
		var v struct {
			IntervalMinutes int    `json:"intervalMinutes"`
			Directory       string `json:"directory"`
			R2Enabled       bool   `json:"r2Enabled"`
		}
		return strictSetting(raw, &v) && v.IntervalMinutes == 15 && !v.R2Enabled
	default:
		return false
	}
}
