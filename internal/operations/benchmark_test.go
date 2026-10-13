//go:build windows

package operations

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/misktech/praxisrx/internal/auth"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
	"github.com/misktech/praxisrx/internal/store"
	"io"
	"math"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
	"unsafe"
)

// BenchmarkClinicSearchSave100000Visits10Clients uses an isolated real WAL file,
// 20,000 synthetic patients, 100,000 completed visits and room sessions, and ten
// real HTTP clients authenticated through the production session/CSRF middleware.
// Fixture creation and initial authentication are excluded from request timings.
func BenchmarkClinicSearchSave100000Visits10Clients(b *testing.B) {
	b.StopTimer()
	ctx := context.Background()
	db, err := store.Open(ctx, filepath.Join(b.TempDir(), "benchmark.db"))
	if err != nil {
		b.Fatal(err)
	}
	defer db.Close()
	hash, err := auth.HashPassword("BenchmarkPassword123!")
	if err != nil {
		b.Fatal(err)
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		b.Fatal(err)
	}
	for i := 0; i < 10; i++ {
		id := fmt.Sprintf("bench-%02d", i)
		if _, err = tx.Exec("INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES(?,'staff',?,?,?,'[\"*\"]',?)", id, id, "Benchmark Staff", hash, "2026-10-06T08:00:00Z"); err != nil {
			b.Fatal(err)
		}
	}
	patientStmt, err := tx.Prepare("INSERT INTO patients(id,name,dob,gender,created_at) VALUES(?,?,'2016-01-01','unknown','2022-10-05T08:00:00Z')")
	if err != nil {
		b.Fatal(err)
	}
	patientIDs := make([]string, 20000)
	for i := range patientIDs {
		patientIDs[i] = core.ID()
		if _, err = patientStmt.Exec(patientIDs[i], fmt.Sprintf("طفل القياس %06d", i)); err != nil {
			b.Fatal(err)
		}
	}
	patientStmt.Close()
	for _, id := range patientIDs {
		if err = identity.RefreshPatientSearch(ctx, tx, id); err != nil {
			b.Fatal(err)
		}
	}
	visitStmt, err := tx.Prepare("INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,observations,chief_complaint,clinical_finalized_at,created_at) VALUES(?,?,'consult','normal',?,?,1,'post_consultation','[\"weight\"]','{}','Benchmark recorded complaint',?,?)")
	if err != nil {
		b.Fatal(err)
	}
	roomStmt, err := tx.Prepare("INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES(?,?,?,'bench-00',?,'bench-00')")
	if err != nil {
		b.Fatal(err)
	}
	targets := make([]string, 10)
	for i := 0; i < 100000; i++ {
		id := core.ID()
		year := 2022 + i/20000
		arrived := fmt.Sprintf("%04d-10-05T08:00:00Z", year)
		entered := fmt.Sprintf("%04d-10-05T08:05:00Z", year)
		exited := fmt.Sprintf("%04d-10-05T08:15:00Z", year)
		if _, err = visitStmt.Exec(id, patientIDs[i%len(patientIDs)], arrived, arrived, exited, arrived); err != nil {
			b.Fatal(err)
		}
		if _, err = roomStmt.Exec(core.ID(), id, entered, exited); err != nil {
			b.Fatal(err)
		}
		if i >= 99990 {
			targets[i-99990] = id
		}
	}
	visitStmt.Close()
	roomStmt.Close()
	if err = tx.Commit(); err != nil {
		b.Fatal(err)
	}
	var visitCount int
	db.QueryRow("SELECT COUNT(*) FROM visits").Scan(&visitCount)
	if visitCount != 100000 {
		b.Fatal(visitCount)
	}
	var sqlite, wal string
	var synchronous int
	db.QueryRow("SELECT sqlite_version()").Scan(&sqlite)
	db.QueryRow("PRAGMA journal_mode").Scan(&wal)
	db.QueryRow("PRAGMA synchronous").Scan(&synchronous)
	e := core.New(db)
	e.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC) }
	authentication := auth.New(e, auth.Options{Development: true})
	mux := http.NewServeMux()
	authentication.Register(mux)
	New(e).Register(mux, authentication.Middleware)
	server := httptest.NewServer(mux)
	defer server.Close()
	clients := make([]*http.Client, 10)
	csrf := make([]string, 10)
	for i := range clients {
		jar, _ := cookiejar.New(nil)
		clients[i] = &http.Client{Jar: jar, Timeout: 30 * time.Second}
		response, err := clients[i].Post(server.URL+"/api/v1/staff/auth/login", "application/json", strings.NewReader(fmt.Sprintf(`{"username":"bench-%02d","password":"BenchmarkPassword123!"}`, i)))
		if err != nil {
			b.Fatal(err)
		}
		var login struct {
			Data struct {
				CSRF string `json:"csrf"`
			} `json:"data"`
		}
		if err = json.NewDecoder(response.Body).Decode(&login); err != nil {
			b.Fatal(err)
		}
		response.Body.Close()
		if response.StatusCode != 200 || login.Data.CSRF == "" {
			b.Fatalf("real login failed: %d", response.StatusCode)
		}
		csrf[i] = login.Data.CSRF
	}
	runtime.GC()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	var peakHeap = before.HeapAlloc
	var peakMu sync.Mutex
	done := make(chan struct{})
	sampleDone := make(chan struct{})
	go func() {
		defer close(sampleDone)
		ticker := time.NewTicker(10 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				var m runtime.MemStats
				runtime.ReadMemStats(&m)
				peakMu.Lock()
				if m.HeapAlloc > peakHeap {
					peakHeap = m.HeapAlloc
				}
				peakMu.Unlock()
			}
		}
	}()
	searchLatencies, saveLatencies := make([]time.Duration, b.N), make([]time.Duration, b.N)
	failures := make(chan error, 10)
	startGate := make(chan struct{})
	var wg sync.WaitGroup
	b.ResetTimer()
	b.StartTimer()
	for clientIndex := 0; clientIndex < 10; clientIndex++ {
		wg.Add(1)
		go func(clientIndex int) {
			defer wg.Done()
			<-startGate
			version := int64(1)
			for operation := clientIndex; operation < b.N; operation += 10 {
				start := time.Now()
				response, err := clients[clientIndex].Get(server.URL + "/api/v1/staff/patients?search=" + url.QueryEscape(fmt.Sprintf("طفل القياس %06d", 19990+clientIndex)))
				if err != nil {
					failures <- err
					return
				}
				io.Copy(io.Discard, response.Body)
				response.Body.Close()
				searchLatencies[operation] = time.Since(start)
				if response.StatusCode != 200 {
					failures <- fmt.Errorf("search status %d", response.StatusCode)
					return
				}
				body := fmt.Sprintf(`{"version":%d,"chiefComplaint":"Benchmark correction","observations":{"weight":{"value":15,"unit":"kg","measuredAt":"2026-10-06T08:55:00Z"}},"reason":"Benchmark measurement correction"}`, version)
				request, _ := http.NewRequest("POST", server.URL+"/api/v1/staff/visits/"+targets[clientIndex]+"/observations", strings.NewReader(body))
				request.Header.Set("Content-Type", "application/json")
				request.Header.Set("X-CSRF-Token", csrf[clientIndex])
				request.Header.Set("Idempotency-Key", fmt.Sprintf("bench-command-%d", operation))
				start = time.Now()
				response, err = clients[clientIndex].Do(request)
				if err != nil {
					failures <- err
					return
				}
				content, _ := io.ReadAll(response.Body)
				response.Body.Close()
				saveLatencies[operation] = time.Since(start)
				if response.StatusCode != 200 {
					failures <- fmt.Errorf("save status %d: %s", response.StatusCode, content)
					return
				}
				version++
			}
		}(clientIndex)
	}
	close(startGate)
	wg.Wait()
	b.StopTimer()
	close(done)
	<-sampleDone
	close(failures)
	for err := range failures {
		b.Fatal(err)
	}
	runtime.ReadMemStats(&after)
	peakMu.Lock()
	if after.HeapAlloc > peakHeap {
		peakHeap = after.HeapAlloc
	}
	heapPeak := peakHeap
	peakMu.Unlock()
	rss, peakRSS, err := benchmarkNativeMemory()
	if err != nil {
		b.Fatal(err)
	}
	b.ReportMetric(benchmarkPercentile(searchLatencies, 0.95), "search_p95_ms")
	b.ReportMetric(benchmarkPercentile(saveLatencies, 0.95), "save_p95_ms")
	b.ReportMetric(float64(heapPeak)/(1024*1024), "heap_peak_MiB")
	b.ReportMetric(float64(rss)/(1024*1024), "rss_MiB")
	b.ReportMetric(float64(peakRSS)/(1024*1024), "process_peak_rss_MiB")
	b.ReportMetric(float64(after.TotalAlloc-before.TotalAlloc)/float64(b.N), "request_pair_alloc_B")
	b.Logf("host=%s/%s go=%s logicalCPUs=%d SQLite=%s WAL=%s synchronous=%d patients=20000 visits=%d completedRoomSessions=100000 authenticatedClients=10 requestPairs=%d", runtime.GOOS, runtime.GOARCH, runtime.Version(), runtime.NumCPU(), sqlite, wal, synchronous, visitCount, b.N)
}
func benchmarkPercentile(values []time.Duration, fraction float64) float64 {
	copyValues := append([]time.Duration(nil), values...)
	sort.Slice(copyValues, func(i, j int) bool { return copyValues[i] < copyValues[j] })
	return float64(copyValues[int(math.Ceil(float64(len(copyValues))*fraction))-1]) / float64(time.Millisecond)
}
func benchmarkNativeMemory() (uint64, uint64, error) {
	type counters struct {
		Size, PageFaults                                                                                             uint32
		PeakWorkingSet, WorkingSet, PeakPagedPool, PagedPool, PeakNonPagedPool, NonPagedPool, Pagefile, PeakPagefile uintptr
	}
	var memory counters
	memory.Size = uint32(unsafe.Sizeof(memory))
	procedure := syscall.NewLazyDLL("psapi.dll").NewProc("GetProcessMemoryInfo")
	ok, _, err := procedure.Call(^uintptr(0), uintptr(unsafe.Pointer(&memory)), uintptr(memory.Size))
	if ok == 0 {
		return 0, 0, err
	}
	return uint64(memory.WorkingSet), uint64(memory.PeakWorkingSet), nil
}
