package core_test

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"testing"
)

func TestPaginationRejectsUnboundedOrMalformedRequests(t *testing.T) {
	for _, query := range []string{"limit=0", "limit=501", "limit=-1", "limit=abc", "offset=-1", "offset=10000001", "offset="} {
		if _, _, err := core.ParsePage(httptest.NewRequest("GET", "/records?"+query, nil)); err == nil {
			t.Fatalf("accepted %s", query)
		}
	}
	limit, offset, err := core.ParsePage(httptest.NewRequest("GET", "/records?limit=20&offset=40", nil))
	if err != nil || limit != 20 || offset != 40 {
		t.Fatal("explicit page rejected")
	}
	w := httptest.NewRecorder()
	core.ReplyPage(w, 2, 40, []string{"first", "second", "next"})
	if w.Header().Get("X-Has-More") != "true" || w.Header().Get("X-Page-Offset") != "40" {
		t.Fatal("missing complete-history navigation metadata")
	}
}
