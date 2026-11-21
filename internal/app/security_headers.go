package app

import (
	_ "embed"
	"encoding/json"
	"sort"
	"strings"
)

// security-headers.json is the single source for the browser security policy.
// The Vite development server reads the same file, so a page that violates the
// installed system's policy fails the same way during development.
//
//go:embed security-headers.json
var securityHeadersJSON []byte

type securityHeaderPolicy struct {
	ContentSecurityPolicy string            `json:"contentSecurityPolicy"`
	Headers               map[string]string `json:"headers"`
}

type securityHeader struct{ name, value string }

var browserSecurity = func() securityHeaderPolicy {
	var policy securityHeaderPolicy
	if err := json.Unmarshal(securityHeadersJSON, &policy); err != nil || !strings.Contains(policy.ContentSecurityPolicy, "{scriptHashes}") || len(policy.Headers) == 0 {
		panic("invalid embedded security-headers.json")
	}
	return policy
}()

// contentSecurityPolicy inserts the authorized inline-script hashes (each with
// a leading space, e.g. " 'sha256-…'") into the shared policy template.
func contentSecurityPolicy(scriptHashes string) string {
	return strings.Replace(browserSecurity.ContentSecurityPolicy, "{scriptHashes}", scriptHashes, 1)
}

func staticSecurityHeaders() []securityHeader {
	headers := make([]securityHeader, 0, len(browserSecurity.Headers))
	for name, value := range browserSecurity.Headers {
		headers = append(headers, securityHeader{name, value})
	}
	sort.Slice(headers, func(i, j int) bool { return headers[i].name < headers[j].name })
	return headers
}
