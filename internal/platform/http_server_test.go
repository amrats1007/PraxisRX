package platform

import (
	"net/http"
	"testing"
)

func TestClinicHTTPServerBoundsRequestsWithoutLimitingStreamWrites(t *testing.T) {
	server := NewClinicHTTPServer(http.NewServeMux())
	if server.ReadHeaderTimeout <= 0 || server.ReadTimeout <= server.ReadHeaderTimeout || server.IdleTimeout <= 0 {
		t.Fatal("clinic listeners need finite header, body and idle timeouts")
	}
	if server.WriteTimeout != 0 {
		t.Fatal("clinic event streams must be allowed to keep writing")
	}
}
