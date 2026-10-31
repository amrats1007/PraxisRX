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
	command("print-templates/"+fourth.ID+"/draft", map[string]any{"version": fourth.Version, "name": "Prescription", "body": fourth.Body}, 5, 1)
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
