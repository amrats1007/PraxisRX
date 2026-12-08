package documents

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func listedTemplateIDs(t *testing.T, h *harness) map[string]bool {
	t.Helper()
	w := h.call("staff", "GET", "print-templates", nil)
	if w.Code != 200 {
		t.Fatalf("list: %d %s", w.Code, w.Body.String())
	}
	var response struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	ids := map[string]bool{}
	for _, row := range response.Data {
		ids[row.ID] = true
	}
	return ids
}

func TestPrintTemplateDeleteHidesDraftAndPublishedLayouts(t *testing.T) {
	h := fixture(t)
	l := flowLayout(t, 1, "none")
	draft := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Draft", "body": l}))
	published := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Published", "body": l}))
	dataID(t, h.call("staff", "POST", "print-templates/"+published+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic print fixture"}))
	dataID(t, h.call("staff", "POST", "print-templates/"+published+"/publish", map[string]any{"version": 2}))

	if w := h.call("staff", "POST", "print-templates/"+draft+"/delete", map[string]any{"version": 9}); w.Code != 409 {
		t.Fatalf("stale delete: %d %s", w.Code, w.Body.String())
	}
	dataID(t, h.call("staff", "POST", "print-templates/"+draft+"/delete", map[string]any{"version": 1}))
	dataID(t, h.call("staff", "POST", "print-templates/"+published+"/delete", map[string]any{"version": 3}))
	ids := listedTemplateIDs(t, h)
	if ids[draft] || ids[published] {
		t.Fatalf("deleted layouts are still listed: %v", ids)
	}
	if w := h.call("staff", "POST", "print-templates/"+draft+"/delete", map[string]any{"version": 2}); w.Code != 404 {
		t.Fatalf("repeated delete: %d %s", w.Code, w.Body.String())
	}
	if w := h.call("staff", "POST", "print-templates/"+published+"/draft", map[string]any{"version": 4, "name": "Revived", "body": l}); w.Code != 404 {
		t.Fatalf("revision from deleted layout: %d %s", w.Code, w.Body.String())
	}
}

func TestPrescriptionDashMarkersAndFieldWeight(t *testing.T) {
	if got := medicineMarkerPrefix(PrescriptionStyle{Marker: "dash"}, 0); got != "- " {
		t.Fatalf("medicine dash marker = %q", got)
	}
	l := flowLayout(t, 1, "none")
	l.PrescriptionStyle.Marker = "dash"
	if err := l.Validate(); err != nil {
		t.Fatalf("dash marker rejected: %v", err)
	}
	if err := (PrescriptionTestStyle{Marker: "dash", Position: "after_medicines", TestsPerRow: 1, Separator: "none"}).validate(); err != nil {
		t.Fatalf("tests dash marker rejected: %v", err)
	}
	medicines := []PrescriptionMedicine{{Name: "Synthetic syrup", Amount: "5", Unit: "ml"}}
	_, regular, err := Render(l, map[string]string{}, medicines)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(regular, "stroke-linejoin") {
		t.Fatal("regular weight drew a synthetic bold stroke")
	}
	for i := range l.Fields {
		if l.Fields[i].Key == "medicines" {
			l.Fields[i].FontWeight = "bold"
		}
	}
	_, bold, err := Render(l, map[string]string{}, medicines)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(bold, "stroke-linejoin") {
		t.Fatal("bold weight did not draw a synthetic bold stroke")
	}
	l.Fields[0].FontWeight = "heavy"
	if l.Validate() == nil {
		t.Fatal("unknown font weight accepted")
	}
}

func TestPrescriptionPatientFieldsUseRecordedPatientData(t *testing.T) {
	h := fixture(t)
	if _, err := h.s.e.DB.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,created_at) VALUES('weight-visit','patient','consult','normal','2026-11-14T12:00:00Z','2026-11-14T12:00:00Z',1,'[]','{"weight":{"value":12.5,"unit":"kg"}}','2026-11-14T12:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	l := flowLayout(t, 1, "none")
	l.Fields = append(l.Fields,
		Field{ID: "number", Key: "patientFileNumber", X: 15, Y: 30, Width: 50, Height: 10, Font: "NotoSans", FontSize: 11, Alignment: "left", Visible: true, Label: "File:"},
		Field{ID: "weight", Key: "patientWeight", X: 70, Y: 30, Width: 50, Height: 10, Font: "NotoSans", FontSize: 11, Alignment: "left", Visible: true},
		Field{ID: "date", Key: "printDate", X: 15, Y: 40, Width: 50, Height: 10, Font: "NotoSans", FontSize: 11, Alignment: "left", Visible: false},
	)
	values := map[string]string{}
	now := time.Date(2026, 11, 17, 23, 30, 0, 0, time.UTC) // already 18 Nov in Cairo
	if err := addPrescriptionPatientValues(context.Background(), h.s.e.DB, l, values, "patient", "weight-visit", "en", now); err != nil {
		t.Fatal(err)
	}
	if values["patientWeight"] != "12.5 kg" || values["patientFileNumber"] == "" || values["patientName"] == "" {
		t.Fatalf("patient values: %+v", values)
	}
	if _, hidden := values["printDate"]; hidden {
		t.Fatal("hidden print date was filled")
	}
	if got := printDateText(now, "en"); got != "18/11/2026" {
		t.Fatalf("print date = %q", got)
	}
	if got := flowFieldText(l.Fields[len(l.Fields)-3], values); got != "File: "+values["patientFileNumber"] {
		t.Fatalf("labelled field = %q", got)
	}
	if _, _, err := Render(l, values, []PrescriptionMedicine{{Name: "Synthetic syrup"}}); err != nil {
		t.Fatalf("render with patient fields: %v", err)
	}
}

func TestPrescriptionPatientAgeText(t *testing.T) {
	day := time.Date(2026, 11, 18, 0, 0, 0, 0, time.UTC)
	for _, c := range []struct{ dob, lang, want string }{
		{"2024-01-01", "en", "2 years 10 months"},
		{"2024-01-01", "ar", "سنتان و10 أشهر"},
		{"2025-11-18", "ar", "سنة واحدة"},
		{"2026-11-10", "en", "8 days"},
		{"2026-11-10", "ar", "8 أيام"},
		{"2015-05-20", "ar", "11 سنة و5 أشهر"},
		{"2027-01-01", "en", ""},
		{"", "en", ""},
	} {
		if got := patientAgeText(c.dob, day, c.lang); got != c.want {
			t.Errorf("age(%s,%s) = %q, want %q", c.dob, c.lang, got, c.want)
		}
	}
	h := fixture(t)
	l := flowLayout(t, 1, "none")
	l.Fields = append(l.Fields, Field{ID: "age", Key: "patientAge", X: 15, Y: 30, Width: 50, Height: 10, Font: "NotoSans", FontSize: 11, Alignment: "left", Visible: true})
	values := map[string]string{}
	if err := addPrescriptionPatientValues(context.Background(), h.s.e.DB, l, values, "patient", "", "en", time.Date(2026, 11, 18, 9, 0, 0, 0, time.UTC)); err != nil {
		t.Fatal(err)
	}
	if values["patientAge"] != "2 years 10 months" {
		t.Fatalf("patient age = %q", values["patientAge"])
	}
}

// An estimated birth date must not blank the whole preview: the estimate is
// worded, because neither fallback print font (Amiri, NotoSans) carries the
// "≈" symbol, and left without tanween, whose mark rises out of a one-line
// 9.5 mm field.
func TestEstimatedPatientAgeRendersInFallbackPrintFonts(t *testing.T) {
	h := fixture(t)
	if _, err := h.s.e.DB.Exec("UPDATE patients SET dob_estimated=1 WHERE id='patient'"); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 11, 18, 9, 0, 0, 0, time.UTC)
	for _, c := range []struct{ lang, want string }{
		{"en", "about 2 years 10 months"},
		{"ar", "سنتان و10 أشهر تقريبا"},
	} {
		for _, font := range []string{"Amiri", "NotoSans"} {
			l := flowLayout(t, 1, "none")
			l.Fields = append(l.Fields, Field{ID: "age", Key: "patientAge", X: 15, Y: 31, Width: 118, Height: 9.5, Font: font, FontSize: 11, Alignment: "right", RTL: c.lang == "ar", Visible: true})
			values := map[string]string{}
			if err := addPrescriptionPatientValues(context.Background(), h.s.e.DB, l, values, "patient", "", c.lang, now); err != nil {
				t.Fatal(err)
			}
			if values["patientAge"] != c.want {
				t.Fatalf("%s estimated age = %q, want %q", c.lang, values["patientAge"], c.want)
			}
			if _, _, err := Render(l, values, []PrescriptionMedicine{{Name: "Synthetic syrup"}}); err != nil {
				t.Fatalf("%s estimated age in %s: %v", c.lang, font, err)
			}
		}
	}
}

func TestLineMarkerFollowsFieldAlignment(t *testing.T) {
	for _, c := range []struct {
		marker, name, alignment string
		rtl                     bool
		want                    string
	}{
		{"dash", "Broncopro", "left", false, "- Broncopro"},
		{"dash", "فافا", "left", false, "فافا -"},
		{"dash", "فافا", "center", false, "فافا -"},
		{"dash", "فافا", "right", true, "- فافا"},
		{"dash", "Broncopro", "right", true, "Broncopro -"},
		{"number", "فافا", "left", false, "فافا .2"},
		{"rx", "فافا", "center", false, "فافا / Rx"},
		{"none", "فافا", "left", false, "فافا"},
	} {
		got, _, _ := placeLineMarker(c.marker, 1, c.name, Field{Alignment: c.alignment, RTL: c.rtl})
		if got != c.want {
			t.Errorf("%s %q %s: got %q, want %q", c.marker, c.name, c.alignment, got, c.want)
		}
	}
}
