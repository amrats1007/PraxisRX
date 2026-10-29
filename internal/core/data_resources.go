package core

import (
	"context"
	"database/sql"
	"errors"
	"net/url"
	"reflect"
	"sort"
	"strings"
)

// Resources are named by server-owned identities, never by a list index or a
// client-provided SQL table. Alias applications use the same persisted lock.
func CanonicalDataResource(ctx context.Context, q AccessQueryer, r DataResource) (DataResource, error) {
	if err := ValidateDataResource(ctx, q, r); err != nil {
		return r, err
	}
	switch r.Type {
	case "setting-item":
		parts := strings.Split(r.Key, "/")
		for i, part := range parts {
			token, err := url.PathUnescape(part)
			if err != nil {
				return r, E("invalid_data_resource", 400)
			}
			parts[i] = url.PathEscape(token)
		}
		r.Key = strings.Join(parts, "/")
	case "external-result":
		if err := q.QueryRowContext(ctx, "SELECT record_id FROM external_results WHERE id=?", r.ID).Scan(&r.ID); err != nil {
			return r, resourceError(err)
		}
		r.Type = "record"
		r.ApplicationID = "clinical"
	case "record", "test-order":
		r.ApplicationID = "clinical"
	case "lot":
		r.ApplicationID = "stock-receipts"
	case "container":
		r.ApplicationID = "containers"
	case "discrepancy":
		r.ApplicationID = "stock-reconciliation"
	case "charge":
		r.ApplicationID = "charges"
	case "payment":
		r.ApplicationID = "payments"
	}
	if r.Type == "record" {
		// Revisions in the same encounter form one logical saved resource.
		// A copy into another encounter starts its own independent resource.
		var id string
		err := q.QueryRowContext(ctx, `WITH RECURSIVE lineage(id,source_id,patient_id,kind,visit_id) AS (
		 SELECT id,source_id,patient_id,kind,COALESCE(visit_id,'') FROM records WHERE id=?
		 UNION SELECT p.id,p.source_id,p.patient_id,p.kind,COALESCE(p.visit_id,'')
		 FROM records p JOIN lineage l ON p.id=l.source_id
		 WHERE p.patient_id=l.patient_id AND p.kind=l.kind AND COALESCE(p.visit_id,'')=l.visit_id)
		 SELECT l.id FROM lineage l WHERE NOT EXISTS(SELECT 1 FROM lineage p WHERE p.id=l.source_id) LIMIT 1`, r.ID).Scan(&id)
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return r, E("invalid_data_resource", 400)
			}
			return r, resourceError(err)
		}
		r.ID = id
	}
	return r, nil
}

func ValidateDataResource(ctx context.Context, q AccessQueryer, r DataResource) error {
	if r.ID == "" || r.ApplicationID == "" || (r.Key != "" && r.Type != "setting-item" && r.Type != "intake-item") {
		return E("invalid_data_resource", 400)
	}
	if r.Type == "certificate" {
		if r.ApplicationID != "system-health" {
			return E("forbidden", 403)
		}
		if r.ID != "server" {
			return E("invalid_data_resource", 400)
		}
		return nil
	}
	if r.Type == "setting" || r.Type == "setting-item" {
		var raw string
		if err := q.QueryRowContext(ctx, "SELECT value FROM settings WHERE key=?", r.ID).Scan(&raw); err != nil {
			return resourceError(err)
		}
		if !settingResourceOwner(r.ID, r.ApplicationID) {
			return E("forbidden", 403)
		}
		if r.Type == "setting" {
			if r.Key != "" {
				return E("invalid_data_resource", 400)
			}
			return nil
		}
		parts := strings.Split(r.Key, "/")
		field, fieldErr := url.PathUnescape(parts[0])
		if len(parts) < 2 || fieldErr != nil || !settingFieldOwner(r.ID, field, r.ApplicationID) {
			return E("forbidden", 403)
		}
		value := DecodeJSON([]byte(raw))
		endedAtItem := false
		for index, part := range parts {
			token, err := url.PathUnescape(part)
			if err != nil || token == "" {
				return E("invalid_data_resource", 400)
			}
			switch node := value.(type) {
			case map[string]any:
				endedAtItem = false
				var ok bool
				value, ok = node[token]
				if !ok {
					return E("not_found", 404)
				}
			case []any:
				endedAtItem = true
				found := false
				for _, item := range node {
					if dataItemID(item) == token {
						if r.ID == "clinicalMasterData" && field == "medicalHistoryFields" && index == 1 && MedicalHistoryFieldApplication(item) != r.ApplicationID {
							return E("forbidden", 403)
						}
						value = item
						found = true
						break
					}
				}
				if !found {
					return E("not_found", 404)
				}
			default:
				return E("not_found", 404)
			}
		}
		if !endedAtItem {
			return E("invalid_data_resource", 400)
		}
		return nil
	}
	if r.Type == "user" {
		var portal, workspace string
		err := q.QueryRowContext(ctx, `SELECT portal,COALESCE((SELECT workspace_role FROM staff_workspace_roles WHERE user_id=users.id),'') FROM users WHERE id=?`, r.ID).Scan(&portal, &workspace)
		if err != nil {
			return resourceError(err)
		}
		owner := "team"
		if portal == "guardian" {
			owner = "guardians"
		} else if workspace == "admin" {
			owner = "administrators"
		}
		if r.ApplicationID != owner {
			return E("forbidden", 403)
		}
		return nil
	}
	if r.Type == "record" {
		var kind string
		if err := q.QueryRowContext(ctx, "SELECT kind FROM records WHERE id=?", r.ID).Scan(&kind); err != nil {
			return resourceError(err)
		}
		if r.ApplicationID == "clinical" || r.ApplicationID == "results" && (kind == "test_result" || kind == "external_test_result") {
			return nil
		}
		return E("forbidden", 403)
	}
	if r.Type == "intake-item" {
		if r.ApplicationID != "intake" || r.Key == "" {
			return E("forbidden", 403)
		}
		var raw, complaint string
		if err := q.QueryRowContext(ctx, "SELECT observations,chief_complaint FROM visits WHERE id=?", r.ID).Scan(&raw, &complaint); err != nil {
			return resourceError(err)
		}
		if r.Key == "chiefComplaint" {
			return nil
		}
		if obj, ok := DecodeJSON([]byte(raw)).(map[string]any); ok {
			if _, present := obj[r.Key]; present {
				return nil
			}
		}
		return E("not_found", 404)
	}
	type owner struct {
		table string
		apps  string
	}
	spec, ok := map[string]owner{
		"role": {"access_roles", "roles"}, "patient": {"patients", "patients"},
		"visit": {"visits", "visits"}, "intake": {"visits", "intake"},
		"appointment": {"appointments", "appointments"}, "booking-request": {"booking_requests", "appointments"},
		"test-order": {"test_orders", "clinical|results"}, "external-result": {"external_results", "results"},
		"product": {"stock_products", "products"}, "lot": {"stock_lots", "stock-receipts|containers|stock-reconciliation|stock-movements"},
		"container": {"stock_containers", "containers|stock-reconciliation|stock-movements"}, "discrepancy": {"stock_discrepancies", "stock-reconciliation"},
		"charge": {"charges", "charges|payments"}, "payment": {"payments", "payments|refunds"}, "payment-report": {"payment_reports", "payments"},
		"register": {"register_sessions", "payments"}, "refund": {"refunds", "refunds"},
		"thread": {"chat_threads", "chat"}, "message": {"messages", "chat"}, "attachment": {"attachments", "attachments"},
		"print-template": {"print_templates", "print-templates"}, "policy": {"policies", "policies"}, "binding": {"bindings", "guardians"},
	}[r.Type]
	if !ok {
		return E("invalid_data_resource", 400)
	}
	allowed := false
	for _, app := range strings.Split(spec.apps, "|") {
		allowed = allowed || app == r.ApplicationID
	}
	if !allowed {
		return E("forbidden", 403)
	}
	var exists bool
	if err := q.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM "+spec.table+" WHERE id=?)", r.ID).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return E("not_found", 404)
	}
	return nil
}

func resourceError(err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return E("not_found", 404)
	}
	return err
}

func settingResourceOwner(key, app string) bool {
	for _, owner := range SettingsApplications(key, nil, map[string]any{"__owner_probe": true}) {
		if owner == app {
			return true
		}
	}
	return false
}
func settingFieldOwner(key, field, app string) bool {
	if key == "clinicalMasterData" && field == "medicalHistoryFields" {
		return app == "medical-history" || app == "allergy-conditions"
	}
	for _, owner := range SettingsApplications(key, map[string]any{}, map[string]any{field: true}) {
		if owner == app {
			return true
		}
	}
	return false
}
func dataItemID(value any) string {
	if obj, ok := value.(map[string]any); ok {
		for _, key := range []string{"id", "key", "code", "visitType", "day", "weekday"} {
			if id, exists := obj[key]; exists && id != nil && id != "" {
				if text, ok := id.(string); ok {
					return text
				}
				return JSON(id)
			}
		}
	}
	return ""
}

// A command's targets include existing content it replaces, even when the new
// content is inserted into another row. New independent records do not inherit
// a patient's demographic lock or the previous day's visit lifecycle.
func CommandDataResources(ctx context.Context, tx *sql.Tx, actor Actor, action, resource string, payload any, replay bool) ([]DataResource, error) {
	p, _ := DecodeJSON([]byte(JSON(payload))).(map[string]any)
	if p == nil {
		p = map[string]any{}
	}
	if action == "patient.merge" {
		if input, ok := p["input"].(map[string]any); ok {
			p = input
		}
	}
	text := func(k string) string { v, _ := p[k].(string); return v }
	seen := map[DataResource]bool{}
	add := func(app, kind, id string) {
		if id != "" {
			seen[DataResource{ApplicationID: app, Type: kind, ID: id}] = true
		}
	}
	addKey := func(app, kind, id, key string) {
		if id != "" {
			seen[DataResource{ApplicationID: app, Type: kind, ID: id, Key: key}] = true
		}
	}
	queryIDs := func(query, app, kind string, args ...any) error {
		rows, err := tx.QueryContext(ctx, query, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var id string
			if err = rows.Scan(&id); err != nil {
				return err
			}
			add(app, kind, id)
		}
		return rows.Err()
	}
	account := func(id string) error {
		var portal, workspace string
		err := tx.QueryRowContext(ctx, `SELECT portal,COALESCE((SELECT workspace_role FROM staff_workspace_roles WHERE user_id=users.id),'') FROM users WHERE id=?`, id).Scan(&portal, &workspace)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		app := "team"
		if portal == "guardian" {
			app = "guardians"
		} else if workspace == "admin" {
			app = "administrators"
		}
		add(app, "user", id)
		return nil
	}
	record := func(id string) { add("clinical", "record", id) }
	visit := func(id string) { add("visits", "visit", id) }
	appointmentEffects := func(id string) error {
		add("appointments", "appointment", id)
		if err := queryIDs("SELECT id FROM visits WHERE appointment_id=?", "visits", "visit", id); err != nil {
			return err
		}
		if err := queryIDs("SELECT id FROM charges WHERE appointment_id=?", "charges", "charge", id); err != nil {
			return err
		}
		return nil
	}
	switch {
	case action == "certificate.renew":
		add("system-health", "certificate", "server")
	case action == "notification.policy.update":
		add("notifications", "setting", "notifications")
	case action == "data.close" || action == "data.open" || action == "application.open" || action == "application.close":
		return nil, nil
	case action == "settings.update":
		var raw string
		err := tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key=?", resource).Scan(&raw)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		previous := DecodeJSON([]byte(raw))
		next := p["value"]
		for _, app := range SettingsApplications(resource, previous, next) {
			add(app, "setting", resource)
		}
		for _, item := range changedSettingItems(resource, previous, next) {
			seen[item] = true
		}
	case action == "user.access" || action == "credential.reissue":
		if err := account(resource); err != nil {
			return nil, err
		}
	case action == "account.profile.update":
		if err := account(actor.ID); err != nil {
			return nil, err
		}
	case action == "access_role.update" || action == "access_role.delete":
		add("roles", "role", resource)
	case action == "patient.update" || action == "patient.guardian_demographics":
		add("patients", "patient", resource)
	case action == "patient.merge":
		add("patients", "patient", resource)
		add("patients", "patient", text("sourceId"))
		add("patients", "patient", text("targetId"))
		for _, value := range applicationList(p["bindingResolutions"]) {
			item := applicationMap(value)
			if item["action"] == "revoke" {
				if id, ok := item["bindingId"].(string); ok {
					add("guardians", "binding", id)
				}
			}
		}
	case action == "binding.revoke":
		add("guardians", "binding", resource)
	case action == "appointment.update" || action == "appointment.restore" || action == "appointment.no_show":
		add("appointments", "appointment", resource)
	case action == "appointment.cancel":
		if err := appointmentEffects(resource); err != nil {
			return nil, err
		}
	case action == "appointment.swap":
		add("appointments", "appointment", resource)
		add("appointments", "appointment", text("targetAppointmentId"))
	case action == "appointment.reorder":
		add("appointments", "appointment", resource)
	case strings.HasPrefix(action, "booking_request.") && action != "booking_request.create":
		add("appointments", "booking-request", resource)
	case action == "visit.arrive":
		add("appointments", "appointment", text("appointmentId"))
	case action == "visit.observations":
		add("intake", "intake", resource)
		var old, complaint string
		err := tx.QueryRowContext(ctx, "SELECT observations,chief_complaint FROM visits WHERE id=?", resource).Scan(&old, &complaint)
		if err == nil {
			before, _ := DecodeJSON([]byte(old)).(map[string]any)
			after, _ := p["observations"].(map[string]any)
			if before == nil {
				before = map[string]any{}
			}
			if after == nil {
				after = map[string]any{}
			}
			before["chiefComplaint"] = complaint
			after["chiefComplaint"] = text("chiefComplaint")
			for k, v := range before {
				if !reflect.DeepEqual(v, after[k]) {
					addKey("intake", "intake-item", resource, k)
				}
			}
		} else if !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
	case action == "visit.registration":
		visit(resource)
		if text("visitType") != "" {
			add("intake", "intake", resource)
		}
	case action == "visit.cancel":
		visit(resource)
		if err := queryIDs("SELECT appointment_id FROM visits WHERE id=? AND appointment_id IS NOT NULL", "appointments", "appointment", resource); err != nil {
			return nil, err
		}
		if err := queryIDs("SELECT id FROM charges WHERE visit_id=?", "charges", "charge", resource); err != nil {
			return nil, err
		}
	case action == "visit.queue":
		visit(resource)
	case strings.HasPrefix(action, "visit.") && action != "visit.preferences":
		visit(resource)
	case action == "record.update" || action == "record.restrict":
		record(resource)
	case action == "record.create" || action == "profile.create" || action == "record.vaccination_history" || action == "record.vaccination_recommendation":
		// Same-visit source replacement revises the original content. A copy to
		// another visit is independent; no source content is changed there.
		if source := text("sourceId"); source != "" {
			var sourceVisit string
			err := tx.QueryRowContext(ctx, "SELECT COALESCE(visit_id,'') FROM records WHERE id=?", source).Scan(&sourceVisit)
			if err == nil && sourceVisit == text("visitId") {
				record(source)
			} else if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return nil, err
			}
		}
	case action == "record.vaccination_encounter":
		for _, name := range []string{"history", "next"} {
			if part, ok := p[name].(map[string]any); ok {
				if id, ok := part["id"].(string); ok {
					record(id)
				}
			}
		}
	case strings.HasPrefix(action, "test.") && action != "test.create":
		add("clinical", "test-order", resource)
		if action == "test.result" || action == "test.restrict" || action == "test.attachment" {
			if err := queryIDs("SELECT id FROM records WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=?", "clinical", "record", resource); err != nil {
				return nil, err
			}
		}
	case action == "external.correct" || action == "external.attachment":
		add("results", "external-result", resource)
	case action == "attachment.upload":
		record(text("recordId"))
		add("clinical", "test-order", text("testOrderId"))
		add("results", "external-result", text("externalResultId"))
		add("chat", "thread", text("threadId"))
	case action == "attachment.remove":
		add("attachments", "attachment", resource)
		add("clinical", "test-order", text("testOrderId"))
		add("results", "external-result", text("externalResultId"))
		if text("testOrderId") != "" {
			if err := queryIDs("SELECT id FROM records WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=?", "clinical", "record", text("testOrderId")); err != nil {
				return nil, err
			}
		}
	case strings.HasPrefix(action, "stock.containers."):
		add("containers", "container", resource)
	case strings.HasPrefix(action, "stock.lots."):
		add("stock-receipts", "lot", resource)
	case action == "stock.discrepancy.resolve":
		add("stock-reconciliation", "discrepancy", resource)
		add("containers", "container", text("containerId"))
	case action == "stock.receive":
		if err := queryIDs("SELECT id FROM stock_lots WHERE product_id=? AND lot_number=?", "stock-receipts", "lot", text("productId"), text("lotNumber")); err != nil {
			return nil, err
		}
	case action == "vaccine.administer":
		add("containers", "container", text("containerId"))
	case action == "charge.adjust":
		add("charges", "charge", resource)
	case action == "payment.allocate":
		add("payments", "payment", resource)
		add("charges", "charge", text("chargeId"))
	case action == "transfer.verify" || action == "transfer.reject":
		add("payments", "payment-report", resource)
	case action == "refund.approve" || action == "refund.reject" || action == "refund.execute":
		add("refunds", "refund", resource)
		if action == "refund.execute" {
			if err := queryIDs("SELECT payment_id FROM refunds WHERE id=?", "payments", "payment", resource); err != nil {
				return nil, err
			}
		}
	case action == "refund.request":
		add("payments", "payment", text("paymentId"))
	case action == "refund.visit.request":
		visit(resource)
		if err := queryIDs("SELECT DISTINCT p.id FROM payments p JOIN payment_allocations a ON a.payment_id=p.id JOIN charges c ON c.id=a.charge_id WHERE c.visit_id=?", "payments", "payment", resource); err != nil {
			return nil, err
		}
	case action == "refund.reception.execute":
		if err := appointmentEffects(resource); err != nil {
			return nil, err
		}
		visit(resource)
		if err := queryIDs("SELECT DISTINCT p.id FROM payments p JOIN payment_allocations a ON a.payment_id=p.id JOIN charges c ON c.id=a.charge_id WHERE c.visit_id=? OR c.appointment_id=?", "payments", "payment", resource, resource); err != nil {
			return nil, err
		}
		if err := queryIDs("SELECT payment_id FROM appointment_advances WHERE appointment_id=? AND state='held'", "payments", "payment", resource); err != nil {
			return nil, err
		}
	case action == "register.close":
		add("payments", "register", resource)
	case action == "chat.message":
		add("chat", "thread", resource)
	case action == "chat.save_clinical":
		add("chat", "message", resource)
	case strings.HasPrefix(action, "print_template.") && resource != "":
		add("print-templates", "print-template", resource)
	case action == "policy.version":
		if err := queryIDs("SELECT id FROM policies WHERE kind=? AND language=? ORDER BY version DESC LIMIT 1", "policies", "policy", text("kind"), text("language")); err != nil {
			return nil, err
		}
	case action == "branding.upload":
		add("clinic", "setting", "clinic")
	}
	indirect, err := DataReorderResources(ctx, tx, action, resource, payload)
	if err != nil {
		var domainError *Error
		if !errors.As(err, &domainError) {
			return nil, err
		}
		// Invalid/stale reorder intent has no extra effect to authorize. The
		// domain callback preserves its precise validation and status ordering.
		indirect = nil
	}
	for _, target := range indirect {
		seen[target] = true
	}
	// APIs that save a whole object still have to check a previously locked
	// stable child. Only old children that change/disappear are affected.
	out := make([]DataResource, 0, len(seen))
	for r := range seen {
		out = append(out, r)
	}
	sort.Slice(out, func(i, j int) bool { return JSON(out[i]) < JSON(out[j]) })
	return out, nil
}

func changedSettingItems(key string, previous, next any) []DataResource {
	out := []DataResource{}
	var walk func(any, any, []string, string)
	walk = func(old, new any, path []string, historyOwner string) {
		if reflect.DeepEqual(old, new) {
			return
		}
		if items, ok := old.([]any); ok {
			incoming := map[string]any{}
			if list, ok := new.([]any); ok {
				for _, v := range list {
					if id := dataItemID(v); id != "" {
						incoming[id] = v
					}
				}
			}
			for _, v := range items {
				id := dataItemID(v)
				if id == "" {
					continue
				}
				replacement := incoming[id]
				if reflect.DeepEqual(v, replacement) {
					continue
				}
				child := append(append([]string{}, path...), url.PathEscape(id))
				owner := historyOwner
				if key == "clinicalMasterData" && len(path) == 1 && path[0] == "medicalHistoryFields" {
					owner = MedicalHistoryFieldApplication(v)
				}
				if len(child) > 1 {
					apps := SettingsApplications(key, map[string]any{}, map[string]any{child[0]: true})
					if owner != "" {
						apps = []string{owner}
					}
					for _, app := range apps {
						out = append(out, DataResource{ApplicationID: app, Type: "setting-item", ID: key, Key: strings.Join(child, "/")})
					}
				}
				walk(v, replacement, child, owner)
			}
			return
		}
		if obj, ok := old.(map[string]any); ok {
			incoming, _ := new.(map[string]any)
			for name, v := range obj {
				walk(v, incoming[name], append(append([]string{}, path...), url.PathEscape(name)), historyOwner)
			}
		}
	}
	walk(previous, next, nil, "")
	return out
}
