package auth

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

func TestAccountAvatarPersistsReplacesAndDeletesOnlyOwnPhoto(t *testing.T) {
	for _, portal := range []string{"staff", "guardian"} {
		t.Run(portal, func(t *testing.T) {
			f := fixture(t)
			client := f.actor("photo-owner", portal, []string{})
			other := f.actor("other-owner", portal, []string{})
			path := "/api/v1/guardian/profile"
			if portal == "staff" {
				path = "/api/v1/staff/auth/profile"
			}
			var raw bytes.Buffer
			if err := png.Encode(&raw, image.NewRGBA(image.Rect(0, 0, 8, 8))); err != nil {
				t.Fatal(err)
			}
			photo := "data:image/png;base64," + base64.StdEncoding.EncodeToString(raw.Bytes())
			body := core.JSON(map[string]any{"avatar": photo})
			wantStatus(t, f.request(authClient{}, "PUT", path+"/avatar", "no-session", body), 401)
			wrong := client
			wrong.csrf = "wrong"
			wantStatus(t, f.request(wrong, "PUT", path+"/avatar", "csrf", body), 403)
			for i := 0; i < 2; i++ {
				wantStatus(t, f.request(client, "PUT", path+"/avatar", "save-photo", body), 200)
			}
			read := data(t, f.request(client, "GET", path, "", ""))
			if read["avatar"] != photo {
				t.Fatal("saved photo missing on fresh read")
			}
			var databasePath string
			if err := f.db.QueryRow("SELECT file FROM pragma_database_list WHERE name='main'").Scan(&databasePath); err != nil {
				t.Fatal(err)
			}
			if err := f.db.Close(); err != nil {
				t.Fatal(err)
			}
			db, err := store.Open(t.Context(), databasePath)
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { db.Close() })
			f.db = db
			f.svc = New(core.New(db), Options{Development: true})
			f.mux = http.NewServeMux()
			f.svc.Register(f.mux)
			if data(t, f.request(client, "GET", path, "", ""))["avatar"] != photo {
				t.Fatal("photo lost after database reopen")
			}
			if data(t, f.request(other, "GET", path, "", ""))["avatar"] != "" {
				t.Fatal("another account photo changed")
			}
			wantStatus(t, f.request(client, "PUT", path, "contact", `{"name":"New name","phone":"01012345678"}`), 200)
			if data(t, f.request(client, "GET", path, "", ""))["avatar"] != photo {
				t.Fatal("contact edit discarded photo")
			}
			replacement := image.NewRGBA(image.Rect(0, 0, 9, 9))
			replacement.Set(0, 0, color.RGBA{R: 255, A: 255})
			raw.Reset()
			if err := png.Encode(&raw, replacement); err != nil {
				t.Fatal(err)
			}
			photo = "data:image/png;base64," + base64.StdEncoding.EncodeToString(raw.Bytes())
			wantStatus(t, f.request(client, "PUT", path+"/avatar", "replace-photo", core.JSON(map[string]any{"avatar": photo})), 200)
			if data(t, f.request(client, "GET", path, "", ""))["avatar"] != photo {
				t.Fatal("replacement was not saved")
			}
			for _, invalid := range []string{`{}`, `{"avatar":"https://example.com/photo.png"}`, `{"avatar":"data:image/svg+xml;base64,PHN2Zz4="}`, `{"avatar":"data:image/png;base64,ZmFrZQ=="}`, `{"avatar":"","id":"other-owner"}`} {
				wantStatus(t, f.request(client, "PUT", path+"/avatar", core.ID(), invalid), 400)
			}
			wantStatus(t, f.request(client, "PUT", path+"/avatar", "oversize", core.JSON(map[string]any{"avatar": "data:image/png;base64," + strings.Repeat("A", 800000)})), 400)
			if data(t, f.request(client, "GET", path, "", ""))["avatar"] != photo {
				t.Fatal("invalid upload changed saved photo")
			}
			wantStatus(t, f.request(client, "PUT", path+"/avatar", "delete", `{"avatar":""}`), 200)
			if data(t, f.request(client, "GET", path, "", ""))["avatar"] != "" {
				t.Fatal("deleted photo returned")
			}
		})
	}
}

func TestAccountAvatarRespectsAccountClosureAndRestrictedSessions(t *testing.T) {
	f := fixture(t)
	f.actor("photo-admin", "staff", []string{"*"})
	client := f.actor("photo-worker", "staff", []string{"queue.read"})
	path := "/api/v1/staff/auth/profile/avatar"
	body := `{"avatar":""}`
	actor := core.Actor{ID: "photo-admin", Portal: "staff", Permissions: []string{"*"}}
	if _, err := f.svc.e.SetApplicationClosed(t.Context(), actor, "close-team", "team", 0, true); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(client, "PUT", path, "closed-photo", body), 423)
	if _, err := f.svc.e.SetApplicationClosed(t.Context(), actor, "open-team", "team", 1, false); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(client, "PUT", path, "own-photo", body), 200)
	if _, err := f.db.Exec("UPDATE users SET must_change=1 WHERE id='photo-worker'"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(client, "PUT", path, "restricted-photo", body), 403)
	if _, err := f.db.Exec("UPDATE users SET must_change=0,active=0 WHERE id='photo-worker'"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(client, "PUT", path, "disabled-photo", body), 401)
}
