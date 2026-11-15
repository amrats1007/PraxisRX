package documents

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestDocumentWorkRejectsExcessWithoutGrowingQueue(t *testing.T) {
	s := New(nil, nil)
	entered, release := make(chan struct{}, 2), make(chan struct{})
	handler := s.documentBudget(func(w http.ResponseWriter, r *http.Request) { entered <- struct{}{}; <-release; w.WriteHeader(204) })
	done := make(chan struct{}, 2)
	for i := 0; i < 2; i++ {
		go func() { handler(httptest.NewRecorder(), httptest.NewRequest("GET", "/", nil)); done <- struct{}{} }()
	}
	<-entered
	<-entered
	out := httptest.NewRecorder()
	handler(out, httptest.NewRequest("GET", "/", nil))
	if out.Code != 503 || out.Header().Get("Retry-After") != "2" {
		t.Fatalf("unbounded admission: %d", out.Code)
	}
	close(release)
	<-done
	<-done
	out = httptest.NewRecorder()
	s.documentBudget(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })(out, httptest.NewRequest("GET", "/", nil))
	if out.Code != 204 {
		t.Fatal("slots not released")
	}
}
