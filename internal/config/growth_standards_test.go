package config_test

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/config"
)

const validGrowth = `{"defaultReference":"custom-example","defaultMetric":"weight","references":[{"id":"custom-example","nameAr":"مرجع تجريبي","nameEn":"Synthetic reference","source":"Synthetic test data","edition":"1","enabled":true,"tables":[{"id":"table-a","metric":"weight","sex":"male","posture":"","rows":[{"id":"row-a","age":0,"p3":2,"p10":3,"p50":4,"p90":5,"p97":6},{"id":"row-b","age":12,"p3":4,"p10":5,"p50":6,"p90":7,"p97":8}]}]}]}`

func TestGrowthStandardsRejectsInvalidClinicalTablesAndMetadata(t *testing.T) {
	for _, test := range []struct {
		name string
		edit func(map[string]any, map[string]any, map[string]any, map[string]any)
	}{
		{"unknown default reference", func(v, ref, table, row map[string]any) { v["defaultReference"] = "unknown" }},
		{"disabled default reference", func(v, ref, table, row map[string]any) { ref["enabled"] = false }},
		{"missing enabled", func(v, ref, table, row map[string]any) { v["defaultReference"] = "who"; delete(ref, "enabled") }},
		{"null enabled", func(v, ref, table, row map[string]any) { v["defaultReference"] = "who"; ref["enabled"] = nil }},
		{"unknown metric", func(v, ref, table, row map[string]any) { v["defaultMetric"] = "temperature" }},
		{"null references", func(v, ref, table, row map[string]any) { v["references"] = nil }},
		{"missing age", func(v, ref, table, row map[string]any) { delete(row, "age") }},
		{"null age", func(v, ref, table, row map[string]any) { row["age"] = nil }},
		{"negative age", func(v, ref, table, row map[string]any) { row["age"] = -0.1 }},
		{"age above twenty years", func(v, ref, table, row map[string]any) { table["rows"].([]any)[1].(map[string]any)["age"] = 240.1 }},
		{"duplicate age", func(v, ref, table, row map[string]any) { table["rows"].([]any)[1].(map[string]any)["age"] = 0 }},
		{"descending age", func(v, ref, table, row map[string]any) { row["age"] = 24 }},
		{"missing centile", func(v, ref, table, row map[string]any) { delete(row, "p3") }},
		{"zero centile", func(v, ref, table, row map[string]any) { row["p3"] = 0 }},
		{"negative centile", func(v, ref, table, row map[string]any) { row["p3"] = -1 }},
		{"unordered centiles", func(v, ref, table, row map[string]any) { row["p50"] = 6.1 }},
		{"missing row identity", func(v, ref, table, row map[string]any) { delete(row, "id") }},
		{"long identity", func(v, ref, table, row map[string]any) { row["id"] = strings.Repeat("x", 81) }},
		{"duplicate identity across levels", func(v, ref, table, row map[string]any) { row["id"] = table["id"] }},
		{"duplicate row identity", func(v, ref, table, row map[string]any) { table["rows"].([]any)[1].(map[string]any)["id"] = row["id"] }},
		{"builtin override", func(v, ref, table, row map[string]any) { ref["id"], v["defaultReference"] = "who", "who" }},
		{"empty custom suffix", func(v, ref, table, row map[string]any) { ref["id"], v["defaultReference"] = "custom-", "custom-" }},
		{"missing name", func(v, ref, table, row map[string]any) { ref["nameAr"], ref["nameEn"] = " ", "" }},
		{"long name", func(v, ref, table, row map[string]any) { ref["nameAr"] = strings.Repeat("ا", 121) }},
		{"long source", func(v, ref, table, row map[string]any) { ref["source"] = strings.Repeat("x", 1001) }},
		{"long edition", func(v, ref, table, row map[string]any) { ref["edition"] = strings.Repeat("x", 121) }},
		{"unknown sex", func(v, ref, table, row map[string]any) { table["sex"] = "unknown" }},
		{"unknown table metric", func(v, ref, table, row map[string]any) { table["metric"] = "temperature" }},
		{"height needs posture", func(v, ref, table, row map[string]any) { table["metric"] = "height" }},
		{"weight disallows posture", func(v, ref, table, row map[string]any) { table["posture"] = "standing" }},
		{"unknown units", func(v, ref, table, row map[string]any) { table["unit"] = "lb" }},
		{"empty tables", func(v, ref, table, row map[string]any) { ref["tables"] = []any{} }},
		{"one row", func(v, ref, table, row map[string]any) { table["rows"] = table["rows"].([]any)[:1] }},
	} {
		t.Run(test.name, func(t *testing.T) {
			v := growthObject(t)
			ref := v["references"].([]any)[0].(map[string]any)
			table := ref["tables"].([]any)[0].(map[string]any)
			row := table["rows"].([]any)[0].(map[string]any)
			test.edit(v, ref, table, row)
			raw, err := json.Marshal(v)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = config.ParseGrowthStandards(raw); err == nil {
				t.Fatalf("invalid configuration accepted: %s", raw)
			}
		})
	}
	for _, raw := range []string{"null", "{}", validGrowth + " {}", strings.Replace(validGrowth, `"p3":2`, `"p3":1e999`, 1), strings.Replace(validGrowth, `"p3":2`, `"p3":NaN`, 1)} {
		if _, err := config.ParseGrowthStandards(json.RawMessage(raw)); err == nil {
			t.Fatalf("malformed configuration accepted: %s", raw)
		}
	}
}

func TestGrowthStandardsAcceptsBirthTiedCentilesAndDisjointSegments(t *testing.T) {
	for _, metric := range []string{"weight", "height", "headCircumference", "bmi"} {
		for _, sex := range []string{"male", "female"} {
			v := growthObject(t)
			ref := v["references"].([]any)[0].(map[string]any)
			table := ref["tables"].([]any)[0].(map[string]any)
			table["metric"], table["sex"] = metric, sex
			if metric == "height" {
				table["posture"] = "recumbent"
			}
			table["rows"].([]any)[0].(map[string]any)["p10"] = float64(2)
			for _, start := range []float64{12, 13} {
				segment := map[string]any{"id": "table-segment", "metric": metric, "sex": sex, "posture": table["posture"], "rows": []any{
					map[string]any{"id": "row-segment-a", "age": start, "p3": 2, "p10": 3, "p50": 4, "p90": 5, "p97": 6},
					map[string]any{"id": "row-segment-b", "age": 240, "p3": 2, "p10": 3, "p50": 4, "p90": 5, "p97": 6},
				}}
				ref["tables"] = []any{table, segment}
				raw, _ := json.Marshal(v)
				if _, err := config.ParseGrowthStandards(raw); err != nil {
					t.Fatalf("valid %s/%s segments rejected: %v", metric, sex, err)
				}
				segment["rows"].([]any)[0].(map[string]any)["age"] = 11.9
				raw, _ = json.Marshal(v)
				if _, err := config.ParseGrowthStandards(raw); err == nil {
					t.Fatal("overlapping segments accepted")
				}
			}
		}
	}
	for _, reference := range []string{"who", "cdc"} {
		value, err := config.ParseGrowthStandards(json.RawMessage(`{"defaultReference":"` + reference + `","defaultMetric":"bmi","references":[]}`))
		if err != nil || value.DefaultReference != reference {
			t.Fatalf("official default rejected: %+v %v", value, err)
		}
	}
}

func TestGrowthStandardsEnforcesCollectionCaps(t *testing.T) {
	for _, test := range []struct {
		refs, tables, rows int
		valid              bool
	}{{20, 1, 2, true}, {1, 32, 2, true}, {1, 1, 1000, true}, {10, 1, 1000, true}, {21, 1, 2, false}, {1, 33, 2, false}, {1, 1, 1001, false}, {11, 1, 1000, false}} {
		value := map[string]any{"defaultReference": "who", "defaultMetric": "weight", "references": []any{}}
		refs := []any{}
		for r := 0; r < test.refs; r++ {
			tables := []any{}
			for n := 0; n < test.tables; n++ {
				rows := []any{}
				for i := 0; i < test.rows; i++ {
					age := float64(i) * 240 / float64(test.rows-1)
					if test.tables > 1 {
						age = float64(n*7 + i*6)
					}
					rows = append(rows, map[string]any{"id": fmt.Sprintf("r-%d-%d-%d", r, n, i), "age": age, "p3": 1, "p10": 2, "p50": 3, "p90": 4, "p97": 5})
				}
				tables = append(tables, map[string]any{"id": fmt.Sprintf("t-%d-%d", r, n), "metric": "weight", "sex": "male", "posture": "", "rows": rows})
			}
			refs = append(refs, map[string]any{"id": fmt.Sprintf("custom-%d", r), "nameEn": "Synthetic", "nameAr": "", "enabled": true, "source": "", "edition": "", "tables": tables})
		}
		value["references"] = refs
		raw, _ := json.Marshal(value)
		if _, err := config.ParseGrowthStandards(raw); (err == nil) != test.valid {
			t.Fatalf("collection cap result incorrect: %+v error=%v", test, err)
		}
	}
}

func growthObject(t *testing.T) map[string]any {
	t.Helper()
	var v map[string]any
	if err := json.Unmarshal([]byte(validGrowth), &v); err != nil {
		t.Fatal(err)
	}
	return v
}
