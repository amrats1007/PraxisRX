package notifications

import "testing"

func TestRetiredVisibilityCommandsAreHistoricalLabelsOnly(t *testing.T) {
	for _, event := range Catalog() {
		if event.ID == "record.restrict" || event.ID == "test.restrict" {
			t.Fatal("retired visibility event is configurable", event.ID)
		}
	}
	for _, action := range []string{"record.restrict", "test.restrict"} {
		found := false
		for _, event := range catalogLabels() {
			found = found || event.ID == action
		}
		if !found {
			t.Fatal("historical visibility event lost its display label", action)
		}
	}
}
