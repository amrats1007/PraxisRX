package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

// This projection reads historical evidence, never today's mutable registration
// as the original booking/attendance snapshot. Receipts stay private to storage.
type visitTimelineChange struct {
	Field         string         `json:"field"`
	Before        any            `json:"before"`
	After         any            `json:"after"`
	BeforePayment map[string]any `json:"beforePayment,omitempty"`
	AfterPayment  map[string]any `json:"afterPayment,omitempty"`
}

type visitTimelineEvent struct {
	ID                string                `json:"id"`
	Action            string                `json:"action"`
	OccurredAt        string                `json:"occurredAt"`
	ActorID           string                `json:"actorId,omitempty"`
	ActorName         string                `json:"actorName,omitempty"`
	ActorNameEn       string                `json:"actorNameEn,omitempty"`
	ResourceID        string                `json:"resourceId,omitempty"`
	Details           map[string]any        `json:"details,omitempty"`
	Changes           []visitTimelineChange `json:"changes,omitempty"`
	SnapshotAvailable bool                  `json:"snapshotAvailable"`
	RecordID          string                `json:"recordId,omitempty"`
	Reason            string                `json:"reason,omitempty"`
	// Set on the visit's first event so a direct registration is not titled
	// as the arrival of a booking.
	RegistrationOrigin string `json:"registrationOrigin,omitempty"`
	version            any
	registry           bool
	sequence           int64
	roomOrder          int64
	roomAttached       bool
	closure            bool
	bookingOrigin      bool
	recordSourceID     string
	intakeOrder        int64
}

var visitTimelineFields = []string{"createdAt", "bookingDay", "bookingOrder", "startAt", "endAt", "slotAt", "operatingDay", "visitType", "priority", "source", "chiefComplaint", "notes", "doctorNote", "status", "arrivedAt", "paymentMode", "transferType", "paymentLabelAr", "paymentLabelEn", "queueOrder", "cancellationReason", "observations", "lifecycle", "closeReason"}

var visitTimelineActions = map[string]bool{
	"appointment.book": true, "appointment.update": true, "appointment.reorder": true, "appointment.swap": true, "appointment.restore": true, "appointment.position_shift": true, "appointment.position_assigned": true, "appointment.cancel": true, "appointment.no_show": true,
	"booking_request.approve": true, "visit.arrive": true, "visit.registration": true, "visit.payment_choice": true, "visit.observations": true, "visit.room_entry": true, "visit.room_exit": true, "visit.finish": true, "visit.cancel": true, "visit.restore": true, "visit.carry_forward": true, "visit.queue": true, "visit.queue_reorder": true,
}

func timelineObject(value any) map[string]any { row, _ := value.(map[string]any); return row }
func timelineText(value any) string           { v, _ := value.(string); return v }
func timelineJSON(raw any) map[string]any {
	if row := timelineObject(raw); row != nil {
		return row
	}
	var row map[string]any
	_ = json.Unmarshal([]byte(timelineText(raw)), &row)
	return row
}

// Close the projection recursively: even an allowlisted observations object
// cannot smuggle an unrelated receipt or financial object through nested data.
func timelineObservations(value any) map[string]any {
	out := map[string]any{}
	for key, raw := range timelineObject(value) {
		measurement := timelineObject(raw)
		if measurement == nil {
			continue
		}
		clean := map[string]any{}
		for _, field := range []string{"value", "unit", "measuredAt", "posture"} {
			v, exists := measurement[field]
			if exists && (v == nil || reflect.TypeOf(v).Kind() == reflect.String || reflect.TypeOf(v).Kind() == reflect.Bool || reflect.TypeOf(v).Kind() == reflect.Float64 || reflect.TypeOf(v).Kind() == reflect.Int64) {
				clean[field] = v
			}
		}
		if linked := timelineObject(measurement["linkedValues"]); linked != nil {
			values := map[string]any{}
			for k, v := range linked {
				switch v.(type) {
				case nil, string, bool, float64, int64:
					values[k] = v
				}
			}
			if len(values) > 0 {
				clean["linkedValues"] = values
			}
		}
		if len(clean) > 0 {
			out[key] = clean
		}
	}
	return out
}

func timelineDetails(row map[string]any) map[string]any {
	out := map[string]any{}
	for _, field := range visitTimelineFields {
		v, exists := row[field]
		if !exists {
			continue
		}
		if field == "observations" {
			out[field] = timelineObservations(v)
			continue
		}
		switch v.(type) {
		case nil, string, bool, float64, int64:
			out[field] = v
		}
	}
	// Registration receipts contain the persisted source/notes in a sidecar.
	if reg := timelineObject(row["registration"]); reg != nil {
		for _, field := range []string{"source", "notes", "doctorNote", "operatingDay"} {
			if v, ok := reg[field].(string); ok {
				out[field] = v
			}
		}
	}
	return out
}

func timelineChanges(before, after map[string]any) []visitTimelineChange {
	out := []visitTimelineChange{}
	for _, field := range visitTimelineFields {
		// Labels describe the saved method snapshot; ID changes already represent
		// the user's edit and should not produce duplicate bilingual change rows.
		if field == "paymentLabelAr" || field == "paymentLabelEn" {
			continue
		}
		old, oldOK := before[field]
		next, nextOK := after[field]
		if oldOK && nextOK && !reflect.DeepEqual(old, next) {
			change := visitTimelineChange{Field: field, Before: old, After: next}
			if field == "paymentMode" || field == "transferType" {
				payment := func(row map[string]any) map[string]any {
					value := map[string]any{}
					for _, key := range []string{"paymentMode", "transferType", "paymentLabelAr", "paymentLabelEn"} {
						if text, ok := row[key].(string); ok {
							value[key] = text
						}
					}
					return value
				}
				change.BeforePayment, change.AfterPayment = payment(before), payment(after)
			}
			out = append(out, change)
		}
	}
	return out
}

func timelineInstant(stamp string) time.Time { v, _ := time.Parse(time.RFC3339Nano, stamp); return v }
func timelineSameTime(a, b string) bool {
	x, y := timelineInstant(a), timelineInstant(b)
	return a == b || !x.IsZero() && !y.IsZero() && x.Equal(y)
}

func timelineVersion(value any) int64 {
	switch v := value.(type) {
	case float64:
		return int64(v)
	case int64:
		return v
	}
	return 0
}

func (s *Service) visitEventTimeline(w http.ResponseWriter, r *http.Request) {
	s.registrationEventTimeline(w, r, false)
}

func (s *Service) appointmentEventTimeline(w http.ResponseWriter, r *http.Request) {
	s.registrationEventTimeline(w, r, true)
}

func (s *Service) registrationEventTimeline(w http.ResponseWriter, r *http.Request, bookingOnly bool) {
	actor := core.ActorFrom(r.Context())
	if actor.Portal != "staff" || !actor.Can("clinical.read") {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	var target map[string]any
	if bookingOnly {
		target, err = one(r.Context(), tx, `SELECT id,patient_id FROM appointments WHERE id=?`, r.PathValue("id"))
	} else {
		target, err = one(r.Context(), tx, `SELECT v.id,v.patient_id,v.appointment_id,v.arrived_at,v.created_at,v.cancelled_at,v.observation_history,COALESCE(o.origin,'') AS registration_origin FROM visits v LEFT JOIN visit_registration_origins o ON o.visit_id=v.id WHERE v.id=?`, r.PathValue("id"))
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	patient := timelineText(target["patientId"])
	root, err := canonicalPatient(r.Context(), tx, patient)
	if err == nil && r.URL.Query().Has("patientId") {
		var requested string
		requested, err = canonicalPatient(r.Context(), tx, r.URL.Query().Get("patientId"))
		if err == nil && requested != root {
			err = core.E("not_found", 404)
		}
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	var events []*visitTimelineEvent
	if bookingOnly {
		events, err = readAppointmentTimeline(r.Context(), tx, target, root)
	} else {
		events, err = readVisitTimeline(r.Context(), tx, target, root)
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if err = tx.Commit(); err != nil {
		core.Fail(w, r, err)
		return
	}
	sortVisitTimeline(events)
	more := offset < len(events) && len(events)-offset > limit
	if offset >= len(events) {
		events = []*visitTimelineEvent{}
	} else {
		events = events[offset:]
		if len(events) > limit {
			events = events[:limit]
		}
	}
	core.SetPageHeaders(w, limit, offset, more)
	core.Reply(w, 200, events)
}

// Equal clock instants are common with replay fixtures and coarse historical
// clocks. Preserve proven command/session order, and close the visit only after
// all room activity at its boundary. Independent events use their stable IDs.
func sortVisitTimeline(events []*visitTimelineEvent) {
	sort.Slice(events, func(i, j int) bool {
		a, b := timelineInstant(events[i].OccurredAt), timelineInstant(events[j].OccurredAt)
		if !a.Equal(b) {
			return a.Before(b)
		}
		return events[i].ID < events[j].ID
	})
	for start := 0; start < len(events); {
		end := start + 1
		for end < len(events) && timelineSameTime(events[start].OccurredAt, events[end].OccurredAt) {
			end++
		}
		group := append([]*visitTimelineEvent{}, events[start:end]...)
		edges := make([][]int, len(group))
		incoming := make([]int, len(group))
		for i, a := range group {
			for j, b := range group {
				if i == j {
					continue
				}
				before := !a.closure && b.closure || a.sequence > 0 && b.sequence > 0 && a.sequence < b.sequence || a.roomOrder > 0 && b.roomOrder > 0 && a.roomOrder < b.roomOrder || a.bookingOrigin && b.Action == "booking_request.approve" && a.ResourceID == b.ResourceID || a.RecordID != "" && a.RecordID == b.recordSourceID || a.intakeOrder > 0 && b.intakeOrder > 0 && a.intakeOrder < b.intakeOrder
				if before {
					edges[i] = append(edges[i], j)
					incoming[j]++
				}
			}
		}
		used := make([]bool, len(group))
		for position := start; position < end; position++ {
			pick := -1
			for i := range group {
				if !used[i] && incoming[i] == 0 {
					pick = i
					break
				}
			}
			// Corrupt legacy evidence can disagree; keep rendering deterministic.
			if pick < 0 {
				for i := range group {
					if !used[i] {
						pick = i
						break
					}
				}
			}
			used[pick] = true
			events[position] = group[pick]
			for _, target := range edges[pick] {
				incoming[target]--
			}
		}
		start = end
	}
}

func readVisitTimeline(ctx context.Context, tx *sql.Tx, visit map[string]any, root string) ([]*visitTimelineEvent, error) {
	return readRegistrationTimeline(ctx, tx, visit, root, false)
}

func readAppointmentTimeline(ctx context.Context, tx *sql.Tx, appointment map[string]any, root string) ([]*visitTimelineEvent, error) {
	return readRegistrationTimeline(ctx, tx, map[string]any{"patientId": appointment["patientId"], "appointmentId": appointment["id"], "registrationOrigin": "booking"}, root, true)
}

func readRegistrationTimeline(ctx context.Context, tx *sql.Tx, visit map[string]any, root string, bookingOnly bool) ([]*visitTimelineEvent, error) {
	id, patient, appointment := timelineText(visit["id"]), timelineText(visit["patientId"]), timelineText(visit["appointmentId"])
	direct := visit["registrationOrigin"] == "direct"
	if appointment != "" {
		var valid bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM appointments WHERE id=? AND patient_id=?)`, appointment, patient).Scan(&valid); err != nil {
			return nil, err
		}
		if !valid {
			appointment = ""
		}
	}
	events := []*visitTimelineEvent{}
	// Indexed resource predicates restrict receipt decoding to this visit, its
	// linked booking/request, and creation commands from this patient's family.
	commands, err := rows(ctx, tx, `SELECT rowid AS sequence,actor_id,command_key,action,resource,response,created_at FROM commands WHERE
 (resource=? AND action LIKE 'visit.%') OR
 (resource=? AND action LIKE 'appointment.%') OR
 (action IN ('visit.arrive','appointment.book') AND resource IN `+staffPatientFamily+`) OR
 (action='booking_request.approve' AND resource IN (SELECT id FROM booking_requests WHERE appointment_id=? AND patient_id=?))
 ORDER BY julianday(created_at),rowid`, id, appointment, root, appointment, patient)
	if err != nil {
		return nil, err
	}
	previous := map[string]map[string]any{}
	previousVersion := map[string]int64{}
	for _, command := range commands {
		action := timelineText(command["action"])
		if !visitTimelineActions[action] || bookingOnly && strings.HasPrefix(action, "visit.") {
			continue
		}
		result := timelineJSON(command["response"])
		resource := timelineText(command["resource"])
		if action == "visit.arrive" {
			if result["id"] != id || result["patientId"] != nil && result["patientId"] != patient {
				continue
			}
			resource = id
		} else if action == "appointment.book" {
			if direct || appointment == "" || result["id"] != appointment || result["patientId"] != nil && result["patientId"] != patient {
				continue
			}
			resource = appointment
		} else if action == "booking_request.approve" {
			booking := timelineObject(result["appointment"])
			if direct || booking["id"] != appointment || booking["patientId"] != nil && booking["patientId"] != patient {
				continue
			}
			creator := timelineText(booking["actorId"])
			if creator != "" {
				stamp := timelineText(booking["createdAt"])
				if stamp == "" {
					stamp = timelineText(command["createdAt"])
				}
				events = append(events, &visitTimelineEvent{ID: "booking-origin:" + timelineText(command["commandKey"]), Action: "appointment.book", OccurredAt: stamp, ActorID: creator, ResourceID: appointment, Details: timelineDetails(booking), SnapshotAvailable: true, bookingOrigin: true})
			}
			result = booking
			resource = appointment
		} else if strings.HasPrefix(action, "appointment.") {
			if direct || appointment == "" || resource != appointment || result["id"] != nil && result["id"] != appointment || result["patientId"] != nil && result["patientId"] != patient {
				continue
			}
		} else if resource != id || result["id"] != nil && result["id"] != id || result["patientId"] != nil && result["patientId"] != patient {
			continue
		}
		details := timelineDetails(result)
		// Visit commands such as a queue reorder answer with the bare visit row.
		// Registration fields they did not touch keep their last saved values.
		if strings.HasPrefix(action, "visit.") && len(details) > 0 {
			for _, field := range []string{"source", "notes"} {
				if _, saved := details[field]; !saved {
					if value, known := previous[resource][field]; known {
						details[field] = value
					}
				}
			}
		}
		event := &visitTimelineEvent{ID: "command:" + timelineText(command["actorId"]) + ":" + timelineText(command["commandKey"]), Action: action, OccurredAt: timelineText(command["createdAt"]), ActorID: timelineText(command["actorId"]), ResourceID: resource, Details: details, SnapshotAvailable: len(details) > 0, version: result["version"], sequence: timelineVersion(command["sequence"])}
		version := timelineVersion(result["version"])
		if version > 0 && previousVersion[resource] == version-1 && action != "appointment.book" && action != "visit.arrive" && action != "booking_request.approve" {
			event.Changes = timelineChanges(previous[resource], details)
		}
		if action == "visit.observations" {
			if snapshots, ok := result["observationHistory"].([]any); ok {
				for i := len(snapshots) - 1; i >= 0; i-- {
					before := timelineObject(snapshots[i])
					if before["actorId"] == event.ActorID && timelineSameTime(timelineText(before["createdAt"]), event.OccurredAt) {
						// Intake history timestamps describe the correction, not the
						// visit's creation. Compare only fields captured as prior intake.
						priorIntake := map[string]any{}
						for _, field := range []string{"observations", "chiefComplaint"} {
							if value, exists := before[field]; exists {
								priorIntake[field] = value
							}
						}
						event.Changes = timelineChanges(timelineDetails(priorIntake), details)
						event.Reason = timelineText(before["reason"])
						break
					}
				}
			}
		}
		previous[resource] = details
		previousVersion[resource] = version
		events = append(events, event)
	}
	// Audit proves that an operation happened even where its historical receipt
	// is absent. It does not prove the contents of that operation.
	audits, err := rows(ctx, tx, `SELECT id,actor_id,action,resource,created_at FROM audit WHERE resource<>'' AND resource IN (?,?) ORDER BY created_at,id`, id, appointment)
	if err != nil {
		return nil, err
	}
	for _, audit := range audits {
		action, resource := timelineText(audit["action"]), timelineText(audit["resource"])
		if !visitTimelineActions[action] || bookingOnly && strings.HasPrefix(action, "visit.") || action == "visit.arrive" || action == "appointment.book" || strings.HasPrefix(action, "appointment.") && (direct || appointment == "" || resource != appointment) || strings.HasPrefix(action, "visit.") && resource != id {
			continue
		}
		found := false
		for _, event := range events {
			if event.Action == action && event.ResourceID == resource && event.ActorID == audit["actorId"] && timelineSameTime(event.OccurredAt, timelineText(audit["createdAt"])) {
				found = true
				break
			}
		}
		if !found {
			events = append(events, &visitTimelineEvent{ID: "audit:" + timelineText(audit["id"]), Action: action, OccurredAt: timelineText(audit["createdAt"]), ActorID: timelineText(audit["actorId"]), ResourceID: resource})
		}
	}
	history, err := rows(ctx, tx, `SELECT id,body,actor_id,created_at FROM registry_history WHERE patient_id=? AND json_valid(body) AND ((?<>'' AND json_extract(body,'$.visitId')=?) OR (?<>'' AND json_extract(body,'$.appointmentId')=?)) ORDER BY created_at,id`, patient, id, id, appointment, appointment)
	if err != nil {
		return nil, err
	}
	for _, row := range history {
		body := timelineJSON(row["body"])
		original := timelineText(body["action"])
		action := map[string]string{"appointment_update": "appointment.update", "appointment_reorder": "appointment.reorder", "appointment_swap": "appointment.swap", "appointment_restore": "appointment.restore", "appointment_position_shift": "appointment.position_shift", "appointment_position_assigned": "appointment.position_assigned", "visit_registration": "visit.registration", "visit_restore": "visit.restore", "visit_carry_forward": "visit.carry_forward", "queue_override": "visit.queue"}[original]
		if action == "" || strings.HasPrefix(action, "appointment.") && direct {
			continue
		}
		resource := id
		if strings.HasPrefix(action, "appointment.") {
			resource = appointment
		}
		if resource == "" {
			continue
		}
		before, after := timelineDetails(timelineObject(body["before"])), timelineDetails(timelineObject(body["after"]))
		if original == "queue_override" {
			before["queueOrder"] = body["oldQueueOrder"]
			after["queueOrder"] = body["queueOrder"]
		}
		if original == "visit_restore" {
			before["status"] = "cancelled"
			after["status"] = "waiting"
			before["queueOrder"] = body["oldQueueOrder"]
			after["queueOrder"] = body["queueOrder"]
		}
		if original == "visit_carry_forward" || original == "visit_restore" {
			if value, ok := body["oldOperatingDay"].(string); ok {
				before["operatingDay"] = value
			}
			if value, ok := body["operatingDay"].(string); ok {
				after["operatingDay"] = value
			}
		}
		// Versioned booking snapshots identify their exact receipt. Registration
		// logs lack versions: accept only one matching, same-actor candidate whose
		// saved after-fields agree, rather than guessing between rapid updates.
		var match *visitTimelineEvent
		candidates := []*visitTimelineEvent{}
		for _, event := range events {
			if event.registry || event.ResourceID != resource || event.ActorID != row["actorId"] || event.Action != action && !(original == "queue_override" && event.Action == "visit.queue_reorder") {
				continue
			}
			consistent := true
			for field, value := range after {
				if saved, exists := event.Details[field]; exists && !reflect.DeepEqual(saved, value) {
					consistent = false
					break
				}
			}
			if !consistent {
				continue
			}
			if v := timelineObject(body["after"])["version"]; v != nil && event.version != nil {
				if reflect.DeepEqual(v, event.version) {
					match = event
					break
				}
				continue
			}
			distance := timelineInstant(event.OccurredAt).Sub(timelineInstant(timelineText(row["createdAt"])))
			if distance < 0 {
				distance = -distance
			}
			if distance <= time.Second {
				candidates = append(candidates, event)
			}
		}
		if match == nil && len(candidates) == 1 {
			match = candidates[0]
		}
		if match == nil {
			match = &visitTimelineEvent{ID: "history:" + timelineText(row["id"]), Action: action, OccurredAt: timelineText(row["createdAt"]), ActorID: timelineText(row["actorId"]), ResourceID: resource}
			events = append(events, match)
		}
		match.registry = true
		// A drag reorder (anchored placement) stores a fixed system reason, not
		// one the user entered; it is not shown as the event's reason.
		if original != "queue_override" || body["placement"] == nil {
			match.Reason = timelineText(body["reason"])
		}
		if len(after) > 0 {
			if match.Details == nil {
				match.Details = map[string]any{}
			}
			for field, value := range after {
				match.Details[field] = value
			}
			match.SnapshotAvailable = true
		}
		for _, change := range timelineChanges(before, after) {
			replaced := false
			for i := range match.Changes {
				if match.Changes[i].Field == change.Field {
					match.Changes[i] = change
					replaced = true
					break
				}
			}
			if !replaced {
				match.Changes = append(match.Changes, change)
			}
		}
	}
	if appointment != "" && !direct {
		approvals, readErr := rows(ctx, tx, `SELECT id,actor_id,created_at FROM booking_request_history WHERE appointment_id=? AND patient_id=? AND status='approved' ORDER BY created_at,id`, appointment, patient)
		if readErr != nil {
			return nil, readErr
		}
		for _, approval := range approvals {
			found := false
			for _, event := range events {
				if event.Action == "booking_request.approve" && event.ActorID == approval["actorId"] {
					found = true
					break
				}
			}
			if !found {
				events = append(events, &visitTimelineEvent{ID: "booking-approval:" + timelineText(approval["id"]), Action: "booking_request.approve", OccurredAt: timelineText(approval["createdAt"]), ActorID: timelineText(approval["actorId"]), ResourceID: appointment})
			}
		}
	}
	if !bookingOnly {
		if snapshots, ok := visit["observationHistory"].([]any); ok {
			matchedCorrections := map[*visitTimelineEvent]bool{}
			for i, raw := range snapshots {
				snapshot := timelineObject(raw)
				stamp := timelineText(snapshot["createdAt"])
				if stamp == "" {
					continue
				}
				found := false
				for _, event := range events {
					if !matchedCorrections[event] && event.Action == "visit.observations" && event.ActorID == snapshot["actorId"] && timelineSameTime(event.OccurredAt, stamp) {
						matchedCorrections[event] = true
						event.intakeOrder = int64(i + 1)
						found = true
						break
					}
				}
				if !found {
					event := &visitTimelineEvent{ID: "intake:" + id + ":" + strconv.Itoa(i), Action: "visit.observations", OccurredAt: stamp, ActorID: timelineText(snapshot["actorId"]), ResourceID: id, Reason: timelineText(snapshot["reason"]), intakeOrder: int64(i + 1)}
					matchedCorrections[event] = true
					events = append(events, event)
				}
			}
		}
		if err = addTimelineRooms(ctx, tx, id, &events); err != nil {
			return nil, err
		}
		// Historical record metadata is immutable even when the record has since
		// been superseded; content is read through the existing clinical-detail API.
		// A test result entered while the patient attends a later visit is an
		// action of that later visit too, even though it belongs to the order.
		records, err := rows(ctx, tx, `SELECT r.id,r.kind,r.source_id,r.created_by,r.created_at,
 CASE WHEN json_valid(r.body) THEN COALESCE(json_extract(r.body,'$.amendment.reason'),json_extract(r.body,'$.revisionReason'),'') ELSE '' END AS revision_reason,
 CASE WHEN EXISTS(SELECT 1 FROM records source WHERE source.id=r.source_id AND source.patient_id=r.patient_id AND COALESCE(source.visit_id,'')=COALESCE(r.visit_id,'') AND source.kind=r.kind) THEN 1 ELSE 0 END AS amendment
 FROM records r WHERE r.patient_id=? AND (r.visit_id=? OR (r.kind='test_result' AND COALESCE(r.visit_id,'')<>? AND json_valid(r.body) AND json_extract(r.body,'$.resultVisitId')=?)) ORDER BY r.created_at,r.id`, patient, id, id, id)
		if err != nil {
			return nil, err
		}
		for _, record := range records {
			action := "record.create"
			source := ""
			if record["amendment"] == int64(1) {
				action = "record.amend"
				source = timelineText(record["sourceId"])
			}
			event := &visitTimelineEvent{ID: "record:" + timelineText(record["id"]), Action: action, OccurredAt: timelineText(record["createdAt"]), ActorID: timelineText(record["createdBy"]), ResourceID: timelineText(record["id"]), RecordID: timelineText(record["id"]), Details: map[string]any{"kind": record["kind"]}, SnapshotAvailable: true, recordSourceID: source}
			if action == "record.amend" {
				event.Reason = strings.TrimSpace(timelineText(record["revisionReason"]))
			}
			events = append(events, event)
		}
		if err = addTimelineTestOrders(ctx, tx, id, patient, root, &events); err != nil {
			return nil, err
		}
		// Print artifacts are immutable evidence of each issued document.
		prints, err := rows(ctx, tx, `SELECT pa.id,pa.record_id,pa.created_by,pa.created_at,r.kind FROM print_artifacts pa JOIN records r ON r.id=pa.record_id WHERE r.visit_id=? AND r.patient_id=? ORDER BY pa.created_at,pa.id`, id, patient)
		if err != nil {
			return nil, err
		}
		for _, row := range prints {
			events = append(events, &visitTimelineEvent{ID: "print:" + timelineText(row["id"]), Action: "record.print", OccurredAt: timelineText(row["createdAt"]), ActorID: timelineText(row["createdBy"]), ResourceID: timelineText(row["recordId"]), RecordID: timelineText(row["recordId"]), Details: map[string]any{"kind": row["kind"]}, SnapshotAvailable: true, recordSourceID: timelineText(row["recordId"])})
		}
		closure, err := rows(ctx, tx, `SELECT closed_at,close_reason FROM visit_lifecycle WHERE visit_id=? AND lifecycle='closed'`, id)
		if err != nil {
			return nil, err
		}
		for _, row := range closure {
			action, actor := "visit.closed", ""
			if row["closeReason"] == "workday_rollover" {
				action = "workday_rollover"
				actor = "system"
			}
			events = append(events, &visitTimelineEvent{ID: "closure:" + id, Action: action, OccurredAt: timelineText(row["closedAt"]), ActorID: actor, ResourceID: id, Details: map[string]any{"lifecycle": "closed", "closeReason": row["closeReason"]}, SnapshotAvailable: true, closure: true})
		}
	}
	arrival, booking, cancellation := false, false, false
	for _, event := range events {
		arrival = arrival || event.Action == "visit.arrive"
		booking = booking || event.Action == "appointment.book"
		cancellation = cancellation || event.Action == "visit.cancel" && timelineSameTime(event.OccurredAt, timelineText(visit["cancelledAt"]))
	}
	if !bookingOnly {
		if stamp := timelineText(visit["cancelledAt"]); stamp != "" && !cancellation {
			events = append(events, &visitTimelineEvent{ID: "legacy-cancellation:" + id, Action: "visit.cancel", OccurredAt: stamp, ResourceID: id})
		}
		if !arrival {
			stamp := timelineText(visit["arrivedAt"])
			if stamp == "" {
				stamp = timelineText(visit["createdAt"])
			}
			events = append(events, &visitTimelineEvent{ID: "legacy-arrival:" + id, Action: "visit.arrive", OccurredAt: stamp, ResourceID: id})
		}
	}
	if !booking && !direct && visit["registrationOrigin"] == "booking" && appointment != "" {
		row, readErr := one(ctx, tx, `SELECT created_at,actor_id FROM appointments WHERE id=? AND patient_id=?`, appointment, patient)
		if readErr != nil {
			return nil, readErr
		}
		events = append(events, &visitTimelineEvent{ID: "legacy-booking:" + appointment, Action: "appointment.book", OccurredAt: timelineText(row["createdAt"]), ActorID: timelineText(row["actorId"]), ResourceID: appointment})
	}
	if origin := timelineText(visit["registrationOrigin"]); !bookingOnly && origin != "" {
		// Every visit step needs the origin: a direct registration has no
		// separate arrival time to show.
		for _, event := range events {
			if strings.HasPrefix(event.Action, "visit.") && event.ResourceID == id {
				event.RegistrationOrigin = origin
			}
		}
	}
	if err = addTimelineActorNames(ctx, tx, events); err != nil {
		return nil, err
	}
	return events, nil
}

// Order receipts keep the exact name, category and instructions at each step;
// results are already projected through their immutable test_result records.
var timelineTestOrderFields = [][2]string{{"name", "testName"}, {"category", "testCategory"}, {"instructions", "instructions"}, {"status", "testStatus"}}

const timelineTestCancellation = "\nCancellation: "

func timelineTestOrderDetails(row map[string]any) map[string]any {
	out := map[string]any{}
	for _, field := range timelineTestOrderFields {
		if value, ok := row[field[0]].(string); ok {
			out[field[1]] = value
		}
	}
	return out
}

func addTimelineTestOrders(ctx context.Context, tx *sql.Tx, visitID, patient, root string, events *[]*visitTimelineEvent) error {
	orders, err := rows(ctx, tx, `SELECT id,name,category,instructions,status,version,created_at FROM test_orders WHERE visit_id=? AND patient_id=? ORDER BY created_at,id`, visitID, patient)
	if err != nil || len(orders) == 0 {
		return err
	}
	ids := []any{}
	for _, order := range orders {
		ids = append(ids, order["id"])
	}
	marks := strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")
	args := append(append([]any{root}, ids...), ids...)
	commands, err := rows(ctx, tx, `SELECT rowid AS sequence,actor_id,command_key,action,resource,response,created_at FROM commands WHERE
 (action='test.create' AND resource IN `+staffPatientFamily+` AND json_valid(response) AND json_extract(response,'$.id') IN (`+marks+`)) OR
 (action IN ('test.update','test.cancel') AND resource IN (`+marks+`))
 ORDER BY julianday(created_at),rowid`, args...)
	if err != nil {
		return err
	}
	previous := map[string]map[string]any{}
	created := map[string]bool{}
	for _, command := range commands {
		action, result := timelineText(command["action"]), timelineJSON(command["response"])
		order := timelineText(result["id"])
		if order == "" || action != "test.create" && order != command["resource"] || result["visitId"] != nil && result["visitId"] != visitID {
			continue
		}
		details := timelineTestOrderDetails(result)
		event := &visitTimelineEvent{ID: "command:" + timelineText(command["actorId"]) + ":" + timelineText(command["commandKey"]), Action: action, OccurredAt: timelineText(command["createdAt"]), ActorID: timelineText(command["actorId"]), ResourceID: order, Details: details, SnapshotAvailable: len(details) > 0, sequence: timelineVersion(command["sequence"])}
		if action == "test.cancel" {
			// Cancellation appends its reason to the instructions; show it as the
			// event's reason rather than as an edit of the doctor's instructions.
			if text, ok := details["instructions"].(string); ok {
				if at := strings.LastIndex(text, timelineTestCancellation); at >= 0 {
					details["instructions"] = text[:at]
					event.Reason = strings.TrimSpace(text[at+len(timelineTestCancellation):])
				}
			}
		}
		if before := previous[order]; before != nil && action != "test.create" {
			for _, field := range timelineTestOrderFields {
				old, oldOK := before[field[1]]
				next, nextOK := details[field[1]]
				if oldOK && nextOK && !reflect.DeepEqual(old, next) {
					event.Changes = append(event.Changes, visitTimelineChange{Field: field[1], Before: old, After: next})
				}
			}
		}
		previous[order] = details
		created[order] = created[order] || action == "test.create"
		*events = append(*events, event)
	}
	for _, order := range orders {
		id := timelineText(order["id"])
		if created[id] {
			continue
		}
		// Legacy orders without a receipt: an unmodified row is still the
		// original order; otherwise only the fact of ordering is proven.
		event := &visitTimelineEvent{ID: "test-order:" + id, Action: "test.create", OccurredAt: timelineText(order["createdAt"]), ResourceID: id}
		if timelineVersion(order["version"]) == 1 {
			event.Details = timelineTestOrderDetails(order)
			event.SnapshotAvailable = true
		}
		*events = append(*events, event)
	}
	return nil
}

func addTimelineRooms(ctx context.Context, tx *sql.Tx, id string, events *[]*visitTimelineEvent) error {
	sessions, err := rows(ctx, tx, `SELECT rs.rowid AS sequence,rs.id,rs.entered_at,rs.entered_by,rs.exited_at,rs.exited_by,c.reason AS close_reason FROM room_sessions rs LEFT JOIN room_session_closures c ON c.session_id=rs.id WHERE rs.visit_id=? ORDER BY julianday(rs.entered_at),rs.rowid`, id)
	if err != nil {
		return err
	}
	for _, session := range sessions {
		for _, entry := range []bool{true, false} {
			action, stamp, actor, part := "visit.room_entry", timelineText(session["enteredAt"]), timelineText(session["enteredBy"]), "entry"
			if !entry {
				action, stamp, actor, part = "visit.room_exit", timelineText(session["exitedAt"]), timelineText(session["exitedBy"]), "exit"
			}
			if stamp == "" {
				continue
			}
			found := false
			order := timelineVersion(session["sequence"]) * 2
			if !entry {
				order++
			}
			for _, event := range *events {
				if !event.roomAttached && (event.Action == action || !entry && event.Action == "visit.finish") && event.ActorID == actor && timelineSameTime(event.OccurredAt, stamp) {
					event.SnapshotAvailable = true
					event.roomAttached = true
					event.roomOrder = order
					found = true
					break
				}
			}
			if found {
				continue
			}
			details := map[string]any{}
			if !entry && session["closeReason"] == "workday_rollover" {
				actor = "system"
				details["closeReason"] = "workday_rollover"
			}
			*events = append(*events, &visitTimelineEvent{ID: "room:" + timelineText(session["id"]) + ":" + part, Action: action, OccurredAt: stamp, ActorID: actor, ResourceID: id, Details: details, SnapshotAvailable: true, roomOrder: order, roomAttached: true})
		}
	}
	return nil
}

func addTimelineActorNames(ctx context.Context, tx *sql.Tx, events []*visitTimelineEvent) error {
	ids := []any{}
	seen := map[string]bool{}
	for _, event := range events {
		if event.ActorID != "" && event.ActorID != "system" && !seen[event.ActorID] {
			seen[event.ActorID] = true
			ids = append(ids, event.ActorID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	users, err := rows(ctx, tx, `SELECT id,name,name_en FROM users WHERE id IN (`+strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")+`)`, ids...)
	if err != nil {
		return err
	}
	for _, user := range users {
		for _, event := range events {
			if event.ActorID == user["id"] {
				event.ActorName = timelineText(user["name"])
				event.ActorNameEn = timelineText(user["nameEn"])
			}
		}
	}
	return nil
}
