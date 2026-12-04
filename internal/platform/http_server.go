package platform

import (
	"net"
	"net/http"
	"time"

	"golang.org/x/net/netutil"
)

func NewClinicHTTPServer(handler http.Handler) *http.Server {
	return &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       2 * time.Minute,
		IdleTimeout:       90 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}
}

func LimitClinicHTTPListener(listener net.Listener) net.Listener {
	return netutil.LimitListener(listener, 256)
}
