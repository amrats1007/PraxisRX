package auth

import (
	"bytes"
	"encoding/json"
	"io"
	"strings"

	"github.com/misktech/praxisrx/internal/config"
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
	case "stock":
		var s struct {
			NearExpiryDays int `json:"nearExpiryDays"`
		}
		return strictSetting(raw, &s) && s.NearExpiryDays >= 1 && s.NearExpiryDays <= 365
	case "clinicalMasterData":
		var m config.ClinicalMasters
		return strictSetting(raw, &m) && m.Valid()
	case "vitals":
		_, err := measurements.Parse(raw, true)
		return err == nil
	case "paymentChannels":
		var a []struct {
			ID           string `json:"id"`
			Type         string `json:"type"`
			Label        string `json:"label"`
			Account      string `json:"account"`
			Beneficiary  string `json:"beneficiary"`
			Instructions string `json:"instructions"`
			Enabled      bool   `json:"enabled"`
		}
		if !strictSetting(raw, &a) {
			return false
		}
		seen := map[string]bool{}
		for _, v := range a {
			if strings.TrimSpace(v.ID) == "" || seen[v.ID] || strings.TrimSpace(v.Label) == "" || strings.TrimSpace(v.Account) == "" || strings.TrimSpace(v.Beneficiary) == "" {
				return false
			}
			seen[v.ID] = true
		}
		return true
	case "security":
		var v map[string]any
		if !strictSetting(raw, &v) {
			return false
		}
		for key, x := range v {
			switch key {
			case "remoteStaffEnabled", "remoteGuardianEnabled":
				if _, ok := x.(bool); !ok {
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
	case "refundPolicy":
		var v struct {
			RequireSeparateApprover bool   `json:"requireSeparateApprover"`
			Instructions            string `json:"instructions"`
		}
		return strictSetting(raw, &v) && len(v.Instructions) <= 20000
	case "taskRules":
		var rules []struct {
			RecordKind string `json:"recordKind"`
			TaskKind   string `json:"taskKind"`
			Title      string `json:"title"`
			Enabled    bool   `json:"enabled"`
		}
		if !strictSetting(raw, &rules) || len(rules) > 100 {
			return false
		}
		kinds := map[string]bool{"pharmacy": true, "followup": true, "vaccine": true, "vaccination": true, "administer_vaccine": true, "check": true, "procedure": true}
		seen := map[string]bool{}
		for _, rule := range rules {
			k := rule.RecordKind + ":" + rule.TaskKind
			if strings.TrimSpace(rule.RecordKind) == "" || len(rule.RecordKind) > 80 || !kinds[rule.TaskKind] || strings.TrimSpace(rule.Title) == "" || len(rule.Title) > 300 || seen[k] {
				return false
			}
			seen[k] = true
		}
		return true
	default:
		return false
	}
}
