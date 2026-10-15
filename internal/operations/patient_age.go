package operations

import (
	"github.com/misktech/praxisrx/internal/core"
	"time"
)

type patientAgeInput struct {
	Years  int    `json:"years"`
	Months int    `json:"months"`
	Days   int    `json:"days"`
	AsOf   string `json:"asOf"`
}

// resolvePatientAge runs inside the command transaction, retaining the reported
// reference day in its audit snapshot and the original command for exact replay.
func (s *Service) resolvePatientAge(in *patientInput) error {
	if in.Age == nil {
		return nil
	}
	if in.DOB != "" {
		return core.E("age_or_date_of_birth", 400)
	}
	age := in.Age
	if age.Years < 0 || age.Years > 150 || age.Months < 0 || age.Months > 11 || age.Days < 0 || age.Days > 31 {
		return core.E("invalid_patient_age", 400)
	}
	asOf, err := time.Parse("2006-01-02", age.AsOf)
	loc, locErr := time.LoadLocation("Africa/Cairo")
	if locErr != nil {
		return locErr
	}
	floor := time.Date(1900, 1, 1, 0, 0, 0, 0, time.UTC)
	if err != nil || asOf.Before(floor) || age.AsOf > s.e.Now().In(loc).Format("2006-01-02") {
		return core.E("invalid_patient_age_reference", 400)
	}
	months := asOf.Year()*12 + int(asOf.Month()) - 1 - age.Years*12 - age.Months
	year, month := months/12, time.Month(months%12+1)
	day := asOf.Day()
	if last := time.Date(year, month+1, 0, 0, 0, 0, 0, time.UTC).Day(); day > last {
		day = last
	}
	birth := time.Date(year, month, day, 0, 0, 0, 0, time.UTC).AddDate(0, 0, -age.Days)
	if birth.Before(floor) {
		return core.E("invalid_patient_age", 400)
	}
	in.DOB = birth.Format("2006-01-02")
	estimated := true
	in.DOBEstimated = &estimated
	return nil
}

func resolvedDOBEstimated(in patientInput, previous map[string]any) bool {
	if in.DOBEstimated != nil {
		return *in.DOBEstimated
	}
	// Older clients amend the whole demographic body without this optional flag.
	// Preserve existing provenance only when they retain the same birth date.
	return previous != nil && previous["dob"] == in.DOB && previous["dobEstimated"] == true
}
