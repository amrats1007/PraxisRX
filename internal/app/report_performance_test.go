package app

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"testing"
	"time"
)

func TestClinicReportPerformance(t *testing.T) {
	if os.Getenv("PRAXISRX_PERF_VISITS") == "" {
		t.Skip("opt-in synthetic report acceptance")
	}
	visits := performanceInt(t, "PRAXISRX_PERF_VISITS", 100000, 20000, 1000000)
	a := testApp(t)
	a.Engine.Now = func() time.Time { return time.Date(2026, 10, 24, 9, 0, 0, 0, time.UTC) }
	fileActor(t, a, "perf-0", "staff", []string{"*"})
	reporter := fileActor(t, a, "performance-reporter", "staff", []string{"*"})
	performanceSeed(t, a, visits, 1)
	server := httptest.NewServer(a.Handler("development"))
	defer server.Close()
	client := &http.Client{Timeout: 30 * time.Second}
	defer client.CloseIdleConnections()

	for _, check := range []struct {
		name, path string
		maxLatency time.Duration
		maxBytes   int
		wantVisits int
	}{
		{"summary_day", "/staff/reports?view=summary&from=2010-01-02&to=2010-01-02", 2 * time.Second, 128 << 10, 200},
		{"summary_year", "/staff/reports?view=summary&from=2010-01-01&to=2010-12-31", 5 * time.Second, 128 << 10, min(73000, visits)},
		{"appointments_csv", "/staff/reports/export?report=appointments&format=csv&from=2010-01-01&to=2010-01-30", 2500 * time.Millisecond, 1 << 20, 0},
	} {
		t.Run(check.name, func(t *testing.T) {
			const repetitions = 7
			samples := make([]time.Duration, 0, repetitions)
			var responseBytes int
			for attempt := 0; attempt <= repetitions; attempt++ {
				request, err := http.NewRequestWithContext(t.Context(), http.MethodGet, server.URL+"/api/v1"+check.path, nil)
				if err != nil {
					t.Fatal(err)
				}
				request.AddCookie(reporter.cookie)
				start := time.Now()
				response, err := client.Do(request)
				if err != nil {
					t.Fatal(err)
				}
				body, err := io.ReadAll(io.LimitReader(response.Body, int64(check.maxBytes)+1))
				response.Body.Close()
				elapsed := time.Since(start)
				if err != nil || response.StatusCode != http.StatusOK {
					t.Fatalf("report HTTP %d: %.300s (%v)", response.StatusCode, body, err)
				}
				if len(body) > check.maxBytes {
					t.Fatalf("report body exceeds %d bytes", check.maxBytes)
				}
				responseBytes = max(responseBytes, len(body))
				if check.wantVisits > 0 {
					var envelope struct {
						Data struct {
							Visits              int   `json:"visits"`
							SourceEventSequence int64 `json:"sourceEventSequence"`
							Financial           struct {
								Allocations json.RawMessage `json:"allocations"`
							} `json:"financial"`
						} `json:"data"`
					}
					if err := json.Unmarshal(body, &envelope); err != nil {
						t.Fatal(err)
					}
					if envelope.Data.Visits != check.wantVisits || envelope.Data.SourceEventSequence == 0 || envelope.Data.Financial.Allocations != nil {
						t.Fatalf("summary lost its snapshot or included allocation detail: visits=%d event=%d", envelope.Data.Visits, envelope.Data.SourceEventSequence)
					}
				} else if !bytes.Contains(body, []byte("snapshot")) || bytes.Count(body, []byte{'\n'}) < 6000 {
					t.Fatal("appointment export is missing its rows or snapshot")
				}
				if attempt == 0 {
					t.Logf("first_request %s %s", check.name, elapsed)
				} else {
					samples = append(samples, elapsed)
				}
			}
			slices.Sort(samples)
			p95 := samples[(95*len(samples)+99)/100-1]
			t.Logf("report_latency name=%s n=%d p50=%s p95=%s body_bytes=%d", check.name, len(samples), samples[len(samples)/2], p95, responseBytes)
			if p95 > check.maxLatency {
				t.Errorf("p95 %s exceeds budget %s", p95, check.maxLatency)
			}
		})
	}
}
