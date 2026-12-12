package documents

import (
	"bytes"
	"fmt"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

// keyedVault gives every stored file its own key, as the real vault does.
type keyedVault struct {
	files map[string][]byte
	puts  int
}

func (v *keyedVault) Put(b []byte) (string, error) {
	v.puts++
	key := fmt.Sprintf("file-%d", v.puts)
	v.files[key] = append([]byte{}, b...)
	return key, nil
}
func (v *keyedVault) Get(k string) ([]byte, error) {
	b, ok := v.files[k]
	if !ok {
		return nil, fmt.Errorf("missing file")
	}
	return b, nil
}

func keyedPrintFixture(t *testing.T) (*harness, string, *keyedVault) {
	h, template := preparedPrintFixture(t)
	v := &keyedVault{files: map[string][]byte{}}
	h.s.v = v
	return h, template, v
}

func TestReprintSharesStoredFileAndKeepsItsOwnRecord(t *testing.T) {
	h, template, vault := keyedPrintFixture(t)
	for i, key := range []string{"reprint-1", "reprint-2", "reprint-3"} {
		if i > 0 {
			// Reprints made later carry a later PDF creation date.
			time.Sleep(1100 * time.Millisecond)
		}
		if out := preparedPrintCall(h, key, template); out.Code != 200 {
			t.Fatalf("print %s: %d %s", key, out.Code, out.Body.String())
		}
	}
	var artifacts, files int
	if err := h.s.e.DB.QueryRow(`SELECT COUNT(*),COUNT(DISTINCT blob_key) FROM print_artifacts WHERE record_id='prepared-record'`).Scan(&artifacts, &files); err != nil {
		t.Fatal(err)
	}
	if artifacts != 3 || files != 1 || vault.puts != 1 {
		t.Fatalf("artifacts=%d stored files=%d puts=%d", artifacts, files, vault.puts)
	}
	var first, last string
	h.s.e.DB.QueryRow(`SELECT id FROM print_artifacts ORDER BY created_at,id LIMIT 1`).Scan(&first)
	h.s.e.DB.QueryRow(`SELECT id FROM print_artifacts ORDER BY created_at DESC,id DESC LIMIT 1`).Scan(&last)
	a, b := h.call("staff", "GET", "print-artifacts/"+first, nil), h.call("staff", "GET", "print-artifacts/"+last, nil)
	if a.Code != 200 || b.Code != 200 || !bytes.Equal(a.Body.Bytes(), b.Body.Bytes()) {
		t.Fatalf("shared file not served for every reprint: %d %d", a.Code, b.Code)
	}
}

func TestReprintAfterRecordChangeStoresNewFile(t *testing.T) {
	h, template, _ := keyedPrintFixture(t)
	if out := preparedPrintCall(h, "changed-1", template); out.Code != 200 {
		t.Fatalf("first print: %d %s", out.Code, out.Body.String())
	}
	if _, err := h.s.e.DB.Exec(`UPDATE records SET body='{"medicines":[{"name":"Changed medicine","amount":10,"unit":"ml","schedule":"Every 12 hours"}]}',version=version+1 WHERE id='prepared-record'`); err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest("POST", "/api/v1/staff/records/prepared-record/print", bytes.NewBufferString(fmt.Sprintf(`{"templateId":%q,"version":2}`, template)))
	request.Header.Set("Idempotency-Key", "changed-2")
	request = request.WithContext(core.WithActor(request.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"*"}}))
	out := httptest.NewRecorder()
	h.m.ServeHTTP(out, request)
	if out.Code != 200 {
		t.Fatalf("second print: %d %s", out.Code, out.Body.String())
	}
	var files, hashes int
	h.s.e.DB.QueryRow(`SELECT COUNT(DISTINCT blob_key),COUNT(DISTINCT hash) FROM print_artifacts`).Scan(&files, &hashes)
	if hashes != 2 || files != 2 {
		t.Fatalf("changed record: stored files=%d distinct contents=%d", files, hashes)
	}
}

func TestIssuedPDFIsCompressed(t *testing.T) {
	p, _, err := Render(DefaultLayout(), map[string]string{"patientName": "أحمد", "dob": "2024-01-01", "physician": "Dr Sara", "recordDate": "2026-10-06", "medicines": "Amoxicillin 5 ml twice daily", "tests": "CBC", "instructions": "After meals"})
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(p, []byte("/FlateDecode")) || bytes.Contains(p, []byte("/ActualText <FEFF")) {
		t.Fatal("page content is not compressed")
	}
	if !bytes.Contains(pdfContent(p), []byte("/ActualText <FEFF"+utf16hex("After meals")+">")) {
		t.Fatal("compressed PDF lost its search text")
	}
}
