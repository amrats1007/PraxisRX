package config

import "testing"

func catalogFixture() Schedule {
	return Schedule{VisitTypes: []VisitType{{ID: "consult", NameAr: "كشف", NameEn: "Consult", PriceMinor: 10000, Enabled: true}}}
}

func TestVisitCatalogValidationIsIndependentOfScheduling(t *testing.T) {
	negative := -1
	s := catalogFixture()
	s.WeeklyHours = []DayHours{}
	s.DailyLimits = []DayVisitLimits{{Day: 8, Normal: &negative}}
	s.PortalLimits = &PortalBookingLimits{Daily: &negative}
	if err := s.ValidateVisitCatalog(); err != nil {
		t.Fatalf("visit identity and prices depend on absent hours, duration or booking limits: %v", err)
	}
	if err := s.Validate(); err == nil {
		t.Fatal("full schedule validation accepted absent clinic hours")
	}
	s.WeeklyHours = []DayHours{{Day: 0, Opens: "09:00", Closes: "18:00"}}
	s.DailyLimits, s.PortalLimits = nil, nil
	if err := s.Validate(); err == nil {
		t.Fatal("full schedule validation accepted a zero visit duration")
	}
	s.VisitTypes[0].DurationMinutes = 20
	if err := s.Validate(); err != nil {
		t.Fatalf("valid full schedule rejected after catalog validation extraction: %v", err)
	}
}

func TestVisitCatalogValidationRetainsIdentityAndFeeRules(t *testing.T) {
	negativePrice := int64(-1)
	for _, tc := range []struct {
		name string
		edit func(*Schedule)
	}{
		{"blank identifier", func(s *Schedule) { s.VisitTypes[0].ID = "  " }},
		{"duplicate identifier", func(s *Schedule) { s.VisitTypes = append(s.VisitTypes, s.VisitTypes[0]) }},
		{"blank Arabic name", func(s *Schedule) { s.VisitTypes[0].NameAr = " " }},
		{"blank English name", func(s *Schedule) { s.VisitTypes[0].NameEn = " " }},
		{"negative normal fee", func(s *Schedule) { s.VisitTypes[0].PriceMinor = -1 }},
		{"negative urgent fee", func(s *Schedule) { s.VisitTypes[0].UrgentPriceMinor = &negativePrice }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := catalogFixture()
			tc.edit(&s)
			if err := s.ValidateVisitCatalog(); err == nil {
				t.Fatal("invalid visit identity or fee accepted")
			}
			s.WeeklyHours = []DayHours{{Day: 0, Opens: "09:00", Closes: "18:00"}}
			for i := range s.VisitTypes {
				s.VisitTypes[i].DurationMinutes = 20
			}
			if err := s.Validate(); err == nil {
				t.Fatal("full schedule validation no longer enforces the catalog rules")
			}
		})
	}
}

func TestVisitCatalogDoesNotRestrictDuration(t *testing.T) {
	for _, duration := range []int{-1, 0, 1, 5, 240, 241} {
		s := catalogFixture()
		s.VisitTypes[0].DurationMinutes = duration
		s.VisitTypes[0].UrgentDurationMinutes = duration
		if err := s.ValidateVisitCatalog(); err != nil {
			t.Errorf("duration %d blocked the visit catalog: %v", duration, err)
		}
	}
}
