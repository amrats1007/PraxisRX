package operations

import "testing"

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
