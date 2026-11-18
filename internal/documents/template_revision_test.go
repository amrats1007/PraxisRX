package documents

import (
	"encoding/json"
	"testing"
)

func TestTemplateRevisionsFollowSavedFamilyMembers(t *testing.T) {
	h := fixture(t)
	type savedTemplate struct {
		ID       string `json:"id"`
		Version  int64  `json:"version"`
		Revision int64  `json:"revision"`
		Body     Layout `json:"body"`
	}
	command := func(path string, payload map[string]any, revision, version int64) savedTemplate {
		t.Helper()
		w := h.call("staff", "POST", path, payload)
		if w.Code != 200 {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body.String())
		}
		var response struct{ Data savedTemplate }
		if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		if response.Data.Revision != revision || response.Data.Version != version {
			t.Fatalf("%s: revision/version = %d/%d, want %d/%d", path, response.Data.Revision, response.Data.Version, revision, version)
		}
		return response.Data
	}
	create := func() savedTemplate {
		return command("print-templates", map[string]any{"name": "Prescription", "body": DefaultLayout()}, 1, 1)
	}
	publish := func(row savedTemplate) savedTemplate {
		row = command("print-templates/"+row.ID+"/test", map[string]any{"version": row.Version, "printed": true, "reason": "Synthetic print test"}, row.Revision, 2)
		return command("print-templates/"+row.ID+"/publish", map[string]any{"version": row.Version}, row.Revision, 3)
	}
	root := publish(create())
	second := command("print-templates/"+root.ID+"/draft", map[string]any{"version": root.Version, "name": "Renamed prescription", "body": root.Body}, 2, 1)
	second = publish(second)
	third := command("print-templates/"+root.ID+"/draft", map[string]any{"version": root.Version, "name": "Prescription", "body": root.Body}, 3, 1)
	fourth := command("print-templates/"+second.ID+"/draft", map[string]any{"version": second.Version, "name": "Prescription", "body": second.Body}, 4, 1)
	if third.Body.FamilyID != root.ID || fourth.Body.FamilyID != root.ID || fourth.Body.SourceTemplateID != second.ID {
		t.Fatal("revision numbering changed family/source identity")
	}
	if w := h.call("staff", "POST", "print-templates/"+root.ID+"/draft", map[string]any{"version": 2, "name": "Stale edit", "body": root.Body}); w.Code != 409 {
		t.Fatalf("stale concurrency token accepted: %d %s", w.Code, w.Body.String())
	}
	// Saving a draft updates it in place: same row and revision, next version.
	saved := command("print-templates/"+fourth.ID+"/draft", map[string]any{"version": fourth.Version, "name": "Renamed draft", "body": fourth.Body}, 4, 2)
	if saved.ID != fourth.ID || saved.Body.FamilyID != root.ID || saved.Body.SourceTemplateID != second.ID {
		t.Fatalf("draft save changed identity: %+v", saved)
	}
	if w := h.call("staff", "POST", "print-templates/"+fourth.ID+"/draft", map[string]any{"version": fourth.Version, "name": "Stale", "body": fourth.Body}); w.Code != 409 {
		t.Fatalf("stale draft save accepted: %d %s", w.Code, w.Body.String())
	}
	tested := command("print-templates/"+fourth.ID+"/test", map[string]any{"version": saved.Version, "printed": true, "reason": "Synthetic print test"}, 4, 3)
	renamed := command("print-templates/"+fourth.ID+"/draft", map[string]any{"version": tested.Version, "name": "Renamed again", "body": tested.Body}, 4, 4)
	var testedAt *string
	h.s.e.DB.QueryRow("SELECT tested_at FROM print_templates WHERE id=?", renamed.ID).Scan(&testedAt)
	if testedAt == nil {
		t.Fatal("renaming a tested draft cleared its print test")
	}
	moved := renamed.Body
	moved.Fields = append([]Field(nil), moved.Fields...)
	if moved.Fields[0].Alignment == "left" {
		moved.Fields[0].Alignment = "right"
	} else {
		moved.Fields[0].Alignment = "left"
	}
	command("print-templates/"+fourth.ID+"/draft", map[string]any{"version": renamed.Version, "name": "Renamed again", "body": moved}, 4, 5)
	h.s.e.DB.QueryRow("SELECT tested_at FROM print_templates WHERE id=?", renamed.ID).Scan(&testedAt)
	if testedAt != nil {
		t.Fatal("changing a tested draft's layout kept the stale print test")
	}
	independent := create()
	if independent.Body.FamilyID == root.ID {
		t.Fatal("templates with the same name were merged")
	}
	w := h.call("staff", "GET", "print-templates", nil)
	var list struct{ Data []savedTemplate }
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &list) != nil {
		t.Fatalf("reload failed: %d %s", w.Code, w.Body.String())
	}
	want := map[string]int64{root.ID: 1, second.ID: 2, third.ID: 3, fourth.ID: 4, independent.ID: 1}
	for _, row := range list.Data {
		if revision, ok := want[row.ID]; ok {
			if row.Revision != revision {
				t.Fatalf("reloaded %s revision = %d, want %d", row.ID, row.Revision, revision)
			}
			delete(want, row.ID)
		}
	}
	if len(want) != 0 {
		t.Fatalf("saved templates missing after reload: %v", want)
	}
}
