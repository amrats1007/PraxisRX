package store

import (
	"encoding/json"
	"path/filepath"
	"sort"
	"strings"
	"testing"
)

func TestNotificationCurationKeepsOnlyDeliveredCuratedNotifications(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	conn, err := db.Conn(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	// Refunds normally hang off payments and patients; only the requester matters here.
	if _, err = conn.ExecContext(t.Context(), `PRAGMA foreign_keys=OFF`); err != nil {
		t.Fatal(err)
	}
	if _, err = conn.ExecContext(t.Context(), `
INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES
 ('s1','staff','s1','s1','x','2026-01-01T00:00:00Z'),('s2','staff','s2','s2','x','2026-01-01T00:00:00Z'),
 ('g1','guardian','g1','g1','x','2026-01-01T00:00:00Z'),('g2','guardian','g2','g2','x','2026-01-01T00:00:00Z');
INSERT INTO refunds(id,payment_id,amount_minor,reason,requested_by,created_at) VALUES('r1','p1',100,'x','s1','2026-02-01T00:00:00Z');
INSERT INTO notification_policy_versions(version,from_seq,policy,created_at) VALUES(1,1,'{"enabled":true,"portals":{"staff":true,"guardian":false},"defaults":{"bell":false,"popup":false,"sound":false,"includeOwn":false},"quiet":{"enabled":true,"start":"22:00","end":"07:00"},"mute":{"until":"","allChannels":false},"presentation":{"durationSeconds":6,"volume":0.35},"rules":[{"id":"default-all-event-types","scope":"all","recipient":"everyone","enabled":false}]}','2026-01-01T00:00:00Z');
INSERT INTO settings(key,value,version,updated_at) SELECT 'notifications',policy,1,created_at FROM notification_policy_versions;
INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES
 ('booking','g1','booking_request.create','patient','2026-02-01T00:00:01Z'),
 ('backup','system:backup','backup.snapshot','backup','2026-02-01T00:00:02Z'),
 ('suppressed','g1','booking_request.create','patient','2026-02-01T00:00:03Z'),
 ('refund','s2','refund.approve','r1','2026-02-01T00:00:04Z'),
 ('moved','s1','appointment.update','ap1','2026-02-01T00:00:05Z'),
 ('shifted','s1','appointment.update','ap2','2026-02-01T00:00:05Z'),
 ('auto-message','g1','conversation.message','g1','2026-02-01T00:00:06Z'),
 ('message','s1','conversation.message','g1','2026-02-01T00:00:07Z'),
 ('own','s1','record.create','patient','2026-02-01T00:00:08Z'),
 ('guardian-booking','g1','booking_request.create','patient','2026-02-01T00:00:09Z');
INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES
 ('s1','k1','appointment.update','ap1','h','{}','2026-02-01T00:00:05Z'),
 ('s1','k2','conversation.message','g1','h','{}','2026-02-01T00:00:07Z');
INSERT INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en)
 SELECT u,e,COALESCE((SELECT seq FROM outbox WHERE id=e),999),1,b,0,0,d,'','' FROM (
  SELECT 's1' u,'booking' e,1 b,'delivered' d UNION ALL SELECT 's1','backup',1,'delivered'
  UNION ALL SELECT 's2','suppressed',0,'suppressed' UNION ALL SELECT 's1','refund',1,'delivered'
  UNION ALL SELECT 'g1','refund',1,'delivered' UNION ALL SELECT 'g1','moved',1,'delivered'
  UNION ALL SELECT 'g1','shifted',1,'delivered' UNION ALL SELECT 's2','auto-message',1,'delivered'
  UNION ALL SELECT 'g1','message',1,'delivered' UNION ALL SELECT 's1','own',1,'delivered'
  UNION ALL SELECT 'g2','guardian-booking',1,'delivered' UNION ALL SELECT 's1','vanished',1,'delivered');
INSERT INTO notification_reads(user_id,event_id,read_at) VALUES('s1','booking','2026-02-02T00:00:00Z'),('s1','backup','2026-02-02T00:00:00Z'),('g2','backup','2026-02-02T00:00:00Z');
DELETE FROM data_migrations WHERE key='notification-curation-v1';`); err != nil {
		t.Fatal(err)
	}
	if _, err = conn.ExecContext(t.Context(), `PRAGMA foreign_keys=ON`); err != nil {
		t.Fatal(err)
	}
	conn.Close()
	db.Close()

	db, err = openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	pairs := func(table string) string {
		t.Helper()
		rows, err := db.Query(`SELECT user_id||':'||event_id FROM ` + table)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		out := []string{}
		for rows.Next() {
			var v string
			if err := rows.Scan(&v); err != nil {
				t.Fatal(err)
			}
			out = append(out, v)
		}
		sort.Strings(out)
		return strings.Join(out, ",")
	}
	if got := pairs("notification_decisions"); got != "g1:message,g1:moved,s1:booking,s1:refund" {
		t.Fatalf("kept decisions %s", got)
	}
	if got := pairs("notification_reads"); got != "s1:booking" {
		t.Fatalf("kept reads %s", got)
	}
	if got := pairs("notification_unread"); got != "g1:message,g1:moved,s1:refund" {
		t.Fatalf("kept unread %s", got)
	}
	rows, err := db.Query(`PRAGMA foreign_key_check(notification_unread)`)
	if err != nil {
		t.Fatal(err)
	}
	if rows.Next() {
		t.Fatal("curation left unread entries without a decision")
	}
	rows.Close()

	var version int64
	var raw, mirrored string
	if err = db.QueryRow(`SELECT v.version,v.policy,s.value FROM notification_policy_versions v JOIN settings s ON s.key='notifications' AND s.version=v.version ORDER BY v.version DESC LIMIT 1`).Scan(&version, &raw, &mirrored); err != nil {
		t.Fatal(err)
	}
	var policy struct {
		Schema  int             `json:"schema"`
		Enabled bool            `json:"enabled"`
		Popup   bool            `json:"popup"`
		Sound   bool            `json:"sound"`
		Kinds   map[string]bool `json:"kinds"`
		Portals struct{ Staff, Guardian bool }
		Quiet   struct {
			Enabled    bool
			Start, End string
		}
		Rules []any `json:"rules"`
	}
	if err = json.Unmarshal([]byte(raw), &policy); err != nil {
		t.Fatal(err)
	}
	// The hidden install rule that turned every type off does not survive:
	// curated kinds start on, while the clinic's own master switches carry over.
	if version != 2 || raw != mirrored || policy.Schema != 2 || !policy.Enabled || !policy.Popup || policy.Sound || len(policy.Kinds) != 0 || policy.Rules != nil ||
		!policy.Portals.Staff || policy.Portals.Guardian || !policy.Quiet.Enabled || policy.Quiet.Start != "22:00" || policy.Quiet.End != "07:00" {
		t.Fatalf("converted policy v%d %s", version, raw)
	}
	var from, high int64
	if err = db.QueryRow(`SELECT v.from_seq,(SELECT MAX(seq) FROM outbox) FROM notification_policy_versions v WHERE version=2`).Scan(&from, &high); err != nil || from != high+1 {
		t.Fatalf("simple policy starts at %d after %d: %v", from, high, err)
	}
	db.Close()

	db, err = openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = db.QueryRow(`SELECT MAX(version) FROM notification_policy_versions`).Scan(&version); err != nil || version != 2 {
		t.Fatalf("curation ran twice: version %d %v", version, err)
	}
}

func TestNotificationCurationLeavesNewDatabasesToTheServer(t *testing.T) {
	db, err := Open(t.Context(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var versions, marker int
	if err := db.QueryRow(`SELECT (SELECT COUNT(*) FROM notification_policy_versions),(SELECT COUNT(*) FROM data_migrations WHERE key='notification-curation-v1')`).Scan(&versions, &marker); err != nil || versions != 0 || marker != 1 {
		t.Fatalf("new database: %d policy versions, marker %d, %v", versions, marker, err)
	}
}
