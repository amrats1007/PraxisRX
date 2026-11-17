package auth

import "testing"

func TestAccountDisplayPreferencesFollowTheSignedInAccount(t *testing.T) {
	f := fixture(t)
	for _, tc := range []struct{ portal, path string }{
		{"staff", "/api/v1/staff/auth/profile/preferences"},
		{"guardian", "/api/v1/guardian/profile/preferences"},
	} {
		t.Run(tc.portal, func(t *testing.T) {
			client := f.actor("preference-"+tc.portal, tc.portal, []string{})
			me := "/api/v1/" + tc.portal + "/auth/me"
			before := data(t, f.request(client, "GET", me, "", ""))
			if before["actor"].(map[string]any)["language"] != nil {
				t.Fatalf("unexpected default preferences: %v", before)
			}
			saved := f.request(client, "PUT", tc.path, "language", `{"language":"en"}`)
			wantStatus(t, saved, 200)
			if got := data(t, saved); got["language"] != "en" || got["theme"] != "" {
				t.Fatalf("partial save returned %v", got)
			}
			wantStatus(t, f.request(client, "PUT", tc.path, "theme", `{"theme":"dark"}`), 200)
			var language, theme string
			if err := f.db.QueryRow("SELECT language,theme FROM users WHERE id=?", "preference-"+tc.portal).Scan(&language, &theme); err != nil || language != "en" || theme != "dark" {
				t.Fatalf("stored preferences %q %q %v", language, theme, err)
			}
			after := data(t, f.request(client, "GET", me, "", ""))["actor"].(map[string]any)
			if after["language"] != "en" || after["theme"] != "dark" {
				t.Fatalf("session did not expose preferences: %v", after)
			}
			signedIn := f.request(authClient{}, "POST", "/api/v1/"+tc.portal+"/auth/login", "", `{"username":"preference-`+tc.portal+`","password":"OriginalPassword123!"}`)
			wantStatus(t, signedIn, 200)
			actor := data(t, signedIn)["actor"].(map[string]any)
			if actor["language"] != "en" || actor["theme"] != "dark" {
				t.Fatalf("sign-in did not return preferences: %v", actor)
			}
		})
	}
}

func TestAccountDisplayPreferencesRejectUnsupportedValues(t *testing.T) {
	f := fixture(t)
	client := f.actor("preference-worker", "staff", []string{"queue.read"})
	path := "/api/v1/staff/auth/profile/preferences"
	for _, body := range []string{
		`{}`,
		`{"language":"fr"}`,
		`{"theme":"blue"}`,
		`{"language":" "}`,
		`{"language":"en","id":"other-worker"}`,
		`{"language":"en","theme":"dark"} {}`,
	} {
		wantStatus(t, f.request(client, "PUT", path, "invalid-"+body, body), 400)
	}
	var language string
	if err := f.db.QueryRow("SELECT language FROM users WHERE id='preference-worker'").Scan(&language); err != nil || language != "" {
		t.Fatalf("invalid input stored %q %v", language, err)
	}
}

func TestAccountDisplayPreferencesRequireOwnSession(t *testing.T) {
	f := fixture(t)
	client := f.actor("preference-owner", "staff", []string{})
	path := "/api/v1/staff/auth/profile/preferences"
	wantStatus(t, f.request(authClient{}, "PUT", path, "anonymous", `{"theme":"dark"}`), 401)
	tampered := client
	tampered.csrf = "wrong"
	wantStatus(t, f.request(tampered, "PUT", path, "csrf", `{"theme":"dark"}`), 403)
	if _, err := f.db.Exec("UPDATE users SET must_change=1 WHERE id='preference-owner'"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(client, "PUT", path, "restricted", `{"theme":"dark"}`), 403)
}
