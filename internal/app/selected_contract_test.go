package app

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http/httptest"
	"strings"
	"testing"
)

// This deliberately checks the small JSON Schema vocabulary used by the
// selected additive response contracts, not arbitrary OpenAPI documents.
func selectedSchemaError(spec map[string]any, schema map[string]any, value any) error {
	if ref, ok := schema["$ref"].(string); ok {
		var resolved any = spec
		for _, part := range strings.Split(strings.TrimPrefix(ref, "#/"), "/") {
			object, ok := resolved.(map[string]any)
			if !ok {
				return fmt.Errorf("invalid reference %s", ref)
			}
			resolved = object[part]
		}
		target, ok := resolved.(map[string]any)
		if !ok {
			return fmt.Errorf("missing schema %s", ref)
		}
		return selectedSchemaError(spec, target, value)
	}
	kind := func(kind string) bool {
		switch kind {
		case "null":
			return value == nil
		case "object":
			_, ok := value.(map[string]any)
			return ok
		case "array":
			_, ok := value.([]any)
			return ok
		case "string":
			_, ok := value.(string)
			return ok
		case "boolean":
			_, ok := value.(bool)
			return ok
		case "number":
			_, ok := value.(float64)
			return ok
		case "integer":
			v, ok := value.(float64)
			return ok && v == math.Trunc(v)
		}
		return false
	}
	if declared, ok := schema["type"]; ok {
		matched := false
		switch types := declared.(type) {
		case string:
			matched = kind(types)
		case []any:
			for _, item := range types {
				matched = matched || kind(item.(string))
			}
		}
		if !matched {
			return fmt.Errorf("expected %v, got %T (%v)", declared, value, value)
		}
	}
	if object, ok := value.(map[string]any); ok {
		for _, key := range sliceSelected(schema["required"]) {
			if _, exists := object[key.(string)]; !exists {
				return fmt.Errorf("required field missing: %v", key)
			}
		}
		properties, _ := schema["properties"].(map[string]any)
		for key, field := range object {
			child, known := properties[key].(map[string]any)
			if !known {
				if dynamic, ok := schema["additionalProperties"].(map[string]any); ok {
					child = dynamic
				} else if schema["additionalProperties"] == false {
					return fmt.Errorf("unexpected field %s", key)
				} else {
					continue
				}
			}
			if err := selectedSchemaError(spec, child, field); err != nil {
				return fmt.Errorf("%s: %w", key, err)
			}
		}
	}
	if values, ok := value.([]any); ok {
		if item, ok := schema["items"].(map[string]any); ok {
			for i, value := range values {
				if err := selectedSchemaError(spec, item, value); err != nil {
					return fmt.Errorf("[%d]: %w", i, err)
				}
			}
		}
	}
	return nil
}
func sliceSelected(value any) []any { list, _ := value.([]any); return list }

func selectedResponseSchema(t *testing.T, spec map[string]any, path, method string) map[string]any {
	return selectedStatusSchema(t, spec, path, method, "200")
}

func selectedStatusSchema(t *testing.T, spec map[string]any, path, method, status string) map[string]any {
	t.Helper()
	paths := spec["paths"].(map[string]any)
	route, ok := paths[path].(map[string]any)
	if !ok {
		t.Fatalf("selected endpoint missing: %s", path)
	}
	operation := route[method].(map[string]any)
	return operation["responses"].(map[string]any)[status].(map[string]any)["content"].(map[string]any)["application/json"].(map[string]any)["schema"].(map[string]any)
}

func TestSelectedContractsMatchRealHandlerEnvelopesAndPreserveEmptyValues(t *testing.T) {
	a := testApp(t)
	actor := fileActor(t, a, "selected-contract", "staff", []string{"*"})
	var spec map[string]any
	if err := json.Unmarshal(apiContract, &spec); err != nil {
		t.Fatal(err)
	}
	if spec["info"].(map[string]any)["version"] != "1.0.0" {
		t.Fatal("selected additive contracts must not bump product version")
	}
	paths := []struct{ method, path, template, key, body string }{
		{"GET", "/api/v1/staff/drafts/key", "/api/v1/staff/drafts/key", "", ""},
		{"GET", "/api/v1/staff/reports?from=2026-01-01&to=2026-01-01", "/api/v1/staff/reports", "", ""},
		{"GET", "/api/v1/staff/health", "/api/v1/staff/health", "", ""},
	}
	for _, item := range paths {
		t.Run(item.template, func(t *testing.T) {
			schema := selectedResponseSchema(t, spec, item.template, strings.ToLower(item.method))
			out := fileJSON(t, a, actor, item.method, item.path, item.key, item.body)
			fileStatus(t, out, 200)
			var envelope map[string]any
			if err := json.Unmarshal(out.Body.Bytes(), &envelope); err != nil {
				t.Fatal(err)
			}
			if err := selectedSchemaError(spec, schema, envelope); err != nil {
				t.Fatal(err)
			}
			data := envelope["data"].(map[string]any)
			switch item.template {
			case "/api/v1/staff/drafts/key":
				if data["version"] != float64(1) || data["userId"] != "selected-contract" || len(data["keyId"].(string)) < 10 {
					t.Fatal(data)
				}
			case "/api/v1/staff/reports":
				for _, key := range []string{"from", "to", "visits", "financial", "queue", "vaccinations"} {
					if _, ok := data[key]; !ok {
						t.Fatalf("prior report field disappeared: %s", key)
					}
				}
				results := data["metricResults"].(map[string]any)
				ratio := results["noShowRate"].(map[string]any)
				if value, present := ratio["value"]; !present || value != nil || ratio["denominator"] != float64(0) || results["visits"].(map[string]any)["value"] != float64(0) {
					t.Fatal("zero/null contract lost", data)
				}
			case "/api/v1/staff/health":
				for _, key := range []string{"version", "development", "database", "storage", "resources", "certificate", "backup", "sessionsConnected", "security"} {
					if _, ok := data[key]; !ok {
						t.Fatalf("prior health field disappeared: %s", key)
					}
				}
				storage := data["operationalReadiness"].(map[string]any)["storage"].(map[string]any)
				if value, present := storage["databaseApplicationEncrypted"]; !present || value != false {
					t.Fatal("false became absent", storage)
				}
			}
			// An older reader accepts new fields, and new optional response fields do
			// not make the previous envelope invalid.
			data["futureOptionalField"] = false
			if err := selectedSchemaError(spec, schema, envelope); err != nil {
				t.Fatal("additive field rejected", err)
			}
			for _, key := range []string{"metricDictionary", "metricResults", "metadata", "operationalReadiness", "incidents", "buildIdentity"} {
				delete(data, key)
			}
			if err := selectedSchemaError(spec, schema, envelope); err != nil {
				t.Fatal("older optional envelope rejected", err)
			}
		})
	}
	if err := a.syncOperationalIncidents(t.Context(), map[string]bool{"backup_failed": true}); err != nil {
		t.Fatal(err)
	}
	out := fileJSON(t, a, actor, "POST", "/api/v1/staff/health/incidents/backup_failed/ack", "selected-ack", `{"occurrences":1}`)
	fileStatus(t, out, 200)
	var envelope map[string]any
	if err := json.Unmarshal(out.Body.Bytes(), &envelope); err != nil {
		t.Fatal(err)
	}
	schema := selectedResponseSchema(t, spec, "/api/v1/staff/health/incidents/{code}/ack", "post")
	if err := selectedSchemaError(spec, schema, envelope); err != nil {
		t.Fatal(err)
	}
	if fileData(t, out)["acknowledgedBy"] != "selected-contract" {
		t.Fatal(out.Body.String())
	}
	_, pattern := a.mux.Handler(httptest.NewRequest("POST", "/api/v1/staff/health/incidents/backup_failed/ack", nil))
	if pattern != "POST /api/v1/staff/health/incidents/{code}/ack" {
		t.Fatal(pattern)
	}
}

func TestSelectedContractsDescribeRealErrorEnvelopes(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "contract-admin", "staff", []string{"*"})
	denied := fileActor(t, a, "contract-denied", "staff", []string{})
	var spec map[string]any
	if err := json.Unmarshal(apiContract, &spec); err != nil {
		t.Fatal(err)
	}
	const ack = "/api/v1/staff/health/incidents/{code}/ack"
	cases := []struct {
		name, method, path, template, key, body, code string
		client                                        fileClient
		status                                        int
	}{
		{"draft unauthorized", "GET", "/api/v1/staff/drafts/key", "/api/v1/staff/drafts/key", "", "", "unauthorized", fileClient{}, 401},
		{"draft forbidden", "GET", "/api/v1/staff/drafts/key", "/api/v1/staff/drafts/key", "", "", "forbidden", denied, 403},
		{"health unauthorized", "GET", "/api/v1/staff/health", "/api/v1/staff/health", "", "", "unauthorized", fileClient{}, 401},
		{"report invalid period", "GET", "/api/v1/staff/reports?from=invalid", "/api/v1/staff/reports", "", "", "invalid_dates", admin, 400},
		{"ack unauthorized", "POST", "/api/v1/staff/health/incidents/backup_failed/ack", ack, "unauth", "{\"occurrences\":1}", "unauthorized", fileClient{}, 401},
		{"ack forbidden", "POST", "/api/v1/staff/health/incidents/backup_failed/ack", ack, "forbidden", "{\"occurrences\":1}", "forbidden", denied, 403},
		{"ack invalid body", "POST", "/api/v1/staff/health/incidents/backup_failed/ack", ack, "bad-body", "{", "invalid_input", admin, 400},
		{"ack unknown code", "POST", "/api/v1/staff/health/incidents/unknown/ack", ack, "unknown", "{\"occurrences\":1}", "not_found", admin, 404},
		{"ack missing incident", "POST", "/api/v1/staff/health/incidents/backup_failed/ack", ack, "missing", "{\"occurrences\":1}", "not_found", admin, 404},
	}
	for _, item := range cases {
		t.Run(item.name, func(t *testing.T) {
			out := fileJSON(t, a, item.client, item.method, item.path, item.key, item.body)
			fileStatus(t, out, item.status)
			var envelope map[string]any
			if err := json.Unmarshal(out.Body.Bytes(), &envelope); err != nil {
				t.Fatal(err)
			}
			if err := selectedSchemaError(spec, selectedStatusSchema(t, spec, item.template, strings.ToLower(item.method), fmt.Sprint(item.status)), envelope); err != nil {
				t.Fatal(err)
			}
			detail := envelope["error"].(map[string]any)
			if detail["code"] != item.code || detail["requestId"] == "" || detail["message"] == "" {
				t.Fatal(envelope)
			}
			if _, present := envelope["data"]; present {
				t.Fatal("error response included success data", envelope)
			}
		})
	}
	if err := a.syncOperationalIncidents(t.Context(), map[string]bool{"backup_failed": true}); err != nil {
		t.Fatal(err)
	}
	if err := a.syncOperationalIncidents(t.Context(), map[string]bool{}); err != nil {
		t.Fatal(err)
	}
	out := fileJSON(t, a, admin, "POST", "/api/v1/staff/health/incidents/backup_failed/ack", "resolved", "{\"occurrences\":1}")
	fileStatus(t, out, 409)
	var envelope map[string]any
	if err := json.Unmarshal(out.Body.Bytes(), &envelope); err != nil {
		t.Fatal(err)
	}
	if err := selectedSchemaError(spec, selectedStatusSchema(t, spec, ack, "post", "409"), envelope); err != nil {
		t.Fatal(err)
	}
	if envelope["error"].(map[string]any)["code"] != "conflict" {
		t.Fatal(envelope)
	}
}

func TestSelectedContractChecksRejectMissingOrMistypedValues(t *testing.T) {
	var spec map[string]any
	if err := json.Unmarshal(apiContract, &spec); err != nil {
		t.Fatal(err)
	}
	schema := map[string]any{"$ref": "#/components/schemas/ReportMetricResult"}
	valid := map[string]any{"value": nil, "availability": "no_denominator", "denominator": float64(0), "sampleCount": float64(0), "unknownCount": float64(0), "excludedCount": float64(0)}
	if err := selectedSchemaError(spec, schema, valid); err != nil {
		t.Fatal(err)
	}
	delete(valid, "value")
	if err := selectedSchemaError(spec, schema, valid); err == nil {
		t.Fatal("missing nullable value accepted")
	}
	valid["value"] = false
	if err := selectedSchemaError(spec, schema, valid); err == nil {
		t.Fatal("boolean metric value accepted")
	}
}
