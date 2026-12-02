package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/misktech/praxisrx/internal/core"
)

func TestEditableSystemRoleChangesRefreshEveryOpenRoleConnection(t *testing.T) {
	for _, role := range core.SystemRoleCatalog() {
		if core.IsFixedSystemRole(role.ID) {
			continue // Administrator authority cannot be revoked.
		}
		t.Run(role.ID, func(t *testing.T) {
			config, configDir := defaultPolicyRuntime(t)
			a, err := NewWithConfigDir(t.Context(), config, nil, configDir)
			if err != nil {
				t.Fatal(err)
			}
			defer a.Close()
			owner := fileActor(t, a, "role-editor", "staff", []string{"*"})
			portal, application := "staff", "patients"
			if role.ID == "guardian" {
				portal, application = "guardian", "guardian-records"
			}
			server := httptest.NewServer(a.Handler("development"))
			defer server.Close()
			ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
			defer cancel()
			clients := []fileClient{}
			connections := []*websocket.Conn{}
			for _, id := range []string{"first-member", "second-member"} {
				if role.ID == "clinician" {
					// Each member signs in before its role is assigned.
					execFixture(t, a, `DELETE FROM settings WHERE key='workflow'`)
				}
				client := fileActor(t, a, id, portal, nil)
				if portal == "staff" {
					execFixture(t, a, "INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES(?,?)", id, role.ID)
					if role.ID == "clinician" {
						// Clinician accounts sign in only in the combined workflow.
						execFixture(t, a, `INSERT OR REPLACE INTO settings(key,value,updated_at) VALUES('workflow','{"mode":"combined"}',?)`, core.Now())
					}
				} else {
					execFixture(t, a, "INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) SELECT ?,id,? FROM policies WHERE published=1", id, core.Now())
				}
				connection, _, err := websocket.Dial(ctx, strings.Replace(server.URL, "http://", "ws://", 1)+"/api/v1/"+portal+"/events", &websocket.DialOptions{
					HTTPHeader: http.Header{"Cookie": {client.cookie.Name + "=" + client.cookie.Value}},
				})
				if err != nil {
					t.Fatal(err)
				}
				defer connection.CloseNow()
				clients = append(clients, client)
				connections = append(connections, connection)
			}
			levels := core.DefaultSystemRoleLevels(role.ID)
			levels[application] = 0
			started := time.Now()
			result := fileJSON(t, a, owner, "PUT", "/api/v1/staff/system-roles/"+role.ID, "refresh-"+role.ID, core.JSON(map[string]any{"version": 1, "levels": levels}))
			fileStatus(t, result, http.StatusOK)
			for i, connection := range connections {
				for {
					_, raw, err := connection.Read(ctx)
					if err != nil {
						t.Fatalf("member %d did not receive a refresh on its existing connection: %v", i+1, err)
					}
					var event Event
					if err := json.Unmarshal(raw, &event); err != nil {
						t.Fatal(err)
					}
					if event.Action == "session.changed" {
						break
					}
				}
				me := fileJSON(t, a, clients[i], "GET", "/api/v1/"+portal+"/auth/me", "", "")
				fileStatus(t, me, http.StatusOK)
				actor := fileData(t, me)["actor"].(map[string]any)
				if actor["applicationLevels"].(map[string]any)[application] != float64(0) {
					t.Fatalf("member %d session retained revoked %s access", i+1, application)
				}
			}
			t.Logf("both existing %s accounts received session.changed in %s without reconnect or login", role.ID, time.Since(started).Round(time.Millisecond))
		})
	}
}
