package operations

import (
	"github.com/misktech/praxisrx/internal/identity"
	"net/url"
	"reflect"
	"testing"
)

func TestIndexedSearchPreservesLiteralSubstringSemantics(t *testing.T) {
	h := setup(t)
	for i := 0; i < 3; i++ {
		bodies := []string{
			`{"name":"أَحْمَد 50%_child","dob":"2024-01-01","gender":"male","phone":"01234567891"}`,
			`{"name":"Quote \"AND\" (NEAR) عَلي","dob":"2024-02-01","gender":"male","phone":"01234567892"}`,
			`{"name":"Unrelated patient","dob":"2024-03-01","gender":"male","phone":"01234567893"}`,
		}
		h.post("patients", bodies[i], "index-literal-"+string(rune('a'+i)), 200)
	}
	for _, term := range []string{"احمد", "حمد", "50%", "%_c", `"AND"`, "(near)", "علي", "quot", "012345", "  quote  ", "اح", "%", "_"} {
		normalized := identity.NormalizeSearch(term)
		expectedRows, err := h.db.Query(`SELECT p.id FROM patients p JOIN patient_search_terms t ON t.patient_id=p.id WHERE p.canonical_id IS NULL AND instr(t.normalized_text,?)>0 ORDER BY p.created_at DESC,p.id DESC`, normalized)
		if err != nil {
			t.Fatal(err)
		}
		expected := []string{}
		for expectedRows.Next() {
			var id string
			if err := expectedRows.Scan(&id); err != nil {
				t.Fatal(err)
			}
			expected = append(expected, id)
		}
		if err := expectedRows.Err(); err != nil {
			t.Fatal(err)
		}
		expectedRows.Close()
		code, out := h.call("staff", "GET", "patients?limit=500&search="+url.QueryEscape(term), "", "")
		if code != 200 {
			t.Fatalf("term %q: %d %v", term, code, out)
		}
		actual := []string{}
		for _, v := range out["data"].([]any) {
			actual = append(actual, v.(map[string]any)["id"].(string))
		}
		if !reflect.DeepEqual(actual, expected) {
			t.Fatalf("term %q expected=%v actual=%v", term, expected, actual)
		}
	}
}
