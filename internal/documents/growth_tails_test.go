package documents

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"math"
	"strings"
	"testing"
)

// Analytically solvable synthetic curves, never production reference data.
func TestWHOAdjustedWeightTailsAndReferenceSeparation(t *testing.T) {
	for _, metric := range []string{"weight", "weightForLength"} {
		table := LMSTable{Metric: metric, Rows: []LMSRow{{Age: 0, Length: 45, L: 0, M: 10, S: math.Log(2)}, {Age: 100, Length: 110, L: 0, M: 10, S: math.Log(2)}}}
		axis := 50.0
		for _, tc := range []struct{ value, who, cdc float64 }{{10, 0, 0}, {20, 1, 1}, {80, 3, 3}, {120, 4, math.Log2(12)}, {160, 5, 4}, {1.25, -3, -3}, {.625, -3.5, -4}} {
			who, err := table.Z("WHO", axis, tc.value)
			if err != nil || math.Abs(who-tc.who) > 1e-10 {
				t.Fatalf("%s WHO value%g: %g %v", metric, tc.value, who, err)
			}
			cdc, err := table.Z("CDC", axis, tc.value)
			if err != nil || math.Abs(cdc-tc.cdc) > 1e-10 {
				t.Fatalf("%s CDC raw LMS changed: %g %v", metric, cdc, err)
			}
		}
	}
	// Non-weight WHO indicators retain their ordinary LMS z calculation.
	table := LMSTable{Metric: "headCircumference", Rows: []LMSRow{{Age: 0, L: 0, M: 10, S: math.Log(2)}, {Age: 100, L: 0, M: 10, S: math.Log(2)}}}
	if z, err := table.Z("WHO", 50, 160); err != nil || z != 4 {
		t.Fatalf("non-weight z changed: %g %v", z, err)
	}
}

func TestCDCBMIBeyond97RequiresExtendedMethod(t *testing.T) {
	table := LMSTable{Metric: "bmi", Rows: []LMSRow{{Age: 731, L: 1, M: 20, S: .1}, {Age: 3000, L: 1, M: 20, S: .1}}}
	if z, err := table.Z("CDC", 1000, 22); err != nil || math.Abs(z-1) > 1e-12 {
		t.Fatal("ordinary BMI LMS changed")
	}
	if _, err := table.Z("CDC", 1000, 24); err == nil || err.Error() != "cdc_extended_bmi_reference_required" {
		t.Fatalf("extreme BMI fabricated: %v", err)
	}
	if _, err := table.Z("CDC", 1000, 20*(1+.1*1.8807936081512509)); err != nil {
		t.Fatal("97th percentile boundary rejected", err)
	}
}

func TestWHOAdjustedNonzeroLAnalyticalTails(t *testing.T) {
	// L=-1 gives Q(z)=10/(1-.1*z), so all expected distances are rational.
	table := LMSTable{Metric: "weight", Rows: []LMSRow{{Age: 0, L: -1, M: 10, S: .1}, {Age: 100, L: -1, M: 10, S: .1}}}
	for _, tc := range []struct{ value, want float64 }{{225.0 / 14, 4}, {275.0 / 39, -4}, {100.0 / 7, 3}, {100.0 / 13, -3}, {12.5, 2}} {
		got, err := table.Z("WHO", 50, tc.value)
		if err != nil || math.Abs(got-tc.want) > 1e-12 {
			t.Fatalf("nonlinear tail %g: %g %v", tc.value, got, err)
		}
	}
}

func TestWHOActivationRequiresIndependentBothTailFixtures(t *testing.T) {
	for _, metric := range []string{"weight", "weightForLength"} {
		table := LMSTable{Sex: "male", Metric: metric, AgeUnit: "days", Unit: "kg", Posture: "none", Rows: []LMSRow{{Age: 0, L: 0, M: 10, S: math.Log(2)}, {Age: 700, L: 0, M: 10, S: math.Log(2)}}}
		axis := 50.0
		if metric == "weightForLength" {
			table.Axis = "lengthCm"
			table.AgeUnit = ""
			table.Posture = "recumbent"
			table.Rows[0].Age = 0
			table.Rows[1].Age = 0
			table.Rows[0].Length = 45
			table.Rows[1].Length = 110
		}
		fixture := func(value, z float64) Golden {
			g := Golden{Sex: "male", Metric: metric, Posture: table.Posture, Age: axis, Value: value, Z: z, Tolerance: .001}
			if metric == "weightForLength" {
				g.Age = 0
				g.Length = axis
			}
			return g
		}
		p := PackInput{Name: "Synthetic analytical tail fixture only", Reference: "WHO", Version: "test", SourceURL: "https://example.org/test", Data: GrowthData{Tables: []LMSTable{table}}, Fixtures: []Golden{fixture(10, 0), fixture(20, 1)}}
		p.Checksum = p.Data.Checksum()
		if p.Validate(true) == nil {
			t.Fatal("WHO pack without tail goldens approved")
		}
		p.Fixtures = append(p.Fixtures, fixture(160, 5), fixture(.625, -3.5))
		if err := p.Validate(true); err != nil {
			t.Fatal("reference-aware tail goldens rejected", err)
		}
		p.Fixtures[2].Z = 4 // Raw LMS result conflicts with WHO fixed-distance rule.
		if p.Validate(true) == nil {
			t.Fatal("raw-LMS tail fixture approved as WHO")
		}
	}
}

func TestGrowthSuppressesUnsupportedPercentilesAndExtremeBMI(t *testing.T) {
	h := fixture(t)
	// Linear fixtures have independently exact tail values: (value-10)/1.
	who := PackInput{Name: "Synthetic tail endpoint fixture only", Reference: "WHO", Version: "test", SourceURL: "https://example.org/test", Data: GrowthData{Tables: []LMSTable{
		{Sex: "male", Metric: "weight", AgeUnit: "days", Unit: "kg", Posture: "none", Rows: []LMSRow{{Age: 0, L: 1, M: 10, S: .1}, {Age: 730, L: 1, M: 10, S: .1}}},
		{Sex: "male", Metric: "height", AgeUnit: "days", Unit: "cm", Posture: "recumbent", Rows: []LMSRow{{Age: 0, L: 1, M: 50, S: .1}, {Age: 730, L: 1, M: 50, S: .1}}},
		{Sex: "male", Metric: "headCircumference", AgeUnit: "days", Unit: "cm", Posture: "none", Rows: []LMSRow{{Age: 0, L: 1, M: 40, S: .1}, {Age: 730, L: 1, M: 40, S: .1}}},
	}}, Fixtures: []Golden{{Sex: "male", Metric: "weight", Posture: "none", Age: 10, Value: 10, Z: 0, Tolerance: .001}, {Sex: "male", Metric: "weight", Posture: "none", Age: 20, Value: 11, Z: 1, Tolerance: .001}, {Sex: "male", Metric: "weight", Posture: "none", Age: 30, Value: 14, Z: 4, Tolerance: .001}, {Sex: "male", Metric: "weight", Posture: "none", Age: 30, Value: 6, Z: -4, Tolerance: .001}, {Sex: "male", Metric: "height", Posture: "recumbent", Age: 10, Value: 50, Z: 0, Tolerance: .001}, {Sex: "male", Metric: "height", Posture: "recumbent", Age: 20, Value: 55, Z: 1, Tolerance: .001}, {Sex: "male", Metric: "headCircumference", Posture: "none", Age: 10, Value: 40, Z: 0, Tolerance: .001}, {Sex: "male", Metric: "headCircumference", Posture: "none", Age: 20, Value: 44, Z: 1, Tolerance: .001}}}
	cdc := PackInput{Name: "Synthetic regular BMI fixture only", Reference: "CDC", Version: "test", SourceURL: "https://example.org/test", Data: GrowthData{Tables: []LMSTable{{Sex: "male", Metric: "bmi", AgeUnit: "days", Unit: "kg/m2", Posture: "none", Rows: []LMSRow{{Age: 731, L: 1, M: 20, S: .1}, {Age: 3000, L: 1, M: 20, S: .1}}}}}, Fixtures: []Golden{{Sex: "male", Metric: "bmi", Posture: "none", Age: 731, Value: 20, Z: 0, Tolerance: .001}, {Sex: "male", Metric: "bmi", Posture: "none", Age: 3000, Value: 22, Z: 1, Tolerance: .001}}}
	for _, p := range []PackInput{who, cdc} {
		p.Checksum = p.Data.Checksum()
		id := dataID(t, h.call("staff", "POST", "growth-packs", p))
		for _, action := range []string{"validate", "activate"} {
			if w := h.call("staff", "POST", "growth-packs/"+id+"/"+action, map[string]string{"checksum": p.Checksum}); w.Code != 200 {
				t.Fatal(w.Body.String())
			}
		}
	}
	if _, err := h.s.e.DB.Exec("INSERT INTO settings(key,value,updated_at) VALUES('growth.optionalMetrics','[\"headCircumference\",\"bmi\"]',?)", core.Now()); err != nil {
		t.Fatal(err)
	}
	for _, v := range []struct {
		id, stamp string
		obs       map[string]any
	}{{"who-upper", "2025-01-01T10:00:00Z", map[string]any{"weight": Observation{Value: 14, Unit: "kg"}, "height": Observation{Value: 70, Unit: "cm", Posture: "recumbent"}, "headCircumference": Observation{Value: 56, Unit: "cm"}}}, {"who-lower", "2025-01-02T10:00:00Z", map[string]any{"weight": Observation{Value: 6, Unit: "kg"}}}, {"who-boundary", "2025-01-03T10:00:00Z", map[string]any{"weight": Observation{Value: 13, Unit: "kg"}}}, {"cdc-bmi", "2026-02-01T10:00:00Z", map[string]any{"bmi": Observation{Value: 24, Unit: "kg/m2"}}}} {
		if _, err := h.s.e.DB.Exec("INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,created_at) VALUES(?,'patient','examination','normal',?,?,1,'[]',?,?)", v.id, v.stamp, v.stamp, core.JSON(v.obs), v.stamp); err != nil {
			t.Fatal(err)
		}
	}
	w := h.call("staff", "GET", "patients/patient/growth", nil)
	var out struct {
		Data struct {
			Points       []GrowthPoint             `json:"points"`
			Capabilities map[string]map[string]any `json:"capabilities"`
			Bands        []map[string]float64      `json:"bands"`
		}
	}
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil {
		t.Fatal(w.Body.String())
	}
	seen := 0
	for _, p := range out.Data.Points {
		if strings.HasPrefix(p.VisitID, "who-") && p.Metric != "weightForLength" {
			seen++
			if p.Z == nil {
				t.Fatal("WHO z missing", p)
			}
			if p.VisitID == "who-boundary" {
				if p.Percentile == nil {
					t.Fatal("boundary percentile suppressed")
				}
			} else if p.Percentile != nil || p.PercentileUnavailable != "who_percentile_outside_supported_range" {
				t.Fatal("unsupported WHO percentile emitted", p)
			}
		}
		if p.VisitID == "cdc-bmi" {
			seen++
			if p.Z != nil || p.Percentile != nil || p.Unavailable != "cdc_extended_bmi_reference_required" {
				t.Fatal("extreme CDC BMI reported", p)
			}
		}
	}
	if seen != 6 {
		t.Fatalf("missing endpoint cases: %d", seen)
	}
	if out.Data.Capabilities["bmi"]["maximumSupportedPercentile"] != float64(97) || out.Data.Capabilities["bmi"]["extendedBMISupported"] != false {
		t.Fatal("missing actionable BMI capability limit")
	}
	for _, band := range out.Data.Bands {
		if band["percentile"] > 97+1e-10 {
			t.Fatal("global plot emits unsupported CDC BMI curve", band)
		}
	}
}
