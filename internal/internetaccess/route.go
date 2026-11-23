package internetaccess

import (
	"net"
	"net/http"
	"strings"
)

// Decision is the routing outcome for one request on the internet listener.
// Exactly one of Redirect, Code, or the allowed portals is meaningful.
type Decision struct {
	Staff, Guardian bool
	Redirect        string
	Code            string
	Status          int
}

func Decide(s Settings, rawHost, method, path, requestURI string) Decision {
	host := normalHost(rawHost)
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	if !s.Enabled() {
		return Decision{Code: "remote_access_disabled", Status: http.StatusForbidden}
	}
	page := (method == http.MethodGet || method == http.MethodHead) && !strings.HasPrefix(path, "/api/")
	staff, guardian := s.PortalsAt(host)
	if !staff && !guardian {
		if entry, ok := s.Retired(host); ok {
			portal := entry.Portal
			if portal == "both" {
				portal = portalForPath(path)
			}
			return redirectTo(s, portal, page, requestURI)
		}
		return Decision{Code: "forbidden", Status: http.StatusForbidden}
	}
	if page && s.Mode == ModeSplit {
		if wanted := pagePortal(path); wanted != "" && s.Origin(wanted) != "" && (wanted == "staff" && !staff || wanted == "guardian" && !guardian) {
			return Decision{Redirect: s.Origin(wanted) + requestURI}
		}
	}
	if strings.HasPrefix(path, "/api/v1/") {
		switch {
		case strings.HasPrefix(path, "/api/v1/staff/"):
			if !staff {
				return blocked(s)
			}
		case strings.HasPrefix(path, "/api/v1/guardian/"):
			if !guardian {
				return blocked(s)
			}
		case strings.HasPrefix(path, "/api/v1/public/"), path == "/api/v1/health", path == "/api/v1/setup" && method == http.MethodGet:
		default:
			return Decision{Code: "not_found", Status: http.StatusNotFound}
		}
	}
	return Decision{Staff: staff, Guardian: guardian}
}

func pagePortal(path string) string {
	switch {
	case path == "/staff" || strings.HasPrefix(path, "/staff/"):
		return "staff"
	case path == "/guardian" || strings.HasPrefix(path, "/guardian/"):
		return "guardian"
	}
	return ""
}

func portalForPath(path string) string {
	if pagePortal(path) == "staff" || strings.HasPrefix(path, "/api/v1/staff/") {
		return "staff"
	}
	return "guardian"
}

func redirectTo(s Settings, portal string, page bool, requestURI string) Decision {
	origin := s.Origin(portal)
	if origin == "" {
		other := "staff"
		if portal == "staff" {
			other = "guardian"
		}
		origin = s.Origin(other)
	}
	if origin == "" {
		return Decision{Code: "remote_access_disabled", Status: http.StatusForbidden}
	}
	if !page {
		return Decision{Code: "use_clinic_address", Status: http.StatusMisdirectedRequest}
	}
	return Decision{Redirect: origin + requestURI}
}

func blocked(s Settings) Decision {
	if s.Mode == ModeSingle {
		return Decision{Code: "remote_access_disabled", Status: http.StatusForbidden}
	}
	return Decision{Code: "not_found", Status: http.StatusNotFound}
}
