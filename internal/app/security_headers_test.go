package app

import "testing"

func TestSharedSecurityPolicyKeepsInstalledHeaders(t *testing.T) {
	want := "default-src 'self'; script-src 'self' 'sha256-x'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
	if got := contentSecurityPolicy(" 'sha256-x'"); got != want {
		t.Fatalf("content security policy changed:\n got %s\nwant %s", got, want)
	}
	expected := map[string]string{"X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "X-Frame-Options": "DENY", "Permissions-Policy": "camera=(), microphone=(self), geolocation=()"}
	headers := staticSecurityHeaders()
	if len(headers) != len(expected) {
		t.Fatalf("unexpected static header set: %v", headers)
	}
	for _, header := range headers {
		if expected[header.name] != header.value {
			t.Fatalf("header %s = %q, want %q", header.name, header.value, expected[header.name])
		}
	}
}
