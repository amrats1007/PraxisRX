package operations

import (
	"database/sql"
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"strings"
	"testing"
)

const preferenceBody = `{"version":0,"layout":"split","queueShare":55,"density":"comfortable","columns":["name","status","queueOrder"],"views":[]}`

func TestReceptionPreferencesBelongToCurrentActor(t *testing.T) {
	h := setup(t)
	code, out := h.call("staff", "PUT", "reception/preferences", preferenceBody, "save")
	if code != 200 {
		t.Fatal(code, out)
	}
	if out["data"].(map[string]any)["version"] != float64(1) {
		t.Fatal(out)
	}
	code, out = h.call("staff", "PUT", "reception/preferences", preferenceBody, "stale")
	if code != 409 {
		t.Fatal("stale accepted", code, out)
	}
	for i, extra := range []string{`,"userId":"g"`, `,"patientId":"p"`, `,"draft":{}`, `,"notes":"secret"`} {
		body := strings.TrimSuffix(preferenceBody, "}") + extra + "}"
		code, out = h.call("staff", "PUT", "reception/preferences", body, "private"+string(rune('a'+i)))
		if code != 400 {
			t.Fatal("sensitive key accepted", code, out)
		}
	}
	code, _ = h.call("guardian", "GET", "reception/preferences", "", "")
	if code != 404 {
		t.Fatal("guardian route exists", code)
	}
	var n int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM reception_preferences WHERE user_id='g'`).Scan(&n); err != nil || n != 0 {
		t.Fatal(n, err)
	}
}
func TestReceptionPreferencesValidateViewsAndCapabilities(t *testing.T) {
	h := setup(t)
	for i, tc := range []struct {
		body string
		want int
	}{
		{strings.Replace(preferenceBody, `"queueShare":55`, `"queueShare":100`, 1), 400},
		{strings.Replace(preferenceBody, `"columns":["name","status","queueOrder"]`, `"columns":["patientId"]`, 1), 400},
		{strings.Replace(preferenceBody, `"views":[]`, `"views":[{"id":"mine","name":"Urgent","panel":"queue","filters":{"search":"child"},"sort":"queue"}]`, 1), 400},
		{strings.Replace(preferenceBody, `"views":[]`, `"views":[{"id":"mine","name":"Urgent","panel":"queue","filters":{"priority":"urgent"},"sort":"queue"}]`, 1), 200},
		{strings.Replace(strings.Replace(preferenceBody, `"version":0`, `"version":1`, 1), `"views":[]`, `"views":[{"id":"retired","name":"Retired","panel":"queue","filters":{"payment":"transfer_pending"},"sort":"queue"}]`, 1), 400},
	} {
		code, out := h.call("staff", "PUT", "reception/preferences", tc.body, "validate"+string(rune('a'+i)))
		if code != tc.want {
			t.Fatal(code, tc.want, out)
		}
	}
	for _, permission := range []string{"queue.read", "queue.manage", "visits.manage", "visits.intake", "appointments.manage", "results.capture", "payments.record", "payments.verify"} {
		r := httptest.NewRequest("GET", "/api/v1/staff/reception/preferences", nil)
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{permission}}))
		w := httptest.NewRecorder()
		h.mux.ServeHTTP(w, r)
		want := 200
		if permission == "payments.verify" {
			want = 403
		}
		if w.Code != want {
			t.Fatal(permission, w.Code, w.Body.String())
		}
	}
}

func TestReceptionPreferencesAllowPixelConstrainedWidths(t *testing.T) {
	for share, want := range map[string]int{"1": 200, "35": 200, "70": 200, "99": 200, "0": 400, "100": 400} {
		t.Run(share, func(t *testing.T) {
			h := setup(t)
			body := strings.Replace(preferenceBody, `"queueShare":55`, `"queueShare":`+share, 1)
			code, out := h.call("staff", "PUT", "reception/preferences", body, "width")
			if code != want {
				t.Fatal(code, want, out)
			}
		})
	}
}

func TestReceptionPreferencesRejectUnauthorizedFiltersAndOversizedBodies(t *testing.T) {
	h := setup(t)
	for i, tc := range []struct {
		body, permission string
		want             int
	}{
		{strings.Replace(preferenceBody, `"views":[]`, `"views":[{"id":"mine","name":"Cash","panel":"queue","filters":{"payment":"settled"},"sort":"queue"}]`, 1), "results.capture", 403},
		{strings.Replace(preferenceBody, `"views":[]`, `"views":[{"id":"mine","name":"Ready","panel":"queue","filters":{"preparation":"complete"},"sort":"queue"}]`, 1), "queue.read", 403},
		{strings.Replace(preferenceBody, `"views":[]`, `"views":[{"id":"mine","name":"Time","panel":"queue","filters":{"fromTime":"25:01"},"sort":"queue"}]`, 1), "queue.read", 400},
		{strings.Replace(preferenceBody, `"views":[]`, `"views":[{"id":"mine","name":"Type","panel":"queue","filters":{"visitType":"absent"},"sort":"queue"}]`, 1), "queue.read", 400},
		{preferenceBody + strings.Repeat(" ", 32<<10), "queue.read", 400},
	} {
		r := httptest.NewRequest("PUT", "/api/v1/staff/reception/preferences", strings.NewReader(tc.body))
		r.Header.Set("Idempotency-Key", "invalid"+string(rune('a'+i)))
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{tc.permission}}))
		w := httptest.NewRecorder()
		h.mux.ServeHTTP(w, r)
		if w.Code != tc.want {
			t.Fatal(tc.want, w.Code, w.Body.String())
		}
	}
}
func TestReceptionCommandAuthorityRequiresBothPermissionsBeforeReplay(t *testing.T) {
	h := setup(t)
	actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}}
	ctx := receptionCommandAuthority(t.Context(), actor, "appointments.manage", "appointments.review", "appointments.manage")
	if _, err := h.e.Command(ctx, actor, "both", "request.review", "request", nil, func(*sql.Tx) (any, error) { return "private cached response", nil }); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`UPDATE users SET permissions='["appointments.review"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	if _, err := h.e.Command(ctx, actor, "both", "request.review", "request", nil, func(*sql.Tx) (any, error) { t.Fatal("replay callback executed"); return nil, nil }); err == nil {
		t.Fatal("partial AND permission replayed cached command")
	}
}
