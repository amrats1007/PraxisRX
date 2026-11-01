package documents

import (
	"encoding/json"
	"testing"
)

func TestPrescriptionTemplateRequestedTestEditsPersistAfterReload(t *testing.T) {
	h := fixture(t)
	l := flowLayout(t, 1, "none")
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Prescription", "body": l}))
	dataID(t, h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic print fixture"}))
	dataID(t, h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2}))
	raw, err := json.Marshal(l)
	if err != nil {
		t.Fatal(err)
	}
	var edited map[string]any
	if err := json.Unmarshal(raw, &edited); err != nil {
		t.Fatal(err)
	}
	edited["prescriptionStyle"].(map[string]any)["tests"] = map[string]any{"position": "before_medicines", "showTitle": true, "title": "Requested investigations", "showInstructions": true, "marker": "number", "separator": "solid", "spacing": 6, "testsPerRow": 2, "nameLanguage": "en"}
	edited["fields"] = append(edited["fields"].([]any), map[string]any{"id": "tests", "key": "tests", "x": 15, "y": 130, "width": 118, "height": 20, "font": "Amiri", "fontSize": 14, "alignment": "right", "rtl": true, "visible": true})
	for _, position := range []string{"before_medicines", "after_instructions"} {
		edited["prescriptionStyle"].(map[string]any)["tests"].(map[string]any)["position"] = position
		version := 1
		if position == "before_medicines" {
			version = 3
		}
		id = dataID(t, h.call("staff", "POST", "print-templates/"+id+"/draft", map[string]any{"version": version, "name": "Edited prescription", "body": edited}))
		w := h.call("staff", "GET", "print-templates", nil)
		if w.Code != 200 {
			t.Fatalf("reload: %d %s", w.Code, w.Body.String())
		}
		var response struct {
			Data []struct {
				ID     string         `json:"id"`
				Name   string         `json:"name"`
				Status string         `json:"status"`
				Body   map[string]any `json:"body"`
			} `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		found := false
		for _, row := range response.Data {
			if row.ID != id {
				continue
			}
			found = true
			style := row.Body["prescriptionStyle"].(map[string]any)["tests"].(map[string]any)
			if row.Status != "draft" || row.Name != "Edited prescription" || style["position"] != position || style["title"] != "Requested investigations" || style["spacing"] != float64(6) || style["showInstructions"] != true || style["testsPerRow"] != float64(2) || style["nameLanguage"] != "en" {
				t.Fatalf("saved test formatting was not retained: %+v", row)
			}
			fields := row.Body["fields"].([]any)
			field := fields[len(fields)-1].(map[string]any)
			if field["key"] != "tests" || field["fontSize"] != float64(14) || field["visible"] != true || field["rtl"] != true {
				t.Fatalf("saved test typography was not retained: %+v", field)
			}
		}
		if !found {
			t.Fatal("saved revision missing after reload")
		}
	}
}
