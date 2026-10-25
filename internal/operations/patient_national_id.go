package operations

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

// Read-only validation for both independent create and edit grants. The number
// stays in the request body, and the response never discloses its owner's file.
func (s *Service) checkPatientNationalID(w http.ResponseWriter, r *http.Request) {
	var in struct {
		NationalID string `json:"nationalId"`
		PatientID  string `json:"patientId,omitempty"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	input := patientInput{NationalID: &in.NationalID}
	if err := s.resolvePatientNationalID(&input); err != nil {
		core.Fail(w, r, err)
		return
	}
	if in.PatientID != "" {
		if !core.ActorFrom(r.Context()).Can("patients.register") {
			core.Fail(w, r, core.E("forbidden", 403))
			return
		}
		if err := existsPatient(r.Context(), s.e.DB, in.PatientID); err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	if err := requireUniquePatientNationalID(r.Context(), s.e.DB, in.PatientID, patientNationalID(input)); err != nil {
		core.Fail(w, r, err)
		return
	}
	core.Reply(w, 200, map[string]bool{"available": true})
}

func requireUniquePatientNationalID(ctx context.Context, q queryer, patientID, nationalID string) error {
	if nationalID == "" {
		return nil
	}
	var exists bool
	// Merged sources are the same patient identity; keep their historical IDs
	// usable on the surviving file while reserving them against other families.
	if err := q.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM patients WHERE national_id=? AND id NOT IN "+staffPatientFamily+")", nationalID, patientID).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return core.E("duplicate_national_id", 409)
	}
	return nil
}

func patientNationalID(in patientInput) string {
	if in.NationalID == nil {
		return ""
	}
	return *in.NationalID
}

// Decode locally; this checks the encoded date, not government identity ownership.
func (s *Service) resolvePatientNationalID(in *patientInput) error {
	if in.NationalID == nil {
		return nil
	}
	id := strings.Map(func(r rune) rune {
		if r >= '٠' && r <= '٩' {
			return '0' + r - '٠'
		}
		if r >= '۰' && r <= '۹' {
			return '0' + r - '۰'
		}
		return r
	}, strings.TrimSpace(*in.NationalID))
	in.NationalID = &id
	if id == "" {
		return nil
	}
	invalid := core.E("invalid_national_id", 400)
	if len(id) != 14 || (id[0] != '2' && id[0] != '3') {
		return invalid
	}
	for _, r := range id {
		if r < '0' || r > '9' {
			return invalid
		}
	}
	year, _ := strconv.Atoi(id[1:3])
	year += 1700 + int(id[0]-'0')*100
	dob := strconv.Itoa(year) + "-" + id[3:5] + "-" + id[5:7]
	if _, err := time.Parse("2006-01-02", dob); err != nil {
		return invalid
	}
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return err
	}
	if dob > s.e.Now().In(loc).Format("2006-01-02") {
		return invalid
	}
	if in.DOB == "" && in.Age == nil {
		in.DOB = dob
		exact := false
		in.DOBEstimated = &exact
	}
	if in.Gender == "" || in.Gender == "unknown" {
		in.Gender = "female"
		if (id[12]-'0')%2 == 1 {
			in.Gender = "male"
		}
	}
	return nil
}
