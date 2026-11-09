package app

import (
	"encoding/json"
	"fmt"
	"net/url"
	"testing"
)

func TestPatientCursorKeepsStableBoundariesWhenNewRowsArrive(t *testing.T) {
	a := testApp(t)
	user := fileActor(t, a, "cursor-reader", "staff", []string{"patients.read"})
	for i := 0; i < 25; i++ {
		if _, err := a.Engine.DB.Exec(`INSERT INTO patients(id,name,created_at) VALUES(?,?,?)`, fmt.Sprintf("cursor-%02d", i), "Synthetic", fmt.Sprintf("2026-01-%02d", i+1)); err != nil {
			t.Fatal(err)
		}
	}
	response := fileJSON(t, a, user, "GET", "/api/v1/staff/patients?paging=cursor&limit=10", "", "")
	fileStatus(t, response, 200)
	token := response.Header().Get("X-Next-Cursor")
	if token == "" {
		t.Fatal("missing next cursor")
	}
	if _, err := a.Engine.DB.Exec(`INSERT INTO patients(id,name,created_at) VALUES('newer','New arrival','2027-01-01')`); err != nil {
		t.Fatal(err)
	}
	next := fileJSON(t, a, user, "GET", "/api/v1/staff/patients?paging=cursor&limit=10&cursor="+url.QueryEscape(token), "", "")
	fileStatus(t, next, 200)
	var body struct {
		Data []map[string]any `json:"data"`
	}
	if err := json.Unmarshal(next.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if len(body.Data) != 10 || body.Data[0]["id"] != "cursor-14" || body.Data[9]["id"] != "cursor-05" {
		t.Fatalf("cursor duplicated or skipped rows: %v", body.Data)
	}
	final := fileJSON(t, a, user, "GET", "/api/v1/staff/patients?paging=cursor&limit=10&cursor="+url.QueryEscape(next.Header().Get("X-Next-Cursor")), "", "")
	fileStatus(t, final, 200)
	if err := json.Unmarshal(final.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if len(body.Data) != 5 || final.Header().Get("X-Has-More") != "false" || final.Header().Get("X-Next-Cursor") != "" {
		t.Fatal("invalid final page", body, final.Header())
	}
	for _, query := range []string{"cursor=broken", "paging=cursor&offset=10", "paging=cursor&search=name"} {
		fileStatus(t, fileJSON(t, a, user, "GET", "/api/v1/staff/patients?"+query, "", ""), 400)
	}
}
