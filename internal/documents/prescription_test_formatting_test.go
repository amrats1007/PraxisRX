package documents

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func testFormattingLayout(t *testing.T, columns int, language string) Layout {
	t.Helper()
	l := requestedTestsLayout(t)
	raw := core.JSON(l)
	raw = strings.Replace(raw, `"tests":{`, fmt.Sprintf(`"tests":{"testsPerRow":%d,"nameLanguage":%q,`, columns, language), 1)
	if err := json.Unmarshal([]byte(raw), &l); err != nil {
		t.Fatal(err)
	}
	return l
}

func TestRequestedTestFormattingSettingsPersistAndValidate(t *testing.T) {
	h := fixture(t)
	l := testFormattingLayout(t, 2, "en")
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Test columns and language", "body": l}))
	var stored string
	if err := h.s.e.DB.QueryRow("SELECT body FROM print_templates WHERE id=?", id).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`"testsPerRow":2`, `"nameLanguage":"en"`} {
		if !strings.Contains(stored, want) {
			t.Errorf("saved template lost %s: %s", want, stored)
		}
	}
	for _, tc := range []struct {
		columns  int
		language string
		valid    bool
	}{{0, "", true}, {1, "ar", true}, {2, "en", true}, {-1, "", false}, {3, "", false}, {1, "fr", false}} {
		err := testFormattingLayout(t, tc.columns, tc.language).Validate()
		if (err == nil) != tc.valid {
			t.Errorf("columns=%d language=%q valid=%t: %v", tc.columns, tc.language, tc.valid, err)
		}
	}
}

func TestRequestedTestNamesUseTemplateLanguageAndPreserveFallbacks(t *testing.T) {
	h := fixture(t)
	h.s.v = savedPrescriptionVault{}
	catalog := `{"investigations":[{"nameAr":"صورة دم","nameEn":"Blood count","category":"lab","enabled":true},{"nameAr":"اسم مشترك","nameEn":"First translation","category":"lab"},{"nameAr":"اسم مشترك","nameEn":"Second translation","category":"lab"}]}`
	if _, err := h.s.e.DB.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData',?,?)`, catalog, core.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := h.s.e.DB.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('v-test-language','patient','consult','normal',?,?,1,'[]',?)`, core.Now(), core.Now(), core.Now()); err != nil {
		t.Fatal(err)
	}
	for i, name := range []string{"صورة دم", "Manual request", "اسم مشترك"} {
		if _, err := h.s.e.DB.Exec(`INSERT INTO test_orders(id,patient_id,visit_id,name,category,instructions,created_at) VALUES(?,'patient','v-test-language',?,'lab','Keep instructions',?)`, fmt.Sprint(i), name, core.Now()); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('rx-language-tests','patient','v-test-language','prescription','{}','saved','staff',?)`, core.Now()); err != nil {
		t.Fatal(err)
	}
	l := testFormattingLayout(t, 2, "en")
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "English tests", "body": l}))
	dataID(t, h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic fixture"}))
	dataID(t, h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2}))
	preview := h.call("staff", "POST", "print-templates/"+id+"/preview", map[string]any{"body": l, "testContext": map[string]string{"recordId": "rx-language-tests"}, "format": "svg"})
	if preview.Code != 200 {
		t.Fatalf("preview: %d %s", preview.Code, preview.Body.String())
	}
	for _, want := range []string{"1. Blood count", "2. Manual request", "اسم مشترك .3", "Keep instructions"} {
		if !strings.Contains(preview.Body.String(), want) {
			t.Errorf("preview missing %q", want)
		}
	}
	artifact := dataID(t, h.call("staff", "POST", "records/rx-language-tests/print", map[string]any{"templateId": id, "version": 1}))
	pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
	if pdf.Code != 200 || !bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte(utf16hex("1. Blood count"))) {
		t.Fatalf("issued PDF ignored language: %d", pdf.Code)
	}
	var original string
	if err := h.s.e.DB.QueryRow(`SELECT name FROM test_orders WHERE id='0'`).Scan(&original); err != nil || original != "صورة دم" {
		t.Fatalf("printing changed the clinical order: %q %v", original, err)
	}
	for _, language := range []string{"ar", "en", ""} {
		l := testFormattingLayout(t, 1, language)
		p := h.call("staff", "POST", "print-templates/preview", map[string]any{"body": l, "tests": []map[string]string{{"name": "Recorded", "nameAr": "فحص عربي", "nameEn": "English test"}, {"name": "Manual only"}, {"name": "Recorded fallback", "nameEn": "Only translation"}}, "format": "svg"})
		want := "1. English test"
		if language == "ar" {
			want = "فحص عربي .1"
		}
		if p.Code != 200 || !strings.Contains(p.Body.String(), want) || !strings.Contains(p.Body.String(), "2. Manual only") || !strings.Contains(p.Body.String(), "3. Only translation") {
			t.Errorf("language %q: %d %s", language, p.Code, p.Body.String())
		}
	}
}

func TestRequestedTestRowsRespectColumnsDirectionAndInstructions(t *testing.T) {
	for _, rtl := range []bool{false, true} {
		for _, columns := range []int{1, 2} {
			t.Run(fmt.Sprintf("rtl=%t/columns=%d", rtl, columns), func(t *testing.T) {
				h := fixture(t)
				l := testFormattingLayout(t, columns, "en")
				l.Fields[len(l.Fields)-1].RTL = rtl
				p := h.call("staff", "POST", "print-templates/preview", map[string]any{"body": l, "tests": []map[string]string{{"name": "Alpha", "instructions": "First detail\nFinal detail"}, {"name": "Beta"}, {"name": "Gamma"}}, "values": map[string]string{"instructions": "Advice after tests"}, "format": "svg"})
				if p.Code != 200 {
					t.Fatalf("preview: %d %s", p.Code, p.Body.String())
				}
				scene := readFlowSVG(t, p.Body.String())
				a, b := scene.labelled(t, "1. Alpha"), scene.labelled(t, "2. Beta")
				ax, ay, _, _ := a.bounds(t)
				bx, by, _, _ := b.bounds(t)
				_, cy, _, _ := scene.labelled(t, "3. Gamma").bounds(t)
				_, _, _, detailBottom := scene.labelled(t, "Final detail").bounds(t)
				if columns == 2 && (a.transform != b.transform || (ax > bx) != rtl) {
					t.Errorf("paired test row incorrect: alpha=%g,%g beta=%g,%g", ax, ay, bx, by)
				}
				if columns == 1 && by <= detailBottom || cy <= detailBottom {
					t.Error("test rows overlap instructions")
				}
			})
		}
	}
}

func TestRequestedTestNameLanguageDefaultsToDisplayLanguage(t *testing.T) {
	h := fixture(t)
	for _, tc := range []struct {
		setting, display, want string
	}{
		{"", "ar-EG, en;q=0.8", "فحص عربي .1"},
		{"", "en-US, ar;q=0.8", "1. English test"},
		{"en", "ar", "1. English test"},
		{"ar", "en", "فحص عربي .1"},
	} {
		body := map[string]any{"body": testFormattingLayout(t, 2, tc.setting), "tests": []map[string]string{{"name": "Original", "nameAr": "فحص عربي", "nameEn": "English test"}}, "format": "svg"}
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest("POST", "/api/v1/staff/print-templates/preview", bytes.NewReader(raw))
		r.Header.Set("Accept-Language", tc.display)
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"*"}}))
		w := httptest.NewRecorder()
		h.m.ServeHTTP(w, r)
		if w.Code != 200 || !strings.Contains(w.Body.String(), tc.want) {
			t.Errorf("setting=%q display=%q missing %q: %d %s", tc.setting, tc.display, tc.want, w.Code, w.Body.String())
		}
	}
}

func TestRequestedTestPairedRowsContinueAcrossPages(t *testing.T) {
	h := fixture(t)
	l := testFormattingLayout(t, 2, "en")
	var tests []map[string]string
	for i := 0; i < 35; i++ {
		instructions := fmt.Sprintf("Detail %02d", i)
		if i == 0 {
			instructions = strings.Repeat("Long instruction line\n", 55) + "Last long instruction"
		}
		tests = append(tests, map[string]string{"name": fmt.Sprintf("Test %02d", i), "instructions": instructions})
	}
	p := h.call("staff", "POST", "print-templates/preview", map[string]any{"body": l, "tests": tests, "values": map[string]string{"instructions": "Advice after tests"}, "format": "svg"})
	if p.Code != 200 {
		t.Fatalf("preview: %d %s", p.Code, p.Body.String())
	}
	scene := readFlowSVG(t, p.Body.String())
	if scene.count < 3 {
		t.Errorf("long tests did not paginate: %d", scene.count)
	}
	for i := range tests {
		scene.labelled(t, fmt.Sprintf("%d. Test %02d", i+1, i))
	}
	_, _, _, lastDetail := scene.labelled(t, "Last long instruction").bounds(t)
	next := scene.labelled(t, "3. Test 02")
	last := scene.labelled(t, "Last long instruction")
	_, nextTop, _, _ := next.bounds(t)
	if next.page < last.page || next.page == last.page && nextTop <= lastDetail {
		t.Error("next row overlapped the long paired row")
	}
	for _, line := range scene.lines {
		if line.stroke {
			continue
		}
		_, top, _, bottom := line.bounds(t)
		if top < 49.99 || bottom > 202.01 {
			t.Errorf("test outside printable area: %g..%g", top, bottom)
		}
	}
}
