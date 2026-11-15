package operations

import (
	"github.com/misktech/praxisrx/internal/identity"
	"testing"
)

func TestPatientDirectoryLinkedGuardianPresence(t *testing.T) {
	for _, state := range []string{"linked", "revoked", "unverified", "unrelated", "manual", "merged", "merged twice"} {
		t.Run(state, func(t *testing.T) {
			h := setup(t)
			id, want := "p", true
			var statement string
			switch state {
			case "revoked":
				statement = "UPDATE bindings SET revoked_at='2026-10-06T09:00:00Z'"
				want = false
			case "unverified":
				statement = "UPDATE bindings SET verified_at=''"
				want = false
			case "unrelated":
				id = "q"
				want = false
			case "manual":
				statement = `DELETE FROM bindings; UPDATE patients SET guardians='[{"name":"Manual contact","relationship":"Parent"}]' WHERE id='p'`
				want = false
			case "merged":
				statement = "UPDATE patients SET canonical_id='q' WHERE id='p'"
				id = "q"
			case "merged twice":
				statement = "INSERT INTO patients(id,name,dob,gender,created_at) VALUES('r','Third','2023-01-03','female','2026-10-06T08:00:00Z'); UPDATE patients SET canonical_id='q' WHERE id='p'; UPDATE patients SET canonical_id='r' WHERE id='q'"
				id = "r"
			}
			if statement != "" {
				if _, err := h.db.Exec(statement); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := h.db.Exec("UPDATE patients SET name='Directory child' WHERE id=?", id); err != nil {
				t.Fatal(err)
			}
			tx, err := h.db.BeginTx(t.Context(), nil)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback()
			if err := identity.RefreshPatientSearch(t.Context(), tx, id); err != nil {
				t.Fatal(err)
			}
			if err := tx.Commit(); err != nil {
				t.Fatal(err)
			}
			for _, path := range []string{"patients?limit=10", "patients?paging=cursor&limit=10", "patients?search=Directory", "patients?search=D"} {
				code, response := h.call("staff", "GET", path, "", "")
				if code != 200 {
					t.Fatal(path, code, response)
				}
				found := false
				for _, item := range response["data"].([]any) {
					row := item.(map[string]any)
					if row["id"] != id {
						continue
					}
					found = true
					if got, ok := row["hasLinkedGuardians"].(bool); !ok || got != want {
						t.Errorf("%s: hasLinkedGuardians=%v, want %v", path, row["hasLinkedGuardians"], want)
					}
					if _, exists := row["linkedGuardians"]; exists {
						t.Error("directory included guardian contact details before opening the patient")
					}
				}
				if !found {
					t.Fatal(path, "patient missing", response)
				}
			}
		})
	}
}

func TestPatientDirectoryCountExcludesMergedIdentitiesAndIgnoresSearch(t *testing.T) {
	h := setup(t)
	for _, expected := range []float64{2, 1} {
		code, response := h.call("staff", "GET", "patients?view=count&search=missing", "", "")
		if code != 200 || response["data"].(map[string]any)["count"] != expected {
			t.Fatal(code, response)
		}
		if _, err := h.db.Exec("UPDATE patients SET canonical_id='q' WHERE id='p'"); err != nil {
			t.Fatal(err)
		}
	}
}

func TestPatientDetailsIncludeOnlyLinkedGuardianContacts(t *testing.T) {
	for _, state := range []string{"linked", "revoked", "unverified", "merged", "unrelated"} {
		t.Run(state, func(t *testing.T) {
			h := setup(t)
			if _, err := h.db.Exec(`UPDATE users SET name='Linked mother',phone='01012345678',address='Guardian address' WHERE id='g'`); err != nil {
				t.Fatal(err)
			}
			if _, err := h.db.Exec(`UPDATE patients SET guardians='[{"name":"Manual contact","relationship":"Parent"}]' WHERE id='p'`); err != nil {
				t.Fatal(err)
			}
			id := "p"
			switch state {
			case "revoked":
				_, err := h.db.Exec(`UPDATE bindings SET revoked_at='2026-10-06T08:00:00Z' WHERE id='b'`)
				if err != nil {
					t.Fatal(err)
				}
			case "unverified":
				_, err := h.db.Exec(`UPDATE bindings SET verified_at='' WHERE id='b'`)
				if err != nil {
					t.Fatal(err)
				}
			case "merged":
				_, err := h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`)
				if err != nil {
					t.Fatal(err)
				}
				id = "q"
				if _, err := h.db.Exec(`INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('second','g','q','parent','s','2026-10-07T08:00:00Z','verified identity')`); err != nil {
					t.Fatal(err)
				}
			case "unrelated":
				id = "q"
			}
			code, response := h.call("staff", "GET", "patients/"+id, "", "")
			if code != 200 {
				t.Fatal(code, response)
			}
			patient := response["data"].(map[string]any)
			contacts, ok := patient["linkedGuardians"].([]any)
			if !ok {
				t.Fatal("missing linked guardian contacts", patient)
			}
			if state == "revoked" || state == "unverified" || state == "unrelated" {
				if len(contacts) != 0 {
					t.Fatal("inactive link supplied guardian contacts", contacts)
				}
				return
			}
			if len(contacts) != 1 {
				t.Fatal(contacts)
			}
			contact := contacts[0].(map[string]any)
			if len(contact) != 4 || contact["name"] != "Linked mother" || contact["phone"] != "01012345678" || contact["address"] != "Guardian address" || contact["relationship"] != "parent" {
				t.Fatal("guardian contact projection is incomplete or includes account details", contact)
			}
		})
	}
}
