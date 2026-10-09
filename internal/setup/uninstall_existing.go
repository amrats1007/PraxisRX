package setup

import (
	"errors"
	"os"
	"reflect"
)

// ExistingHostComplete is a read-only UI eligibility check. ExistingPlan keeps
// accepting resumable journals; completion is a separate installation property.
func ExistingHostComplete(loc Locations) (bool, error) {
	return existingHostComplete(loc, ExistingPlan, readJournal)
}

func existingHostComplete(loc Locations, readPlan func(Locations) (Plan, bool, error), readState func(string) (journal, error)) (bool, error) {
	p, exists, err := readPlan(loc)
	if err != nil || !exists {
		return false, err
	}
	j, err := readState(p.JournalFile)
	if os.IsNotExist(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	effective, err := effectiveJournalPlan(j)
	if err != nil {
		return false, err
	}
	if !reflect.DeepEqual(p, effective) {
		return false, errors.New("existing host completion journal changed during inspection")
	}
	return j.Version == 1 && j.Complete && j.Copied && j.TLS && j.Initialized && j.Installed, nil
}
