package documents

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"sort"
	"time"
)

type LMSRow struct {
	Age    float64 `json:"age"`
	Length float64 `json:"length,omitempty"`
	L      float64 `json:"l"`
	M      float64 `json:"m"`
	S      float64 `json:"s"`
}
type LMSTable struct {
	Sex     string   `json:"sex"`
	Metric  string   `json:"metric"`
	Axis    string   `json:"axis,omitempty"`
	AgeUnit string   `json:"ageUnit"`
	Unit    string   `json:"unit"`
	Posture string   `json:"posture"`
	Rows    []LMSRow `json:"rows"`
}
type GrowthData struct {
	Tables []LMSTable `json:"tables"`
}
type Golden struct {
	Sex       string  `json:"sex"`
	Metric    string  `json:"metric"`
	Posture   string  `json:"posture"`
	Age       float64 `json:"age"`
	Length    float64 `json:"length,omitempty"`
	Value     float64 `json:"value"`
	Z         float64 `json:"z"`
	Tolerance float64 `json:"tolerance"`
}
type PackInput struct {
	Name      string     `json:"name"`
	Reference string     `json:"reference"`
	Version   string     `json:"version"`
	SourceURL string     `json:"sourceUrl"`
	Data      GrowthData `json:"data"`
	Checksum  string     `json:"checksum"`
	Fixtures  []Golden   `json:"fixtures"`
}

func (d GrowthData) Checksum() string {
	b, _ := json.Marshal(d)
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}
func ReferenceFor(dob, at time.Time) string {
	if at.Before(dob.AddDate(2, 0, 0)) {
		return "WHO"
	}
	return "CDC"
}
func (t LMSTable) domain(r LMSRow) float64 {
	if t.Metric == "weightForLength" {
		return r.Length
	}
	return r.Age
}

// Z requires the reference explicitly: WHO weight tails and CDC BMI have
// different clinical computation domains even when their tables share LMS.
func (t LMSTable) Z(reference string, age, value float64) (float64, error) {
	if reference != "WHO" && reference != "CDC" {
		return 0, fmt.Errorf("unknown growth reference")
	}
	if len(t.Rows) < 2 || !finite(age) || !finite(value) || value <= 0 || age < t.domain(t.Rows[0]) || age > t.domain(t.Rows[len(t.Rows)-1]) {
		return 0, fmt.Errorf("outside reference domain")
	}
	i := sort.Search(len(t.Rows), func(i int) bool { return t.domain(t.Rows[i]) >= age })
	a, b := t.Rows[i], t.Rows[i]
	if i > 0 && t.domain(a) != age {
		a = t.Rows[i-1]
	}
	q := 0.0
	if t.domain(a) != t.domain(b) {
		q = (age - t.domain(a)) / (t.domain(b) - t.domain(a))
	}
	l, m, s := a.L+q*(b.L-a.L), a.M+q*(b.M-a.M), a.S+q*(b.S-a.S)
	if m <= 0 || s <= 0 {
		return 0, fmt.Errorf("invalid LMS")
	}
	z := math.Log(value/m) / s
	if math.Abs(l) > 1e-12 {
		z = math.Expm1(l*math.Log(value/m)) / (l * s)
	}
	if !finite(z) {
		return 0, fmt.Errorf("invalid z score")
	}
	if math.Abs(math.Abs(z)-3) < 1e-12 {
		z = math.Copysign(3, z)
	}
	if reference == "WHO" && (t.Metric == "weight" || t.Metric == "weightForLength") && math.Abs(z) > 3 {
		boundary, adjacent := 3.0, 2.0
		if z < -3 {
			boundary, adjacent = -3, -2
		}
		cutoff, err := inverseLMS(l, m, s, boundary)
		if err != nil {
			return 0, err
		}
		inner, err := inverseLMS(l, m, s, adjacent)
		if err != nil {
			return 0, err
		}
		distance := math.Abs(cutoff - inner)
		if !finite(distance) || distance <= 0 {
			return 0, fmt.Errorf("invalid WHO tail distance")
		}
		z = boundary + (value-cutoff)/distance
		if !finite(z) {
			return 0, fmt.Errorf("invalid WHO tail z score")
		}
	}
	if reference == "CDC" && t.Metric == "bmi" {
		if math.Abs(z-cdcBMIMaxLMSZ) < 1e-12 {
			z = cdcBMIMaxLMSZ
		}
		if z > cdcBMIMaxLMSZ {
			return 0, fmt.Errorf("cdc_extended_bmi_reference_required")
		}
	}
	return z, nil
}

const cdcBMIMaxLMSZ = 1.8807936081512509 // Standard normal 97th percentile.

func inverseLMS(l, m, s, z float64) (float64, error) {
	v := m * math.Exp(s*z)
	if math.Abs(l) > 1e-12 {
		if 1+l*s*z <= 0 {
			return 0, fmt.Errorf("invalid LMS inverse domain")
		}
		v = m * math.Exp(math.Log1p(l*s*z)/l)
	}
	if !finite(v) || v <= 0 {
		return 0, fmt.Errorf("invalid LMS inverse value")
	}
	return v, nil
}

func growthPercentile(reference string, z float64) (*float64, string) {
	if reference == "WHO" && math.Abs(z) > 3 {
		return nil, "who_percentile_outside_supported_range"
	}
	p := 100 * .5 * (1 + math.Erf(z/math.Sqrt2))
	return &p, ""
}

func growthBands(cdcBMI bool) []map[string]float64 {
	zs := []float64{-3, -2, -1, 0, 1, 2, 3}
	if cdcBMI {
		zs = []float64{-3, -2, -1, 0, 1, 1.6448536269514722, cdcBMIMaxLMSZ}
	}
	bands := make([]map[string]float64, 0, len(zs))
	for _, z := range zs {
		bands = append(bands, map[string]float64{"z": z, "percentile": 100 * .5 * (1 + math.Erf(z/math.Sqrt2))})
	}
	return bands
}
func finite(f float64) bool { return !math.IsNaN(f) && !math.IsInf(f, 0) }
func (p PackInput) Validate(goldens bool) error {
	u, err := url.Parse(p.SourceURL)
	if err != nil || u.Scheme != "https" || u.Host == "" || p.Name == "" || p.Version == "" || (p.Reference != "WHO" && p.Reference != "CDC") || len(p.Data.Tables) == 0 || len(p.Data.Tables) > 30 || p.Checksum != p.Data.Checksum() {
		return fmt.Errorf("invalid reference metadata or checksum")
	}
	seen := map[string]bool{}
	for _, t := range p.Data.Tables {
		key := t.Sex + "/" + t.Metric + "/" + t.Posture
		if seen[key] || (t.Sex != "male" && t.Sex != "female") || len(t.Rows) < 2 || len(t.Rows) > 4000 {
			return fmt.Errorf("invalid table")
		}
		seen[key] = true
		if t.Metric == "weightForLength" {
			if t.Axis != "lengthCm" || t.AgeUnit != "" || p.Reference != "WHO" {
				return fmt.Errorf("WHO weight-for-length requires recumbent length axis")
			}
		} else if t.AgeUnit != "days" || (t.Axis != "" && t.Axis != "ageDays") {
			return fmt.Errorf("age table requires days axis")
		}
		switch t.Metric {
		case "weight":
			if t.Unit != "kg" || t.Posture != "none" {
				return fmt.Errorf("weight units")
			}
		case "weightForLength":
			if t.Unit != "kg" || t.Posture != "recumbent" {
				return fmt.Errorf("weight-for-length units/posture")
			}
		case "height":
			if t.Unit != "cm" || (t.Posture != "recumbent" && t.Posture != "standing") {
				return fmt.Errorf("height units/posture")
			}
		case "headCircumference":
			if t.Unit != "cm" || t.Posture != "none" {
				return fmt.Errorf("head circumference units")
			}
		case "bmi":
			if t.Unit != "kg/m2" || t.Posture != "none" || p.Reference != "CDC" {
				return fmt.Errorf("BMI units")
			}
		default:
			return fmt.Errorf("unsupported metric")
		}
		last := -1.0
		for _, r := range t.Rows {
			x := t.domain(r)
			if !finite(x) || !finite(r.L) || !finite(r.M) || !finite(r.S) || x < 0 || x <= last || r.M <= 0 || r.S <= 0 || x > 36525 {
				return fmt.Errorf("invalid LMS domain")
			}
			if t.Metric == "weightForLength" && (x < 45 || x > 110 || r.Age != 0) {
				return fmt.Errorf("weight-for-length outside 45 to 110 cm domain")
			}
			if t.Metric != "weightForLength" && r.Length != 0 {
				return fmt.Errorf("age table contains length axis")
			}
			last = x
			if p.Reference == "WHO" && (t.Metric == "weight" || t.Metric == "weightForLength") {
				for _, z := range []float64{-3, -2, 2, 3} {
					if _, err := inverseLMS(r.L, r.M, r.S, z); err != nil {
						return fmt.Errorf("invalid WHO tail reference domain")
					}
				}
			}
		}
		if goldens {
			count := 0
			hasMedian, hasNonzero, hasLowerTail, hasUpperTail := false, false, false, false
			for _, g := range p.Fixtures {
				if g.Sex != t.Sex || g.Metric != t.Metric || g.Posture != t.Posture {
					continue
				}
				if !finite(g.Z) || !finite(g.Tolerance) || g.Tolerance <= 0 || g.Tolerance > .005 {
					return fmt.Errorf("invalid golden tolerance")
				}
				x := g.Age
				if t.Metric == "weightForLength" {
					x = g.Length
				}
				z, err := t.Z(p.Reference, x, g.Value)
				if err != nil || math.Abs(z-g.Z) > g.Tolerance {
					return fmt.Errorf("golden fixture mismatch")
				}
				count++
				hasMedian = hasMedian || math.Abs(g.Z) < 1e-8
				hasNonzero = hasNonzero || (math.Abs(g.Z) > .1 && math.Abs(g.Z) <= 3)
				hasLowerTail = hasLowerTail || g.Z < -3
				hasUpperTail = hasUpperTail || g.Z > 3
			}
			if count < 2 || !hasMedian || !hasNonzero {
				return fmt.Errorf("each table requires independent median and nonmedian fixtures")
			}
			if p.Reference == "WHO" && (t.Metric == "weight" || t.Metric == "weightForLength") && (!hasLowerTail || !hasUpperTail) {
				return fmt.Errorf("WHO weight tables require independent lower and upper tail fixtures")
			}
		}
	}
	return nil
}
