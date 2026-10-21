package app

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestRetiredTaskEndpointsAreNotRegistered(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	for _, endpoint := range []struct{ method, path string }{
		{"GET", "/api/v1/staff/tasks"},
		{"GET", "/api/v1/staff/tasks/historical"},
		{"GET", "/api/v1/staff/tasks/historical/history"},
		{"POST", "/api/v1/staff/tasks/historical/complete"},
		{"POST", "/api/v1/staff/tasks/historical/book"},
	} {
		t.Run(endpoint.method+endpoint.path, func(t *testing.T) {
			out := fileJSON(t, a, doctor, endpoint.method, endpoint.path, "retired-route", `{}`)
			fileStatus(t, out, 404)
		})
	}
}

func TestPublishedContractDoesNotAdvertiseRetiredTaskRoutes(t *testing.T) {
	var spec struct {
		Paths map[string]json.RawMessage `json:"paths"`
	}
	if err := json.Unmarshal(apiContract, &spec); err != nil {
		t.Fatal(err)
	}
	for path := range spec.Paths {
		if strings.HasPrefix(path, "/api/v1/staff/tasks") {
			t.Fatal("retired endpoint remains in the public contract", path)
		}
	}
}
