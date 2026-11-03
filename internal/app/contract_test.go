package app

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPublishedContractMatchesRegisteredCommands(t *testing.T) {
	a := testApp(t)
	var spec struct {
		OpenAPI string                                `json:"openapi"`
		Paths   map[string]map[string]json.RawMessage `json:"paths"`
	}
	if err := json.Unmarshal(apiContract, &spec); err != nil {
		t.Fatal(err)
	}
	if spec.OpenAPI != "3.1.0" {
		t.Fatal("missing versioned OpenAPI contract")
	}
	for path, methods := range spec.Paths {
		for method := range methods {
			req := httptest.NewRequest(strings.ToUpper(method), strings.ReplaceAll(strings.ReplaceAll(path, "{id}", "019cb365-5958-7000-8000-000000000001"), "{key}", "clinic"), nil)
			_, pattern := a.mux.Handler(req)
			if pattern != strings.ToUpper(method)+" "+path {
				t.Errorf("contract %s %s does not match route %s", method, path, pattern)
			}
		}
	}
}

func TestUnifiedChatContractDocumentsDestinationsAndReadState(t *testing.T) {
	var spec struct {
		Paths map[string]map[string]json.RawMessage `json:"paths"`
	}
	if err := json.Unmarshal(apiContract, &spec); err != nil {
		t.Fatal(err)
	}
	for _, portal := range []string{"staff", "guardian"} {
		for _, route := range []struct{ suffix, method string }{{"destinations", "get"}, {"summary", "get"}, {"{id}/read", "post"}} {
			path := "/api/v1/" + portal + "/chat/" + route.suffix
			if len(spec.Paths[path][route.method]) == 0 {
				t.Errorf("missing unified messaging contract: %s %s", route.method, path)
			}
		}
	}
}
