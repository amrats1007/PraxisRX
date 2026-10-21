package config

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"strings"
	"unicode/utf8"
)

// GrowthStandards stores clinic defaults and separately identified custom data.
// WHO and CDC reference tables stay immutable in the application distribution.
type GrowthStandards struct {
	DefaultReference string            `json:"defaultReference"`
	DefaultMetric    string            `json:"defaultMetric"`
	References       []GrowthReference `json:"references"`
}

type GrowthReference struct {
	ID      string        `json:"id"`
	NameAr  string        `json:"nameAr"`
	NameEn  string        `json:"nameEn"`
	Source  string        `json:"source"`
	Edition string        `json:"edition"`
	Enabled *bool         `json:"enabled"`
	Tables  []GrowthTable `json:"tables"`
}

type GrowthTable struct {
	ID      string      `json:"id"`
	Metric  string      `json:"metric"`
	Sex     string      `json:"sex"`
	Posture string      `json:"posture"`
	Rows    []GrowthRow `json:"rows"`
}

type GrowthRow struct {
	ID  string   `json:"id"`
	Age *float64 `json:"age"` // Birth (0 months) is valid; absent/null is not.
	P3  float64  `json:"p3"`
	P10 float64  `json:"p10"`
	P50 float64  `json:"p50"`
	P90 float64  `json:"p90"`
	P97 float64  `json:"p97"`
}

func DefaultGrowthStandards() GrowthStandards {
	return GrowthStandards{DefaultReference: "who", DefaultMetric: "weight", References: []GrowthReference{}}
}

func ParseGrowthStandards(raw json.RawMessage) (GrowthStandards, error) {
	var value GrowthStandards
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&value); err != nil {
		return value, err
	}
	if decoder.Decode(new(any)) != io.EOF {
		return value, fmt.Errorf("unexpected growth standards content")
	}
	return value, value.Validate()
}

func (value GrowthStandards) Validate() error {
	invalid := func() error { return fmt.Errorf("invalid growth standards") }
	if !growthMetric(value.DefaultMetric) || value.References == nil || len(value.References) > 20 {
		return invalid()
	}
	defaultValid := value.DefaultReference == "who" || value.DefaultReference == "cdc"
	seen := map[string]bool{}
	validID := func(id string) bool {
		if id == "" || id != strings.TrimSpace(id) || utf8.RuneCountInString(id) > 80 || seen[id] {
			return false
		}
		seen[id] = true
		return true
	}
	totalRows := 0
	for _, reference := range value.References {
		if !validID(reference.ID) || !strings.HasPrefix(reference.ID, "custom-") || strings.TrimSpace(strings.TrimPrefix(reference.ID, "custom-")) == "" ||
			(strings.TrimSpace(reference.NameAr) == "" && strings.TrimSpace(reference.NameEn) == "") ||
			utf8.RuneCountInString(reference.NameAr) > 120 || utf8.RuneCountInString(reference.NameEn) > 120 ||
			utf8.RuneCountInString(reference.Source) > 1000 || utf8.RuneCountInString(reference.Edition) > 120 ||
			reference.Enabled == nil || len(reference.Tables) == 0 || len(reference.Tables) > 32 {
			return invalid()
		}
		if reference.ID == value.DefaultReference && *reference.Enabled {
			defaultValid = true
		}
		for i, table := range reference.Tables {
			if !validID(table.ID) || !growthMetric(table.Metric) || (table.Sex != "male" && table.Sex != "female") ||
				(table.Metric == "height" && table.Posture != "standing" && table.Posture != "recumbent") ||
				(table.Metric != "height" && table.Posture != "") || len(table.Rows) < 2 || len(table.Rows) > 1000 {
				return invalid()
			}
			totalRows += len(table.Rows)
			if totalRows > 10000 {
				return invalid()
			}
			previousAge := -1.0
			for _, row := range table.Rows {
				if !validID(row.ID) || row.Age == nil || !growthFinite(*row.Age) || *row.Age < 0 || *row.Age > 240 || *row.Age <= previousAge {
					return invalid()
				}
				previousAge = *row.Age
				previousCentile := 0.0
				for _, centile := range []float64{row.P3, row.P10, row.P50, row.P90, row.P97} {
					if !growthFinite(centile) || centile <= 0 || centile < previousCentile {
						return invalid()
					}
					previousCentile = centile
				}
			}
			for _, previous := range reference.Tables[:i] {
				if previous.Metric == table.Metric && previous.Sex == table.Sex && previous.Posture == table.Posture &&
					*table.Rows[0].Age < *previous.Rows[len(previous.Rows)-1].Age && *table.Rows[len(table.Rows)-1].Age > *previous.Rows[0].Age {
					return invalid()
				}
			}
		}
	}
	if !defaultValid {
		return invalid()
	}
	return nil
}

func growthMetric(metric string) bool {
	return metric == "weight" || metric == "height" || metric == "headCircumference" || metric == "bmi"
}

func growthFinite(value float64) bool { return !math.IsNaN(value) && !math.IsInf(value, 0) }
