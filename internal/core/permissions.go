package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"reflect"
	"sort"
	"strings"
)

// Existing grants authorize editing. Creation and removal are independent.
// UpgradePermissions is used only by the durable upgrade, never at login.
var LegacyPermissionAdditions = map[string][]string{
	"patients.register":   {"patients.create"},
	"guardians.manage":    {"guardians.create", "guardians.delete"},
	"appointments.manage": {"appointments.create", "appointments.delete"},
	"appointments.review": {"appointments.delete"},
	"queue.manage":        {"visits.create", "visits.delete"},
	"visits.manage":       {"visits.create", "visits.delete"},
	"visits.intake":       {"visits.intake.create", "visits.intake.delete"},
	"clinical.write":      {"clinical.create", "clinical.delete"},
	"results.capture":     {"results.create"},
	"settings.manage":     {"settings.create", "settings.delete"},
	"users.manage":        {"users.create", "users.delete"},
	"printing.manage":     {"printing.create"},
	"backup.manage":       {"backup.create"},
	"payments.record":     {"payments.create"},
}

func UpgradePermissions(previous []string) []string {
	out := append([]string{}, previous...)
	seen := map[string]bool{}
	for _, p := range previous {
		seen[p] = true
	}
	if seen["*"] {
		return out
	}
	for _, p := range previous {
		for _, added := range LegacyPermissionAdditions[p] {
			if !seen[added] {
				out = append(out, added)
				seen[added] = true
			}
		}
	}
	return out
}

func CanAny(a Actor, expression string) bool {
	for _, p := range strings.Split(expression, "|") {
		if a.Can(p) {
			return true
		}
	}
	return false
}

// PermissionEntry admits independent operation grants to a resource handler.
// Engine.Command enforces the exact operation inside the transaction.
func PermissionEntry(expression string) string {
	out := strings.Split(expression, "|")
	for _, p := range strings.Split(expression, "|") {
		out = append(out, LegacyPermissionAdditions[p]...)
	}
	return strings.Join(out, "|")
}

// Requirements is AND between entries; each entry is a permission OR clause.
type PermissionRequirements []string

func RequirePermissions(a Actor, required PermissionRequirements) error {
	for _, clause := range required {
		if !CanAny(a, clause) {
			return E("forbidden", 403)
		}
	}
	return nil
}

type permissionResolverKey struct{}
type PermissionResolver func(*sql.Tx) (PermissionRequirements, error)

func WithPermissionResolver(ctx context.Context, resolve PermissionResolver) context.Context {
	return context.WithValue(ctx, permissionResolverKey{}, resolve)
}

type PermissionChanges struct{ Create, Update, Delete bool }

func (c PermissionChanges) Requirements(create, update, remove string) PermissionRequirements {
	out := PermissionRequirements{}
	if c.Create {
		out = append(out, create)
	}
	if c.Update {
		out = append(out, update)
	}
	if c.Delete {
		out = append(out, remove)
	}
	return out
}

func DecodeJSON(raw []byte) any { var value any; _ = json.Unmarshal(raw, &value); return value }

// List identities are stable catalog keys, never the array index or list length.
func listIdentity(v any) string {
	if m, ok := v.(map[string]any); ok {
		for _, key := range []string{"id", "key", "value", "code", "day", "weekday", "visitType"} {
			if value, exists := m[key]; exists && value != "" {
				return key + ":" + JSON(value)
			}
		}
		return "anonymous:" + JSON(v)
	}
	return JSON(v)
}

// JSONChanges classifies collection operations recursively. Object property
// changes are edits; additions/removals of list entries are separate operations.
func JSONChanges(previous, incoming any) PermissionChanges {
	c := PermissionChanges{}
	var compare func(any, any)
	compare = func(old, next any) {
		if reflect.DeepEqual(old, next) {
			return
		}
		a, aOK := old.([]any)
		b, bOK := next.([]any)
		if old == nil && bOK {
			a = []any{}
			aOK = true
		}
		if next == nil && aOK {
			b = []any{}
			bOK = true
		}
		if aOK && bOK {
			oldItems, newItems := map[string]any{}, map[string]any{}
			oldOrder, newOrder := []string{}, []string{}
			for _, item := range a {
				id := listIdentity(item)
				if _, duplicate := oldItems[id]; duplicate {
					c.Create = true
					c.Delete = true
					return
				}

				oldItems[id] = item
				oldOrder = append(oldOrder, id)
			}
			for _, item := range b {
				id := listIdentity(item)
				if _, duplicate := newItems[id]; duplicate {
					c.Create = true
					c.Delete = true
					return
				}

				newItems[id] = item
				newOrder = append(newOrder, id)
			}
			retainedOld, retainedNew := []string{}, []string{}
			for _, id := range oldOrder {
				if item, exists := newItems[id]; exists {
					retainedOld = append(retainedOld, id)
					compare(oldItems[id], item)
				} else {
					c.Delete = true
				}
			}
			for _, id := range newOrder {
				if _, exists := oldItems[id]; exists {
					retainedNew = append(retainedNew, id)
				} else {
					c.Create = true
				}
			}
			if !reflect.DeepEqual(retainedOld, retainedNew) {
				c.Update = true
			}
			return
		}
		am, aOK := old.(map[string]any)
		bm, bOK := next.(map[string]any)
		if aOK && bOK {
			for key, value := range am {
				if nextValue, exists := bm[key]; exists {
					compare(value, nextValue)
				} else if list, ok := value.([]any); ok {
					compare(list, []any{})
				} else {
					c.Update = true
				}
			}
			for key, value := range bm {
				if _, exists := am[key]; !exists {
					if list, ok := value.([]any); ok {
						compare([]any{}, list)
					} else {
						c.Update = true
					}
				}
			}
			return
		}
		c.Update = true
	}
	compare(previous, incoming)
	return c
}

func FieldChanges(old, next map[string]any) PermissionChanges {
	c := PermissionChanges{}
	merge := func(other PermissionChanges) {
		c.Create = c.Create || other.Create
		c.Update = c.Update || other.Update
		c.Delete = c.Delete || other.Delete
	}
	for key, value := range old {
		if value == nil || value == "" {
			continue
		}
		nextValue, exists := next[key]
		if !exists || nextValue == nil || nextValue == "" {
			c.Delete = true
			continue
		}
		priorMap, priorOK := value.(map[string]any)
		nextMap, nextOK := nextValue.(map[string]any)
		if priorOK && nextOK {
			priorLinks, _ := priorMap["linkedValues"].(map[string]any)
			nextLinks, _ := nextMap["linkedValues"].(map[string]any)
			linkedChanges := FieldChanges(priorLinks, nextLinks)
			merge(linkedChanges)
			// Value/unit/posture are facts of an existing measurement; adding a linked
			// field must not acquire authority to replace the main value.
			a, b := map[string]any{}, map[string]any{}
			for name, v := range priorMap {
				if (name == "unit" || name == "posture") && (v == nil || v == "") {
					continue
				}
				if name != "linkedValues" && !(name == "measuredAt" && (linkedChanges.Create || linkedChanges.Update || linkedChanges.Delete)) {
					a[name] = v
				}
			}
			for name, v := range nextMap {
				if (name == "unit" || name == "posture") && (v == nil || v == "") {
					continue
				}
				if name != "linkedValues" && !(name == "measuredAt" && (linkedChanges.Create || linkedChanges.Update || linkedChanges.Delete)) {
					b[name] = v
				}
			}
			if !reflect.DeepEqual(a, b) {
				c.Update = true
			}
		} else if !reflect.DeepEqual(value, nextValue) {
			c.Update = true
		}
	}
	for key, value := range next {
		if value != nil && value != "" {
			prior, exists := old[key]
			if !exists || prior == nil || prior == "" {
				c.Create = true
			}
		}
	}
	return c
}

func commandPermissions(ctx context.Context, tx *sql.Tx, a Actor, action, resource string, payload any, replay bool) (PermissionRequirements, error) {
	if RetiredBusinessCommand(action) {
		return nil, E("not_found", 404)
	}
	if action == "data.close" || action == "data.open" {
		if a.Portal != "staff" {
			return nil, E("forbidden", 403)
		}
		var target DataResource
		p := applicationMap(DecodeJSON([]byte(JSON(payload))))
		if err := json.Unmarshal([]byte(JSON(p["resource"])), &target); err != nil {
			return nil, E("invalid_input", 400)
		}
		minimum := 3
		if action == "data.open" {
			minimum = 4
		}
		if err := RequireApplicationLevel(a, target.ApplicationID, minimum); err != nil {
			return nil, err
		}
		if a.ApplicationLevels == nil {
			return ApplicationRequirements(target.ApplicationID, action == "data.open")
		}
		return nil, nil
	}
	if action == "application.close" || action == "application.open" {
		if a.Portal != "staff" {
			return nil, E("forbidden", 403)
		}
		if a.ApplicationLevels != nil {
			minimum := 3
			if action == "application.open" {
				minimum = 4
			}
			return nil, RequireApplicationLevel(a, resource, minimum)
		}
		return ApplicationRequirements(resource, action == "application.open")
	}
	if a.Portal != "staff" {
		return nil, nil
	}
	if resolve, ok := ctx.Value(permissionResolverKey{}).(PermissionResolver); ok && !replay {
		return resolve(tx)
	}
	p := map[string]any{}
	_ = json.Unmarshal([]byte(JSON(payload)), &p)
	text := func(key string) string { value, _ := p[key].(string); return value }
	one := func(permission string) (PermissionRequirements, error) {
		return PermissionRequirements{permission}, nil
	}
	switch action {
	case "certificate.renew":
		return one("settings.manage")
	case "access_role.create", "system_role.create":
		return one("users.create")
	case "access_role.update", "system_role.update":
		return one("users.manage")
	case "access_role.delete", "system_role.delete":
		return one("users.delete")
	case "patient.create":
		return one("patients.create")
	case "patient.update":
		return one("patients.register")
	case "patient.merge":
		return PermissionRequirements{"patients.merge", "patients.read"}, nil
	case "binding.verify":
		return one("guardians.create")
	case "binding.revoke":
		return one("guardians.delete")
	case "appointment.book":
		r := PermissionRequirements{"appointments.create"}
		if text("chiefComplaint") != "" {
			r = append(r, "visits.intake.create|clinical.create")
		}
		return r, nil
	case "appointment.cancel", "booking_request.cancel":
		return one("appointments.delete")
	case "appointment.update":
		r := PermissionRequirements{"appointments.manage"}
		if complaint, present := p["chiefComplaint"]; present && complaint != nil {
			if replay {
				return append(r, "visits.intake.create|clinical.create", "visits.intake|clinical.write", "visits.intake.delete|clinical.delete"), nil
			}
			var previous string
			err := tx.QueryRowContext(ctx, `SELECT COALESCE((SELECT chief_complaint FROM appointment_intake WHERE appointment_id=a.id),(SELECT chief_complaint FROM booking_requests WHERE appointment_id=a.id AND status='approved'),'') FROM appointments a WHERE a.id=?`, resource).Scan(&previous)
			if err != nil {
				return nil, err
			}
			r = append(r, FieldChanges(map[string]any{"complaint": previous}, map[string]any{"complaint": complaint}).Requirements("visits.intake.create|clinical.create", "visits.intake|clinical.write", "visits.intake.delete|clinical.delete")...)
		}
		return r, nil
	case "appointment.swap", "appointment.reorder", "appointment.no_show", "appointment.restore":
		return one("appointments.manage")
	case "booking_request.approve":
		return PermissionRequirements{"appointments.review", "appointments.create"}, nil
	case "booking_request.reject":
		return one("appointments.review")
	case "visit.arrive":
		r := PermissionRequirements{"visits.create"}
		if text("chiefComplaint") != "" || len(JSON(p["observations"])) > 2 && p["observations"] != nil {
			r = append(r, "visits.intake.create|clinical.create")
		}
		return r, nil
	case "visit.cancel", "visit.unarrive":
		return one("visits.delete")
	case "visit.queue", "visit.room_entry", "visit.room_exit", "visit.registration", "visit.payment_choice", "visit.carry_forward", "visit.restore":
		return one("queue.manage|visits.manage")
	case "visit.observations":
		extra := PermissionRequirements{}
		if additional, ok := p["additionalRequired"].([]any); ok && len(additional) > 0 {
			extra = append(extra, "clinical.write")
		}
		if replay {
			return append(extra, "visits.intake.create|clinical.create", "visits.intake|clinical.write", "visits.intake.delete|clinical.delete"), nil
		}
		var raw, complaint string
		var entered int
		if err := tx.QueryRowContext(ctx, "SELECT observations,chief_complaint,(SELECT COUNT(*) FROM room_sessions WHERE visit_id=visits.id) FROM visits WHERE id=?", resource).Scan(&raw, &complaint, &entered); err != nil {
			return nil, err
		}
		old, _ := DecodeJSON([]byte(raw)).(map[string]any)
		if old == nil {
			old = map[string]any{}
		}
		next, _ := p["observations"].(map[string]any)
		if next == nil {
			next = map[string]any{}
		}
		next["chiefComplaint"] = text("chiefComplaint")
		old["chiefComplaint"] = complaint
		changes := FieldChanges(old, next)
		if entered > 0 {
			extra = append(extra, "clinical.create|clinical.write|clinical.delete")
			return append(extra, changes.Requirements("clinical.create", "clinical.write", "clinical.delete")...), nil
		}
		return append(extra, changes.Requirements("visits.intake.create|clinical.create", "visits.intake|clinical.write", "visits.intake.delete|clinical.delete")...), nil
	case "record.create", "test.create", "record.vaccination_history", "record.vaccination_recommendation", "diagnosis.catalog.add":
		return one("clinical.create")
	case "record.vaccination_encounter":
		required := PermissionRequirements{}
		for _, key := range []string{"history", "next"} {
			part, ok := p[key].(map[string]any)
			if !ok {
				continue
			}
			if id, _ := part["id"].(string); id == "" {
				required = append(required, "clinical.create")
			} else {
				body, _ := part["body"].(map[string]any)
				answers, _ := body["answers"].(map[string]any)
				present := false
				for _, value := range answers {
					switch v := value.(type) {
					case nil:
					case string:
						present = present || strings.TrimSpace(v) != ""
					case []any:
						present = present || len(v) > 0
					default:
						present = true
					}
				}
				if key == "next" && !present {
					required = append(required, "clinical.delete")
				} else {
					required = append(required, "clinical.write")
				}
			}
		}
		return required, nil
	case "record.sign", "record.vaccination_encounter.sign", "visit.finalize", "test.review", "external.review", "record.amend", "record.revise_draft":
		return nil, E("clinical_approval_retired", 410)
	case "record.update", "test.update":
		return one("clinical.write")
	case "profile.create":
		if text("sourceId") != "" {
			var sourceVisit, sourceBody string
			err := tx.QueryRowContext(ctx, `SELECT COALESCE(visit_id,''),body FROM records WHERE id=? AND patient_id=? AND kind='longitudinal_history'`, text("sourceId"), text("patientId")).Scan(&sourceVisit, &sourceBody)
			if errors.Is(err, sql.ErrNoRows) {
				return nil, E("invalid_source", 400)
			}
			if err != nil {
				return nil, err
			}
			if sourceVisit == text("visitId") {
				section := text("section")
				if section == "allergies" || section == "chronic_conditions" || section == "history" {
					profile := applicationMap(applicationMap(DecodeJSON([]byte(sourceBody)))["profile"])
					flags := applicationMap(profile["historySections"])
					// Completing an untouched section creates content. Only an explicit
					// stored false qualifies; client flags and legacy absence do not.
					if complete, tracked := flags[section].(bool); tracked && !complete {
						return one("clinical.create|clinical.write")
					}
				}
				return one("clinical.write")
			}
		}
		return one("clinical.create")
	case "visit.finish":
		return one("visits.finish")
	case "record.restrict", "test.restrict":
		return nil, E("clinical_visibility_retired", 410)
	case "test.cancel":
		return one("clinical.delete")
	case "external.capture":
		return one("results.create")
	case "external.correct":
		return one("results.capture")
	case "test.result", "test.attachment":
		r := PermissionRequirements{}
		if action == "test.attachment" {
			r = append(r, "attachments.upload")
		}
		if replay {
			return append(r, "results.create|clinical.create", "results.capture|clinical.write"), nil
		}
		var status string
		if err := tx.QueryRowContext(ctx, "SELECT status FROM test_orders WHERE id=?", resource).Scan(&status); err != nil {
			return nil, err
		}
		if status == "ordered" {
			return append(r, "results.create|clinical.create"), nil
		}
		return append(r, "results.capture|clinical.write"), nil
	case "attachment.upload", "external.attachment":
		return one("attachments.upload")
	case "attachment.remove":
		return one("attachments.delete")
	case "payment.cash", "payment.advance", "register.open":
		return one("payments.create")
	case "payment.allocate", "charge.adjust", "register.close":
		return one("payments.record")
	case "refund.request", "refund.visit.request":
		return one("refunds.request")
	case "refund.approve", "refund.reject":
		return one("refunds.approve")
	case "refund.execute", "refund.reception.execute":
		return one("refunds.execute")
	case "policy.version":
		if replay {
			return PermissionRequirements{"settings.create", "settings.manage"}, nil
		}
		var existing int
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM policies WHERE kind=? AND language=?", text("kind"), text("language")).Scan(&existing); err != nil {
			return nil, err
		}
		if existing > 0 {
			return one("settings.manage")
		}
		return one("settings.create")
	case "settings.update":
		if replay {
			return PermissionRequirements{"settings.create", "settings.manage", "settings.delete"}, nil
		}
		return one("settings.manage")
	case "notification.policy.update":
		return one("settings.manage")
	case "user.create":
		if text("portal") == "guardian" && a.Can("guardians.create") {
			return one("guardians.create")
		}
		return one("users.create")
	case "user.access":
		if replay {
			return PermissionRequirements{"users.manage", "users.delete"}, nil
		}
		var raw, role string
		var active int
		if err := tx.QueryRowContext(ctx, "SELECT permissions,active,COALESCE((SELECT workspace_role FROM staff_workspace_roles WHERE user_id=users.id),'') FROM users WHERE id=?", resource).Scan(&raw, &active, &role); err != nil {
			return nil, err
		}
		r := PermissionRequirements{}
		nextActive, _ := p["active"].(bool)
		if active == 1 && !nextActive {
			r = append(r, "users.delete")
		}
		if !reflect.DeepEqual(DecodeJSON([]byte(raw)), p["permissions"]) || active == 0 && nextActive || p["workspaceRole"] != nil && p["workspaceRole"] != role {
			r = append(r, "users.manage")
		}
		return r, nil
	case "credential.reissue":
		if guardian, _ := p["guardianOnly"].(bool); guardian {
			return one("guardians.manage")
		}
		return one("users.manage")
	case "print_template.create":
		if resource != "" {
			return one("printing.manage")
		}
		return one("printing.create")
	case "print_paper.upload":
		return one("printing.create|printing.manage")
	case "print_template.physical_test", "print_template.publish":
		return one("printing.manage")
	case "print_template.delete":
		return one("printing.delete")
	case "record.print":
		return one("records.print")
	case "backup.r2.upload", "backup.snapshot":
		return one("backup.create")
	case "backup.export.snapshot":
		return one("backup.read")
	case "backup.r2.configure", "backup.recovery.initialize":
		return one("backup.manage")
	case "branding.upload":
		return one("settings.manage")
	}
	return nil, nil
}

func commandActor(ctx context.Context, tx *sql.Tx, snapshot Actor) (Actor, error) {
	if snapshot.Portal != "staff" {
		if snapshot.Portal == "guardian" {
			if err := ApplyApplicationAccess(ctx, tx, &snapshot); err != nil {
				return Actor{}, err
			}
			if err := RequireGuardianFeature(snapshot, guardianRoute(ctx)); err != nil {
				return Actor{}, err
			}
		}
		return snapshot, nil
	}
	var raw string
	var active, restricted int
	err := tx.QueryRowContext(ctx, "SELECT permissions,active,must_change FROM users WHERE id=? AND portal='staff'", snapshot.ID).Scan(&raw, &active, &restricted)
	if errors.Is(err, sql.ErrNoRows) {
		return Actor{}, E("forbidden", 403)
	}
	if err != nil {
		return Actor{}, err
	}
	if active != 1 || restricted != 0 {
		return Actor{}, E("forbidden", 403)
	}
	current := snapshot
	// Actor is a value but its permissions slice may share storage with the
	// request context. Never decode stored grants into the snapshot's backing
	// array: doing so can broaden callback checks and response projections.
	var permissions []string
	if json.Unmarshal([]byte(raw), &permissions) != nil {
		return Actor{}, E("forbidden", 403)
	}
	current.Permissions = permissions
	current.ApplicationLevels = nil
	if err = ApplyApplicationAccess(ctx, tx, &current); err != nil {
		return Actor{}, err
	}
	if snapshot.ApplicationScope != "" {
		return ScopeActor(current, snapshot.ApplicationScope)
	}
	return current, nil
}

func sortedRequirements(r PermissionRequirements) PermissionRequirements { sort.Strings(r); return r }

// CheckPermissions authorizes work whose effects must begin outside a database
// transaction (for example a remote backup upload). Commands recheck on receipt.
func (e *Engine) CheckPermissions(ctx context.Context, a Actor, required PermissionRequirements) error {
	return e.CheckApplicationPermissions(ctx, a, required, nil)
}

// CheckApplicationPermissions also checks scoped authority before effects that
// must start outside the command transaction, such as writing a backup archive.
func (e *Engine) CheckApplicationPermissions(ctx context.Context, a Actor, required PermissionRequirements, levels map[string]int) error {
	return e.authorizeRead(ctx, a, required, levels, nil)
}

// AuditAccess rechecks request/session and stored authority and records a
// disclosure in one transaction. It creates no domain event or command receipt.
// Resource is an opaque identifier or fixed category, never document text.
func (e *Engine) AuditAccess(ctx context.Context, a Actor, required PermissionRequirements, levels map[string]int, action, resource string) error {
	if action != "data.read" && action != "data.download" && action != "data.export" && action != "data.print" {
		return E("invalid_input", 400)
	}
	if len(resource) > 256 {
		return E("invalid_input", 400)
	}
	return e.authorizeRead(ctx, a, required, levels, func(tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, "INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES(?,?,?,?,?,?)", ID(), a.ID, action, resource, Time(e.Now()), RequestID(ctx))
		return err
	})
}

func (e *Engine) authorizeRead(ctx context.Context, a Actor, required PermissionRequirements, levels map[string]int, after func(*sql.Tx) error) error {
	if err := e.mu.Lock(ctx); err != nil {
		return err
	}
	defer e.mu.Unlock()
	tx, err := e.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if authorize, ok := ctx.Value(commandAuthorizationKey{}).(func(*sql.Tx) error); ok {
		if err = authorize(tx); err != nil {
			return err
		}
	}
	current, err := commandActor(ctx, tx, a)
	if err != nil {
		return err
	}
	if err = RequirePermissions(a, required); err != nil {
		return err
	}
	if err := RequirePermissions(current, required); err != nil {
		return err
	}
	for id, minimum := range levels {
		if a.ApplicationLevels != nil {
			if err := RequireApplicationLevel(a, id, minimum); err != nil {
				return err
			}
		}
		if current.ApplicationLevels != nil {
			if err := RequireApplicationLevel(current, id, minimum); err != nil {
				return err
			}
		}
	}
	if after != nil {
		if err := after(tx); err != nil {
			return err
		}
		return tx.Commit()
	}
	return nil
}
