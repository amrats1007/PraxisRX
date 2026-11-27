package auth

import (
	"database/sql"
	"encoding/json"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

type defaultPolicyRow struct {
	ID, Kind, Language, Title, Content, CreatedAt string
	Version, Published                            int
}

func defaultPolicyRows(t *testing.T, db *sql.DB) []defaultPolicyRow {
	t.Helper()
	rows, err := db.Query("SELECT id,kind,language,title,content,version,published,created_at FROM policies ORDER BY kind,language,version")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	result := []defaultPolicyRow{}
	for rows.Next() {
		var row defaultPolicyRow
		if err := rows.Scan(&row.ID, &row.Kind, &row.Language, &row.Title, &row.Content, &row.Version, &row.Published, &row.CreatedAt); err != nil {
			t.Fatal(err)
		}
		result = append(result, row)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return result
}

func TestDefaultPoliciesSeedPublishedBilingualCatalogAndRemainStable(t *testing.T) {
	f := fixture(t)
	stamp := time.Date(2026, 10, 13, 12, 0, 0, 0, time.UTC)
	if err := EnsureDefaultPolicies(t.Context(), f.db, func() time.Time { return stamp }); err != nil {
		t.Fatal(err)
	}
	first := defaultPolicyRows(t, f.db)
	if len(first) != 6 {
		t.Fatalf("fresh clinic has %d default policies, want six", len(first))
	}
	titles := map[string]string{
		"terms/ar": "شروط الاستخدام", "terms/en": "Terms of Use",
		"privacy/ar": "الخصوصية وتأمين البيانات", "privacy/en": "Privacy and Data Security",
		"refund/ar": "شروط الاسترداد", "refund/en": "Refund Terms",
	}
	for _, policy := range first {
		key := policy.Kind + "/" + policy.Language
		if policy.ID == "" || policy.Title != titles[key] || strings.TrimSpace(policy.Content) == "" || policy.Version != 1 || policy.Published != 1 || policy.CreatedAt != "2026-10-13T12:00:00Z" {
			t.Fatalf("invalid published default %s: %+v", key, policy)
		}
		delete(titles, key)
	}
	if len(titles) != 0 {
		t.Fatalf("missing bilingual defaults: %v", titles)
	}
	if err := EnsureDefaultPolicies(t.Context(), f.db, func() time.Time { return stamp.Add(time.Hour) }); err != nil {
		t.Fatal(err)
	}
	if second := defaultPolicyRows(t, f.db); !reflect.DeepEqual(first, second) {
		t.Fatalf("repeated initialization changed existing policies: before=%+v after=%+v", first, second)
	}
	var acknowledgements int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM acknowledgements").Scan(&acknowledgements); err != nil || acknowledgements != 0 {
		t.Fatalf("defaults fabricated consent: count=%d err=%v", acknowledgements, err)
	}
}

func TestDefaultPoliciesPreserveWholeKindForPublishedAndDraftVersions(t *testing.T) {
	for _, tc := range []struct {
		name, language string
		published      int
	}{
		{"published Arabic", "ar", 1},
		{"draft English", "en", 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := fixture(t)
			if _, err := f.db.Exec("INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES('clinic-terms','terms',?,'Custom terms','Clinic-authored text',7,?,'legacy-created')", tc.language, tc.published); err != nil {
				t.Fatal(err)
			}
			before := defaultPolicyRows(t, f.db)[0]
			if err := EnsureDefaultPolicies(t.Context(), f.db, time.Now); err != nil {
				t.Fatal(err)
			}
			after := defaultPolicyRows(t, f.db)
			if len(after) != 5 {
				t.Fatalf("existing kind gained a default translation or absent kinds were not initialized: %+v", after)
			}
			terms := 0
			for _, policy := range after {
				if policy.Kind == "terms" {
					terms++
					if policy != before {
						t.Fatalf("existing policy was rewritten: before=%+v after=%+v", before, policy)
					}
				}
			}
			if terms != 1 {
				t.Fatalf("existing kind gained a generic policy: %d", terms)
			}
		})
	}
}

func TestDefaultPoliciesPreserveLegacyVersionsAndAcknowledgements(t *testing.T) {
	f := fixture(t)
	f.actor("guardian", "guardian", nil)
	for _, row := range []defaultPolicyRow{
		{ID: "terms-published", Kind: "terms", Language: "en", Version: 3, Published: 1},
		{ID: "terms-draft", Kind: "terms", Language: "en", Version: 4, Published: 0},
		{ID: "privacy-custom", Kind: "privacy", Language: "ar", Version: 2, Published: 1},
		{ID: "refund-custom", Kind: "refund", Language: "en", Version: 5, Published: 1},
	} {
		if _, err := f.db.Exec("INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES(?,?,?,'Clinic policy','Existing clinic text',?,?,'legacy-created')", row.ID, row.Kind, row.Language, row.Version, row.Published); err != nil {
			t.Fatal(err)
		}
		if row.Published == 1 {
			if _, err := f.db.Exec("INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES('guardian',?,'legacy-acknowledged')", row.ID); err != nil {
				t.Fatal(err)
			}
		}
	}
	before := defaultPolicyRows(t, f.db)
	if err := EnsureDefaultPolicies(t.Context(), f.db, time.Now); err != nil {
		t.Fatal(err)
	}
	if after := defaultPolicyRows(t, f.db); !reflect.DeepEqual(before, after) {
		t.Fatalf("existing policy history changed: before=%+v after=%+v", before, after)
	}
	var count, retained int
	if err := f.db.QueryRow("SELECT COUNT(*),SUM(acknowledged_at='legacy-acknowledged') FROM acknowledgements WHERE user_id='guardian'").Scan(&count, &retained); err != nil || count != 3 || retained != 3 {
		t.Fatalf("legacy acknowledgements changed: count=%d retained=%d err=%v", count, retained, err)
	}
	if acknowledged, err := f.svc.GuardianPoliciesAcknowledged(t.Context(), "guardian"); err != nil || !acknowledged {
		t.Fatalf("valid legacy consent was invalidated: acknowledged=%v err=%v", acknowledged, err)
	}
}

func TestDefaultPoliciesRollBackAllInsertionsAndAllowRetry(t *testing.T) {
	f := fixture(t)
	if _, err := f.db.Exec("CREATE TRIGGER reject_refund_defaults BEFORE INSERT ON policies WHEN NEW.kind='refund' BEGIN SELECT RAISE(ABORT,'synthetic default insertion failure'); END"); err != nil {
		t.Fatal(err)
	}
	if err := EnsureDefaultPolicies(t.Context(), f.db, time.Now); err == nil {
		t.Fatal("default insertion failure was hidden")
	}
	if rows := defaultPolicyRows(t, f.db); len(rows) != 0 {
		t.Fatalf("failed initialization partially published policies: %+v", rows)
	}
	if _, err := f.db.Exec("DROP TRIGGER reject_refund_defaults"); err != nil {
		t.Fatal(err)
	}
	if err := EnsureDefaultPolicies(t.Context(), f.db, time.Now); err != nil {
		t.Fatal(err)
	}
	if rows := defaultPolicyRows(t, f.db); len(rows) != 6 {
		t.Fatalf("retry published %d policies, want six", len(rows))
	}
}

func TestDefaultPoliciesEditingPublishedDefaultPreservesHistoryAndConsent(t *testing.T) {
	f := fixture(t)
	if err := EnsureDefaultPolicies(t.Context(), f.db, time.Now); err != nil {
		t.Fatal(err)
	}
	original := defaultPolicyRows(t, f.db)
	if len(original) != 6 {
		t.Fatalf("wanted six initial defaults, got %d", len(original))
	}
	byPair := map[string]defaultPolicyRow{}
	byID := map[string]defaultPolicyRow{}
	for _, row := range original {
		byPair[row.Kind+"/"+row.Language] = row
		byID[row.ID] = row
	}
	admin := f.actor("policy-admin", "staff", []string{"settings.manage"})
	denied := f.actor("policy-staff", "staff", []string{"clinical.read"})
	guardian := f.actor("policy-guardian-en", "guardian", nil)
	arabicGuardian := f.actor("policy-guardian-ar", "guardian", nil)
	acceptedAt := time.Now().UTC()
	f.svc.e.Now = func() time.Time { return acceptedAt }
	englishIDs := []string{byPair["terms/en"].ID, byPair["privacy/en"].ID, byPair["refund/en"].ID}
	arabicIDs := []string{byPair["terms/ar"].ID, byPair["privacy/ar"].ID, byPair["refund/ar"].ID}
	for _, acceptance := range []struct {
		client authClient
		ids    []string
	}{
		{guardian, englishIDs},
		{arabicGuardian, arabicIDs},
	} {
		out := f.request(acceptance.client, "POST", "/api/v1/guardian/policies/acknowledge", "accept-defaults", core.JSON(map[string]any{"policyIds": acceptance.ids}))
		wantStatus(t, out, 200)
		if data(t, out)["acknowledged"] != true {
			t.Fatal("consent to three defaults in one language was not accepted")
		}
		status := f.request(acceptance.client, "GET", "/api/v1/guardian/policies", "", "")
		wantStatus(t, status, 200)
		if data(t, status)["acknowledged"] != true {
			t.Fatal("single-language consent did not satisfy the current policy gate")
		}
	}
	englishAcknowledgements := func() map[string]string {
		rows, err := f.db.Query("SELECT policy_id,acknowledged_at FROM acknowledgements WHERE user_id='policy-guardian-en'")
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		result := map[string]string{}
		for rows.Next() {
			var id, stamp string
			if err := rows.Scan(&id, &stamp); err != nil {
				t.Fatal(err)
			}
			result[id] = stamp
		}
		if err := rows.Err(); err != nil {
			t.Fatal(err)
		}
		return result
	}
	originalAcknowledgements := englishAcknowledgements()
	if len(originalAcknowledgements) != 3 {
		t.Fatalf("initial English consent created %d acknowledgements, want three", len(originalAcknowledgements))
	}
	for _, id := range englishIDs {
		if originalAcknowledgements[id] != core.Time(acceptedAt) {
			t.Fatalf("initial consent missing for default %s", id)
		}
	}
	editBody := `{"kind":"terms","language":"en","title":"Clinic terms, revised","content":"The clinic has published revised terms for its services.","published":true}`
	wantStatus(t, f.request(denied, "POST", "/api/v1/staff/policies", "denied-edit", editBody), 403)
	if after := defaultPolicyRows(t, f.db); !reflect.DeepEqual(after, original) {
		t.Fatal("staff without settings.manage created or changed a policy version")
	}
	f.svc.e.Now = func() time.Time { return acceptedAt.Add(time.Hour) }
	edited := f.request(admin, "POST", "/api/v1/staff/policies", "publish-revised-terms", editBody)
	wantStatus(t, edited, 200)
	editResult := data(t, edited)
	newID, ok := editResult["id"].(string)
	if !ok || newID == "" || newID == byPair["terms/en"].ID || editResult["version"] != float64(2) {
		t.Fatalf("published edit did not create a distinct version 2: %v", editResult)
	}
	replay := f.request(admin, "POST", "/api/v1/staff/policies", "publish-revised-terms", editBody)
	wantStatus(t, replay, 200)
	if !reflect.DeepEqual(data(t, replay), editResult) {
		t.Fatal("replayed publication changed its ID or version")
	}
	all := defaultPolicyRows(t, f.db)
	if len(all) != 7 {
		t.Fatalf("one publication and its replay produced %d policy rows, want seven", len(all))
	}
	retained := 0
	for _, row := range all {
		if old, exists := byID[row.ID]; exists {
			retained++
			if row != old {
				t.Fatalf("publication rewrote historical default %s", row.ID)
			}
		}
	}
	if retained != 6 {
		t.Fatalf("publication retained %d original rows, want six", retained)
	}
	public := f.request(authClient{}, "GET", "/api/v1/public/policies", "", "")
	wantStatus(t, public, 200)
	var visible struct {
		Data []struct {
			ID, Kind, Language, Title, Content string
			Version                            int
			Published                          bool
		}
	}
	if err := json.Unmarshal(public.Body.Bytes(), &visible); err != nil {
		t.Fatal(err)
	}
	if len(visible.Data) != 6 {
		t.Fatalf("public API returned %d latest policies, want six", len(visible.Data))
	}
	seen := map[string]bool{}
	for _, row := range visible.Data {
		pair := row.Kind + "/" + row.Language
		if seen[pair] || !row.Published {
			t.Fatalf("public API returned a duplicate or unpublished policy: %s", pair)
		}
		seen[pair] = true
		if pair == "terms/en" {
			if row.ID != newID || row.Version != 2 || row.Title != "Clinic terms, revised" || row.Content != "The clinic has published revised terms for its services." {
				t.Fatal("public API did not expose the published English revision")
			}
		} else if old, exists := byPair[pair]; !exists || row.ID != old.ID || row.Version != old.Version || row.Title != old.Title || row.Content != old.Content {
			t.Fatalf("public API changed an unedited policy: %s", pair)
		}
		if row.ID == byPair["terms/en"].ID {
			t.Fatal("public API still exposed the superseded English default")
		}
	}
	for _, statusCase := range []struct {
		client authClient
		want   bool
	}{
		{guardian, false},
		{arabicGuardian, true},
	} {
		status := f.request(statusCase.client, "GET", "/api/v1/guardian/policies", "", "")
		wantStatus(t, status, 200)
		if data(t, status)["acknowledged"] != statusCase.want {
			t.Fatalf("English publication produced the wrong language-specific consent status: %s", status.Body.String())
		}
	}
	if after := englishAcknowledgements(); !reflect.DeepEqual(after, originalAcknowledgements) {
		t.Fatal("publication changed existing acknowledgement IDs or timestamps")
	}
	currentIDs := []string{newID, byPair["privacy/en"].ID, byPair["refund/en"].ID}
	accepted := f.request(guardian, "POST", "/api/v1/guardian/policies/acknowledge", "accept-revised-terms", core.JSON(map[string]any{"policyIds": currentIDs}))
	wantStatus(t, accepted, 200)
	if data(t, accepted)["acknowledged"] != true {
		t.Fatal("consent to the current three English versions was not accepted")
	}
	status := f.request(guardian, "GET", "/api/v1/guardian/policies", "", "")
	wantStatus(t, status, 200)
	if data(t, status)["acknowledged"] != true {
		t.Fatal("current English consent did not restore acknowledgement status")
	}
	afterAcknowledgements := englishAcknowledgements()
	if len(afterAcknowledgements) != 4 || afterAcknowledgements[newID] != core.Time(acceptedAt.Add(time.Hour)) {
		t.Fatalf("renewed English consent produced the wrong four-row history: %v", afterAcknowledgements)
	}
	for id, stamp := range originalAcknowledgements {
		if afterAcknowledgements[id] != stamp {
			t.Fatalf("renewed consent rewrote original acknowledgement %s", id)
		}
	}
	for _, id := range arabicIDs {
		if _, exists := afterAcknowledgements[id]; exists {
			t.Fatal("English consent fabricated an Arabic acknowledgement")
		}
	}
}
