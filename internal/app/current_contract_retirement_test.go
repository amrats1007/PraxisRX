package app

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestPublishedContractOmitsRetiredBusiness(t *testing.T) {
	var spec struct {
		Paths      map[string]json.RawMessage `json:"paths"`
		Components struct {
			Schemas map[string]json.RawMessage `json:"schemas"`
		} `json:"components"`
	}
	if err := json.Unmarshal(apiContract, &spec); err != nil {
		t.Fatal(err)
	}
	for path := range spec.Paths {
		if strings.Contains(path, "/stock") || strings.Contains(path, "/transfer-reports") || strings.HasSuffix(path, "/payment-channels") || strings.HasSuffix(path, "/vaccine-options") || path == "/api/v1/staff/vaccinations" {
			t.Errorf("retired route remains in contract: %s", path)
		}
	}
	for _, name := range []string{"clinic.changeStock", "clinic.product", "clinic.receive", "clinic.resolveDiscrepancy", "clinic.reviewTransfer", "clinic.transferReport", "clinic.vaccination"} {
		if _, exists := spec.Components.Schemas[name]; exists {
			t.Errorf("retired command schema remains in contract: %s", name)
		}
	}
}
