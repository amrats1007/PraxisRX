package documents

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestPrescriptionDisplayLanguagesAreIndependent(t *testing.T) {
	medicine := PrescriptionMedicine{Name: "Legacy name", NameAr: "دواء عربي", NameEn: "English medicine", DoseNameAr: "جرعة عربية", DoseNameEn: "English dose", Amount: 2, Unit: "ml", Schedule: "Entered schedule", Duration: "Entered duration", Instructions: "Entered instructions"}
	for _, medicineLanguage := range []string{"ar", "en"} {
		for _, doseLanguage := range []string{"ar", "en"} {
			t.Run(medicineLanguage+"-"+doseLanguage, func(t *testing.T) {
				var style PrescriptionStyle
				raw, _ := json.Marshal(map[string]any{"medicineLanguage": medicineLanguage, "doseLanguage": doseLanguage, "detailsOnNewLine": true})
				if err := json.Unmarshal(raw, &style); err != nil {
					t.Fatal(err)
				}
				name, dose := medicine.NameEn, medicine.DoseNameEn
				if medicineLanguage == "ar" {
					name = medicine.NameAr
				}
				if doseLanguage == "ar" {
					dose = medicine.DoseNameAr
				}
				want := name + "\n" + dose + " — 2 — ml — Entered schedule — Entered duration — Entered instructions"
				if got := formattedMedicineText(style, medicine, 0, Field{}); got != want {
					t.Fatalf("language selection: got %q, want %q", got, want)
				}
			})
		}
	}
}

func TestPrescriptionDisplayLanguagesPreserveLegacyAndMissingTranslations(t *testing.T) {
	medicine := PrescriptionMedicine{Name: "Original name", NameAr: "اسم عربي", NameEn: "English name", DoseNameAr: "جرعة عربية", DoseNameEn: "English dose", Amount: 0, Unit: "ml", Instructions: "Entered instructions"}
	if got := formattedMedicineText(PrescriptionStyle{}, medicine, 0, Field{}); got != "Original name — 0 — ml — Entered instructions" {
		t.Fatalf("legacy changed: %q", got)
	}
	var style PrescriptionStyle
	if err := json.Unmarshal([]byte(`{"medicineLanguage":"ar","doseLanguage":"en"}`), &style); err != nil {
		t.Fatal(err)
	}
	medicine.NameAr, medicine.DoseNameEn = "", ""
	if got := formattedMedicineText(style, medicine, 0, Field{}); got != "English name — جرعة عربية — 0 — ml — Entered instructions" {
		t.Fatalf("fallback lost saved data: %q", got)
	}
	medicine = PrescriptionMedicine{Name: "Manual historical medicine", Amount: 0, Unit: "ml"}
	if got := formattedMedicineText(style, medicine, 0, Field{}); got != "Manual historical medicine — 0 — ml" {
		t.Fatalf("manual record lost: %q", got)
	}
}

func TestPrescriptionDisplayLanguagesPersistAndReachCanonicalOutput(t *testing.T) {
	h := fixture(t)
	layout := prescriptionFormattingFixture()
	style := layout["prescriptionStyle"].(map[string]any)
	style["medicineLanguage"], style["doseLanguage"] = "ar", "en"
	style["flow"] = map[string]any{"startX": 15, "startY": 50, "medicinesPerRow": 1, "instructionSeparator": "none"}
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Language settings", "body": layout}))
	var stored string
	if err := h.s.e.DB.QueryRow("SELECT body FROM print_templates WHERE id=?", id).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`"medicineLanguage":"ar"`, `"doseLanguage":"en"`} {
		if !strings.Contains(stored, want) {
			t.Fatalf("language not stored: %s", stored)
		}
	}
	dataID(t, h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic print test"}))
	dataID(t, h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2}))
	medicines := []map[string]any{{"medicineId": "old-catalog-id", "doseId": "old-dose-id", "name": "Legacy medicine", "nameAr": "دواء عربي", "nameEn": "English medicine", "doseNameAr": "جرعة عربية", "doseNameEn": "English dose", "amount": 2, "unit": "ml", "schedule": "Entered schedule"}}
	raw, err := json.Marshal(map[string]any{"body": map[string]any{"widthMm": 1}, "medicines": medicines, "format": "svg"})
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest("POST", "/api/v1/staff/print-templates/"+id+"/preview", bytes.NewReader(raw))
	request = request.WithContext(core.WithActor(request.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"records.print"}}))
	preview := httptest.NewRecorder()
	h.m.ServeHTTP(preview, request)
	for _, want := range []string{`aria-label="دواء عربي .1"`, `aria-label="English dose — 2 — ml — Entered schedule"`} {
		if preview.Code != 200 || !strings.Contains(preview.Body.String(), want) {
			t.Fatalf("preview missing %s: %d %s", want, preview.Code, preview.Body.String())
		}
	}
	clinical := core.JSON(map[string]any{"medicines": medicines})
	if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('language-rx','patient','prescription',?,'saved','staff',?,'staff',?)`, clinical, core.Now(), core.Now()); err != nil {
		t.Fatal(err)
	}
	artifact := dataID(t, h.call("staff", "POST", "records/language-rx/print", map[string]any{"templateId": id, "version": 1}))
	pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
	for _, want := range []string{"دواء عربي .1", "English dose — 2 — ml — Entered schedule"} {
		if pdf.Code != 200 || !bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte(utf16hex(want))) {
			t.Fatalf("issued PDF missing %q: %d", want, pdf.Code)
		}
	}
	var after string
	if err := h.s.e.DB.QueryRow("SELECT body FROM records WHERE id='language-rx'").Scan(&after); err != nil {
		t.Fatal(err)
	}
	if after != clinical {
		t.Fatal("printing changed stored clinical names")
	}
}

func TestPrescriptionDisplayLanguagesRejectUnsupportedValues(t *testing.T) {
	h := fixture(t)
	for _, key := range []string{"medicineLanguage", "doseLanguage"} {
		layout := prescriptionFormattingFixture()
		layout["prescriptionStyle"].(map[string]any)[key] = "fr"
		if w := h.call("staff", "POST", "print-templates", map[string]any{"name": "Invalid language", "body": layout}); w.Code != 400 {
			t.Fatalf("unsupported %s accepted: %d %s", key, w.Code, w.Body.String())
		}
	}
}

func TestPrescriptionDisplayLanguageDefaultMatchesPreviewAndIssuedPDF(t *testing.T) {
	for _, language := range []string{"ar", "en"} {
		for _, explicit := range []bool{false, true} {
			t.Run(language+map[bool]string{false: "-default", true: "-explicit"}[explicit], func(t *testing.T) {
				h := fixture(t)
				layout := prescriptionFormattingFixture()
				style := layout["prescriptionStyle"].(map[string]any)
				style["flow"] = map[string]any{"startX": 15, "startY": 50, "medicinesPerRow": 1, "instructionSeparator": "none"}
				medicineName, doseName := "دواء عربي", "جرعة عربية"
				if language == "en" {
					medicineName, doseName = "English medicine", "English dose"
				}
				if explicit {
					style["medicineLanguage"], style["doseLanguage"] = "en", "ar"
					medicineName, doseName = "English medicine", "جرعة عربية"
				}
				id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Display language", "body": layout}))
				dataID(t, h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic print test"}))
				dataID(t, h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2}))
				medicines := []map[string]any{{"name": "Legacy name", "nameAr": "دواء عربي", "nameEn": "English medicine", "doseNameAr": "جرعة عربية", "doseNameEn": "English dose", "amount": 0, "unit": "ml", "schedule": "Entered schedule"}}
				call := func(path string, body any) *httptest.ResponseRecorder {
					t.Helper()
					raw, err := json.Marshal(body)
					if err != nil {
						t.Fatal(err)
					}
					r := httptest.NewRequest("POST", "/api/v1/staff/"+path, bytes.NewReader(raw))
					r.Header.Set("Accept-Language", language+"-EG, en;q=0.8")
					r.Header.Set("Idempotency-Key", path)
					r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"records.print", "clinical.read"}}))
					w := httptest.NewRecorder()
					h.m.ServeHTTP(w, r)
					return w
				}
				// The left-aligned template keeps the number on the left, so an
				// Arabic name carries it at its logical end.
				numbered := "1. " + medicineName
				if medicineName == "دواء عربي" {
					numbered = medicineName + " .1"
				}
				preview := call("print-templates/"+id+"/preview", map[string]any{"medicines": medicines, "format": "svg"})
				for _, want := range []string{numbered, doseName + " — 0 — ml — Entered schedule"} {
					if preview.Code != 200 || !strings.Contains(preview.Body.String(), `aria-label="`+want+`"`) {
						t.Fatalf("localized preview missing %q: %d %s", want, preview.Code, preview.Body.String())
					}
				}
				clinical := core.JSON(map[string]any{"medicines": medicines})
				if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('display-rx','patient','prescription',?,'saved','staff',?,'staff',?)`, clinical, core.Now(), core.Now()); err != nil {
					t.Fatal(err)
				}
				artifact := dataID(t, call("records/display-rx/print", map[string]any{"templateId": id, "version": 1}))
				pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
				for _, want := range []string{numbered, doseName + " — 0 — ml — Entered schedule"} {
					if pdf.Code != 200 || !bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte(utf16hex(want))) {
						t.Fatalf("localized PDF missing %q: %d", want, pdf.Code)
					}
				}
				var savedLayout, savedClinical string
				if err := h.s.e.DB.QueryRow("SELECT body FROM print_templates WHERE id=?", id).Scan(&savedLayout); err != nil {
					t.Fatal(err)
				}
				if err := h.s.e.DB.QueryRow("SELECT body FROM records WHERE id='display-rx'").Scan(&savedClinical); err != nil {
					t.Fatal(err)
				}
				if savedClinical != clinical || (!explicit && (strings.Contains(savedLayout, `"medicineLanguage"`) || strings.Contains(savedLayout, `"doseLanguage"`))) {
					t.Fatal("display language changed the saved prescription or template")
				}
			})
		}
	}
}
