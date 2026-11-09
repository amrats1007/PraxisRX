package app

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

// TestClinicPerformance is deliberately opt-in: it creates only synthetic data
// in t.TempDir, uses the real HTTP/auth/SQLite stack, and never opens clinic data.
// PRAXISRX_PERF_VISITS=100000 go test ./internal/app -run '^TestClinicPerformance$' -count=1 -v -timeout=30m
// Increase PRAXISRX_PERF_VISITS to 500000, PRAXISRX_PERF_CLIENTS to 10/20,
// PRAXISRX_PERF_ROUNDS for repetition, and PRAXISRX_PERF_SOAK_SECONDS for endurance.
func TestClinicPerformance(t *testing.T) {
	if os.Getenv("PRAXISRX_PERF_VISITS") == "" {
		t.Skip("opt-in synthetic performance acceptance")
	}
	visits := performanceInt(t, "PRAXISRX_PERF_VISITS", 100000, 20000, 1000000)
	clients := performanceInt(t, "PRAXISRX_PERF_CLIENTS", 10, 1, 30)
	rounds := performanceInt(t, "PRAXISRX_PERF_ROUNDS", 10, 1, 10000)
	soak := performanceInt(t, "PRAXISRX_PERF_SOAK_SECONDS", 0, 0, 3600)
	a := testApp(t)
	a.Engine.Now = func() time.Time { return time.Date(2026, 10, 24, 9, 0, 0, 0, time.UTC) }
	actors := make([]fileClient, clients)
	for i := range actors {
		actors[i] = fileActor(t, a, fmt.Sprintf("perf-%d", i), "staff", []string{"*"})
	}
	performanceSeed(t, a, visits, clients)
	server := httptest.NewServer(a.Handler("development"))
	defer server.Close()
	httpClient := &http.Client{Timeout: 30 * time.Second}
	defer httpClient.CloseIdleConnections()
	collectTiming := true
	request := func(client int, method, path, body, key string) (time.Duration, error) {
		r, err := http.NewRequest(method, server.URL+"/api/v1"+path, strings.NewReader(body))
		if err != nil {
			return 0, err
		}
		r.AddCookie(actors[client].cookie)
		r.Header.Set("X-CSRF-Token", actors[client].csrf)
		r.Header.Set("Idempotency-Key", key)
		r.Header.Set("Content-Type", "application/json")
		start := time.Now()
		response, err := httpClient.Do(r)
		if err != nil {
			return time.Since(start), err
		}
		content, err := io.ReadAll(response.Body)
		response.Body.Close()
		if collectTiming && strings.HasPrefix(path, "/staff/dashboard") {
			t.Logf("dashboard_server_timing path=%s phases=%s", path, response.Header.Get("Server-Timing"))
		}
		elapsed := time.Since(start)
		if err != nil {
			return elapsed, err
		}
		if response.StatusCode != 200 {
			return elapsed, fmt.Errorf("%s: HTTP %d: %.500s", path, response.StatusCode, content)
		}
		if !json.Valid(content) {
			return elapsed, fmt.Errorf("invalid JSON: %s", path)
		}
		var envelope struct {
			Data json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(content, &envelope); err != nil {
			return elapsed, err
		}
		if strings.HasPrefix(path, "/staff/reception/day") {
			var data struct {
				Rows   []json.RawMessage
				Counts struct{ Waiting int }
			}
			if err := json.Unmarshal(envelope.Data, &data); err != nil || data.Counts.Waiting != 200 || len(data.Rows) != 50 {
				return elapsed, fmt.Errorf("reception fixture mismatch: waiting=%d rows=%d err=%v", data.Counts.Waiting, len(data.Rows), err)
			}
		} else if strings.HasPrefix(path, "/staff/dashboard") {
			var data struct {
				Waiting int
				Queue   []json.RawMessage
			}
			queueLimit := 200
			if !strings.Contains(path, "view=workday") {
				queueLimit = 20
			}
			if err := json.Unmarshal(envelope.Data, &data); err != nil || data.Waiting != 200 || len(data.Queue) != queueLimit {
				return elapsed, fmt.Errorf("dashboard fixture mismatch: waiting=%d queue=%d err=%v", data.Waiting, len(data.Queue), err)
			}
		} else if method == "GET" && (strings.HasPrefix(path, "/staff/patients?") || strings.HasPrefix(path, "/staff/visits?") || strings.HasPrefix(path, "/staff/records?")) {
			var data []map[string]any
			if err := json.Unmarshal(envelope.Data, &data); err != nil || len(data) == 0 {
				return elapsed, fmt.Errorf("empty fixture result %s err=%v", path, err)
			}
			if strings.Contains(path, "patientId=") {
				for _, row := range data {
					if row["patientId"] != "perf-p-19990" {
						return elapsed, fmt.Errorf("wrong patient in %s", path)
					}
				}
			}
		}
		return elapsed, nil
	}
	for client := 0; client < clients; client++ {
		start := time.Now()
		if _, err := request(client, "GET", "/staff/notifications?limit=40&channel=bell", "", ""); err != nil {
			t.Fatal(err)
		}
		t.Logf("notification_catchup client=%d backlog=1000 elapsed_ms=%.2f", client, float64(time.Since(start))/1e6)
	}
	paths := []struct{ name, path string }{
		{"search", "/staff/patients?search=19990&limit=20"},
		{"reception", "/staff/reception/day?status=waiting&sort=queue&limit=50"},
		{"dashboard", "/staff/dashboard?view=workday"},
		{"patient_visits", "/staff/visits?patientId=perf-p-19990&limit=20"},
		{"patient_records", "/staff/records?patientId=perf-p-19990&limit=20"},
		{"notifications", "/staff/notifications?limit=40&channel=bell"},
	}
	for _, p := range paths {
		d, err := request(0, "GET", p.path, "", "")
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("first_request %s %.2f_ms", p.name, float64(d)/float64(time.Millisecond))
	}
	if d, err := request(0, "GET", "/staff/dashboard?limit=20", "", ""); err != nil {
		t.Fatal(err)
	} else {
		t.Logf("full_lifetime_dashboard_once %.2f_ms (separate aggregate request)", float64(d)/float64(time.Millisecond))
	}
	collectTiming = false
	if os.Getenv("PRAXISRX_PERF_DIAG_ONLY") == "1" {
		return
	}
	runtime.GC()
	var memoryBefore, memoryAfter runtime.MemStats
	runtime.ReadMemStats(&memoryBefore)
	performanceProcessMemory(t, "before_traffic")
	poolBefore := a.Engine.DB.Stats()
	resourcesBefore := resourceHealth(a.Engine.DB)
	goroutinesBefore := runtime.NumGoroutine()
	var mu sync.Mutex
	samples := map[string][]time.Duration{}
	var failures []error
	versions := make([]int, clients)
	for i := range versions {
		versions[i] = 1
	}
	run := func(label string, count int, duration time.Duration, keepGoing func() bool) {
		var wg sync.WaitGroup
		start := time.Now()
		for client := 0; client < clients; client++ {
			wg.Add(1)
			go func(client int) {
				defer wg.Done()
				for round := 0; round < count || time.Since(start) < duration || (keepGoing != nil && keepGoing()); round++ {
					for pi := 0; pi < len(paths)+1; pi++ {
						name, method, path, body := "save", "POST", fmt.Sprintf("/staff/visits/perf-live-%d/observations", client), fmt.Sprintf(`{"version":%d,"chiefComplaint":"Synthetic performance check","observations":{},"reason":"Synthetic correction"}`, versions[client])
						if pi < len(paths) {
							p := paths[(pi+client)%len(paths)]
							name, method, path, body = p.name, "GET", p.path, ""
						}
						d, err := request(client, method, path, body, fmt.Sprintf("%s-%d-%d-%d", label, client, round, pi))
						mu.Lock()
						samples[label+"/"+name] = append(samples[label+"/"+name], d)
						if err != nil {
							failures = append(failures, err)
						}
						mu.Unlock()
						if err != nil {
							return
						}
						if method == "POST" {
							versions[client]++
						}
					}
				}
			}(client)
		}
		wg.Wait()
		t.Logf("phase=%s elapsed=%s", label, time.Since(start))
	}
	run("mixed", rounds, time.Duration(soak)*time.Second, nil)
	if _, err := a.Backup.InitializeRecovery("Synthetic-Performance-Recovery-Only-2026!"); err != nil {
		t.Fatal(err)
	}
	backupDone := make(chan error, 1)
	backupFinished := make(chan struct{})
	backupStart := time.Now()
	go func() {
		_, err := a.Backup.Snapshot(context.Background())
		backupDone <- err
		close(backupFinished)
	}()
	run("during_backup", 2, 0, func() bool {
		select {
		case <-backupFinished:
			return false
		default:
			return true
		}
	})
	if err := <-backupDone; err != nil {
		t.Error(err)
	}
	t.Logf("backup_phase_elapsed=%s (includes concurrent requests)", time.Since(backupStart))
	runtime.GC()
	runtime.ReadMemStats(&memoryAfter)
	performanceProcessMemory(t, "after_traffic_and_backup")
	poolAfter := a.Engine.DB.Stats()
	t.Logf("traffic_db_waits count=%d total_seconds=%.3f (excludes synthetic seeding)", poolAfter.WaitCount-poolBefore.WaitCount, (poolAfter.WaitDuration - poolBefore.WaitDuration).Seconds())
	t.Logf("resources_before=%v resources_after=%v", resourcesBefore, resourceHealth(a.Engine.DB))
	t.Logf("memory heap_before_MiB=%.2f heap_after_GC_MiB=%.2f goroutines_before=%d goroutines_after=%d db=%+v", float64(memoryBefore.HeapAlloc)/(1<<20), float64(memoryAfter.HeapAlloc)/(1<<20), goroutinesBefore, runtime.NumGoroutine(), a.Engine.DB.Stats())
	keys := make([]string, 0, len(samples))
	for name := range samples {
		keys = append(keys, name)
	}
	sort.Strings(keys)
	for _, name := range keys {
		values := samples[name]
		sort.Slice(values, func(i, j int) bool { return values[i] < values[j] })
		p95 := values[int(math.Ceil(float64(len(values))*.95))-1]
		p99 := values[int(math.Ceil(float64(len(values))*.99))-1]
		t.Logf("latency %s n=%d p50_ms=%.2f p95_ms=%.2f p99_ms=%.2f max_ms=%.2f", name, len(values), float64(values[len(values)/2])/1e6, float64(p95)/1e6, float64(p99)/1e6, float64(values[len(values)-1])/1e6)
		if p95 > time.Second {
			t.Errorf("performance budget exceeded: %s p95=%s > 1s", name, p95)
		}
	}
	for _, err := range failures {
		t.Error(err)
	}
	for i, version := range versions {
		var stored int
		if err := a.Engine.DB.QueryRow(`SELECT version FROM visits WHERE id=?`, fmt.Sprintf("perf-live-%d", i)).Scan(&stored); err != nil || stored != version {
			t.Errorf("save durability: client=%d stored=%d expected=%d err=%v", i, stored, version, err)
		}
	}
	var integrity string
	if err := a.Engine.DB.QueryRow("PRAGMA quick_check").Scan(&integrity); err != nil || integrity != "ok" {
		t.Errorf("integrity=%s err=%v", integrity, err)
	}
	foreignKeys, err := a.Engine.DB.Query("PRAGMA foreign_key_check")
	if err != nil {
		t.Fatal(err)
	}
	defer foreignKeys.Close()
	if foreignKeys.Next() {
		t.Error("foreign key violation after load")
	}
	if err := foreignKeys.Err(); err != nil {
		t.Error(err)
	}
}

func performanceInt(t *testing.T, key string, fallback, min, max int) int {
	t.Helper()
	if os.Getenv(key) == "" {
		return fallback
	}
	n, err := strconv.Atoi(os.Getenv(key))
	if err != nil || n < min || n > max {
		t.Fatalf("invalid %s", key)
	}
	return n
}

func performanceSeed(t *testing.T, a *App, visits, clients int) {
	t.Helper()
	start := time.Now()
	tx, err := a.Engine.DB.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	patients := 20000
	exec := func(q string, args ...any) {
		t.Helper()
		step := time.Now()
		if _, err := tx.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
		if time.Since(step) > 2*time.Second {
			t.Logf("seed_step %.65s elapsed=%s", q, time.Since(step))
		}
	}
	exec(`INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"opens":"08:00","closes":"23:00","days":[0,1,2,3,4,5,6],"workday":{"closesAt":"23:00"},"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consultation","enabled":true,"durationMinutes":15,"priceMinor":10000,"requiredFields":[]}]}','2026-10-24T08:00:00Z') ON CONFLICT(key) DO UPDATE SET value=excluded.value`)
	for i := 0; i < clients; i++ {
		id := fmt.Sprintf("perf-%d", i)
		exec(`INSERT INTO account_application_access(user_id,version) VALUES(?,1)`, id)
		role := "doctor"
		if i%2 == 1 {
			role = "assistant"
		}
		exec(`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES(?,?)`, id, role)
		for _, app := range core.ApplicationCatalog() {
			level := 5
			if app.ReadOnly {
				level = 1
			}
			exec(`INSERT INTO account_application_overrides(user_id,application_id,level) VALUES(?,?,?)`, id, app.ID, level)
		}
	}
	exec(`CREATE TEMP TABLE perf_numbers(n INTEGER PRIMARY KEY)`)
	exec(`WITH RECURSIVE n(x) AS(SELECT 0 UNION ALL SELECT x+1 FROM n WHERE x+1<?) INSERT INTO perf_numbers SELECT x FROM n`, visits)
	exec(`INSERT INTO patients(id,name,dob,gender,phone,created_at) SELECT 'perf-p-'||n,printf('طفل القياس %06d',n),'2015-01-01','unknown','01000000000','2010-01-01T08:00:00Z' FROM perf_numbers WHERE n<?`, patients)
	exec(`INSERT INTO patient_search_terms(patient_id,normalized_text) SELECT id,name||' '||phone FROM patients WHERE id LIKE 'perf-p-%'`)
	exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,observations,chief_complaint,created_at) SELECT 'perf-v-'||n,'perf-p-'||(n%?),'consult','normal',strftime('%Y-%m-%dT08:00:00Z','2010-01-01','+'||(n/200)||' days'),strftime('%Y-%m-%dT08:00:00Z','2010-01-01','+'||(n/200)||' days'),n%200,'post_consultation','[]','{}','Synthetic historical visit',strftime('%Y-%m-%dT08:00:00Z','2010-01-01','+'||(n/200)||' days') FROM perf_numbers`, patients)
	exec(`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at) SELECT 'perf-appt-'||n,v.patient_id,v.slot_at,strftime('%Y-%m-%dT08:15:00Z',v.slot_at),'consult','normal','phone',10000,'confirmed','perf-0',v.created_at FROM perf_numbers JOIN visits v ON v.id='perf-v-'||n`)
	exec(`INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order,active) SELECT 'perf-appt-'||n,substr(v.arrived_at,1,10),(n%200)+1,0 FROM perf_numbers JOIN visits v ON v.id='perf-v-'||n WHERE n%2=0`)
	exec(`UPDATE visits SET appointment_id='perf-appt-'||substr(id,8),status=CASE CAST(substr(id,8) AS INTEGER)%4 WHEN 0 THEN 'waiting' WHEN 1 THEN 'in_room' WHEN 2 THEN 'post_consultation' ELSE 'cancelled' END WHERE id LIKE 'perf-v-%'`)
	exec(`INSERT INTO clinic_workdays(id,day,starts_at,ends_at,next_day_at,definition,definition_version,created_at) SELECT DISTINCT 'perf-day-'||substr(arrived_at,1,10),substr(arrived_at,1,10),substr(arrived_at,1,10)||'T00:00:00Z',substr(arrived_at,1,10)||'T20:00:00Z',strftime('%Y-%m-%dT00:00:00Z',arrived_at,'+1 day'),'{"closesAt":"23:00"}',1,arrived_at FROM visits WHERE id LIKE 'perf-v-%'`)
	exec(`INSERT INTO visit_lifecycle(visit_id,workday_id,lifecycle,closed_at,close_reason) SELECT id,'perf-day-'||substr(arrived_at,1,10),'closed',strftime('%Y-%m-%dT00:00:00Z',arrived_at,'+1 day'),'workday_rollover' FROM visits WHERE id LIKE 'perf-v-%'`)
	exec(`DELETE FROM workday_pending_visits`)
	exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) SELECT 'perf-room-'||n,'perf-v-'||n, v.arrived_at,'perf-0',strftime('%Y-%m-%dT08:15:00Z',v.arrived_at),'perf-0' FROM perf_numbers JOIN visits v ON v.id='perf-v-'||n`)
	exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) SELECT 'perf-record-'||id,patient_id,id,'note','{"text":"Synthetic historical clinical note for performance verification only"}','saved','perf-0',created_at FROM visits WHERE id LIKE 'perf-v-%'`)
	exec(`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) SELECT 'perf-charge-'||id,patient_id,id,'consultation',10000,'perf-0',created_at FROM visits WHERE id LIKE 'perf-v-%'`)
	exec(`INSERT INTO payments(id,patient_id,visit_id,method,amount_minor,actor_id,created_at) SELECT 'perf-pay-'||id,patient_id,id,'cash',10000,'perf-0',created_at FROM visits WHERE id LIKE 'perf-v-%'`)
	exec(`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) SELECT 'perf-allocation-'||id,'perf-pay-'||id,'perf-charge-'||id,10000,'Synthetic allocation','perf-0',created_at FROM visits WHERE id LIKE 'perf-v-%'`)
	exec(`INSERT INTO outbox(id,actor_id,action,resource,created_at) SELECT 'perf-event-'||n,'historical','visit.observations','perf-v-'||n,'2026-10-23T08:00:00Z' FROM perf_numbers`)
	exec(`INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) SELECT 'historical','perf-command-'||n,'visit.observations','perf-v-'||n,'synthetic','{}','2026-10-23T08:00:00Z' FROM perf_numbers`)
	exec(`INSERT INTO command_applications(actor_id,command_key,applications) SELECT actor_id,command_key,'["intake","clinical"]' FROM commands WHERE actor_id='historical'`)
	// Seed existing read receipts first, avoiding millions of transient derived
	// unread rows that would immediately be removed during fixture preparation.
	exec(`INSERT INTO notification_reads(user_id,event_id,read_at) SELECT u.id,o.id,'2026-10-23T09:00:00Z' FROM users u CROSS JOIN outbox o WHERE u.id LIKE 'perf-%' AND o.id LIKE 'perf-event-%' AND o.seq%10<>0`)
	exec(`INSERT INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en) SELECT u.id,o.id,o.seq,1,1,0,0,'delivered','','' FROM users u CROSS JOIN outbox o WHERE u.id LIKE 'perf-%' AND o.id LIKE 'perf-event-%'`)
	for i := 0; i < clients; i++ {
		exec(`INSERT INTO notification_cursors(user_id,seq) SELECT ?,MAX(seq)-1000 FROM outbox`, fmt.Sprintf("perf-%d", i))
	}
	exec(`DELETE FROM notification_decisions WHERE seq>(SELECT MAX(seq)-1000 FROM outbox)`)
	exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) SELECT 'perf-live-'||n,'perf-p-'||n,'consult','normal','2026-10-24T08:00:00Z','2026-10-24T08:00:00Z',n,'waiting','[]','2026-10-24T08:00:00Z' FROM perf_numbers WHERE n<200`)
	exec(`DROP TABLE perf_numbers`)
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if err := a.Engine.SyncWorkday(context.Background()); err != nil {
		t.Fatal(err)
	}
	// The artificial multi-million-row seed is one huge transaction; ordinary
	// clinic transactions are small. Start traffic with its WAL checkpointed.
	if _, err := a.Engine.DB.Exec("PRAGMA wal_checkpoint(TRUNCATE)"); err != nil {
		t.Fatal(err)
	}
	var sqlite, wal string
	var synchronous, pages, pageSize int
	for _, q := range []struct {
		sql string
		out any
	}{{"SELECT sqlite_version()", &sqlite}, {"PRAGMA journal_mode", &wal}, {"PRAGMA synchronous", &synchronous}, {"PRAGMA page_count", &pages}, {"PRAGMA page_size", &pageSize}} {
		if err := a.Engine.DB.QueryRow(q.sql).Scan(q.out); err != nil {
			t.Fatal(err)
		}
	}
	t.Logf("fixture patients=%d archived_visits=%d historical_appointments=%d live_visits=200 records=%d payments=%d events=%d managed_clients=%d decisions_per_client=%d db_MiB=%.2f SQLite=%s WAL=%s synchronous=%d runtime=%s/%s %s CPUs=%d seed_elapsed=%s", patients, visits, visits, visits, visits, visits, clients, visits-1000, float64(pages*pageSize)/(1<<20), sqlite, wal, synchronous, runtime.GOOS, runtime.GOARCH, runtime.Version(), runtime.NumCPU(), time.Since(start))
}
