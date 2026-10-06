package operations

import (
	"testing"
	"time"
	_ "time/tzdata"
)

func TestSpringTransitionRetainsRequestedCairoClinicDate(t *testing.T) {
	day, err := clinicDay("2026-04-24")
	if err != nil {
		t.Fatal(err)
	}
	if got := day.Format("2006-01-02"); got != "2026-04-24" {
		t.Fatalf("Cairo date drifted to %s when midnight is skipped", got)
	}
	loc, _ := time.LoadLocation("Africa/Cairo")
	if day.Location() != loc && day.Location().String() != "Africa/Cairo" {
		t.Fatal("Cairo civil date not retained")
	}
}
