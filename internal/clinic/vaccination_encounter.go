package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

type optionalVaccinationRecommendation struct{}
type vaccinationEncounterPart struct {
	ID      string          `json:"id,omitempty"`
	Version int64           `json:"version,omitempty"`
	Body    json.RawMessage `json:"body"`
}
type vaccinationEncounterInput struct {
	PatientID string                    `json:"patientId"`
	VisitID   string                    `json:"visitId"`
	Mode      string                    `json:"mode,omitempty"`
	History   *vaccinationEncounterPart `json:"history"`
	Next      *vaccinationEncounterPart `json:"next,omitempty"`
	Reason    string                    `json:"reason"`
}

func (in vaccinationEncounterInput) givenKind() (string, error) {
	if in.Mode == "" || in.Mode == "history" {
		return "vaccination_history", nil
	}
	if in.Mode != "administration" || !required(in.VisitID) {
		return "", core.E("invalid_input", 400)
	}
	return "vaccination_administration", nil
}

func (s *Service) visitVaccinationBody(ctx context.Context, tx *sql.Tx, in recordInput, source string) (json.RawMessage, error) {
	if !required(in.VisitID) {
		return nil, core.E("visit_required", 400)
	}
	var status string
	if err := tx.QueryRowContext(ctx, `SELECT status FROM visits WHERE id=?`, in.VisitID).Scan(&status); err != nil {
		return nil, err
	}
	if status == "cancelled" {
		return nil, core.E("conflict", 409)
	}
	var body map[string]any
	if json.Unmarshal(in.Body, &body) != nil {
		return nil, core.E("invalid_input", 400)
	}
	if _, hasAmount := body["doseAmount"]; hasAmount || required(textField(body, "doseUnit")) {
		if !positiveField(body, "doseAmount") || !required(textField(body, "doseUnit")) {
			return nil, core.E("administration_dose_required", 400)
		}
	}
	stamp := s.stamp()
	if source != "" {
		var raw string
		if err := tx.QueryRowContext(ctx, `SELECT body FROM records WHERE id=? AND kind='vaccination_administration'`, source).Scan(&raw); err != nil {
			return nil, err
		}
		var previous map[string]any
		if json.Unmarshal([]byte(raw), &previous) != nil {
			return nil, core.E("invalid_input", 400)
		}
		stamp = textField(previous, "administeredAt")
	}
	instant, err := time.Parse(time.RFC3339Nano, stamp)
	if err != nil {
		return nil, core.E("invalid_input", 400)
	}
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return nil, err
	}
	date := instant.In(loc).Format("2006-01-02")
	if supplied := textField(body, "administeredDate"); supplied != "" && supplied != date {
		return nil, core.E("invalid_date", 400)
	}
	body["administeredAt"], body["administeredDate"] = stamp, date
	return json.RawMessage(core.JSON(body)), nil
}

func (s *Service) registerVaccinationEncounters(mux *http.ServeMux, mw core.Middleware) {
	s.route(mux, mw, "POST", "staff/vaccination-encounters", "clinical.create|clinical.write", false, s.saveVaccinationEncounter)
	s.route(mux, mw, "POST", "staff/vaccination-encounters/sign", "clinical.sign", false, s.signVaccinationEncounter)
}

func vaccinationPartBody(part *vaccinationEncounterPart) (map[string]any, error) {
	var body map[string]any
	if part == nil || json.Unmarshal(part.Body, &body) != nil {
		return nil, core.E("invalid_input", 400)
	}
	if _, ok := body["answers"].(map[string]any); !ok {
		return nil, core.E("invalid_input", 400)
	}
	return body, nil
}
func vaccinationPartPresent(body map[string]any) bool {
	answers, _ := body["answers"].(map[string]any)
	for _, value := range answers {
		if historyValuePresent(value) {
			return true
		}
	}
	return false
}

func vaccinationEncounterRecord(ctx context.Context, tx *sql.Tx, in vaccinationEncounterInput, part *vaccinationEncounterPart, kind string) (map[string]any, error) {
	if part == nil || part.ID == "" {
		return nil, nil
	}
	if err := core.Version(tx, ctx, "records", part.ID, part.Version); err != nil {
		return nil, err
	}
	record, err := one(ctx, tx, "SELECT "+recordCols+" FROM records WHERE id=?", part.ID)
	if err != nil {
		return nil, err
	}
	if record["patientId"] != in.PatientID || textField(record, "visitId") != in.VisitID || record["kind"] != kind {
		return nil, core.E("invalid_input", 400)
	}
	if record["status"] != "draft" && record["status"] != "signed" {
		return nil, core.E("conflict", 409)
	}
	var child bool
	if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM records WHERE source_id=?)`, part.ID).Scan(&child); err != nil {
		return nil, err
	}
	if child {
		return nil, core.E("conflict", 409)
	}
	return record, nil
}
func vaccinationEncounterGroup(record map[string]any) string {
	body, _ := record["body"].(map[string]any)
	return textField(body, "vaccinationEncounterId")
}
func currentVaccinationNext(ctx context.Context, tx *sql.Tx, group string) (map[string]any, error) {
	if group == "" {
		return nil, nil
	}
	var id string
	err := tx.QueryRowContext(ctx, `SELECT id FROM records r WHERE kind='vaccination_recommendation' AND status IN ('draft','signed') AND json_extract(body,'$.vaccinationEncounterId')=? AND NOT EXISTS(SELECT 1 FROM records child WHERE child.source_id=r.id) ORDER BY created_at DESC,id DESC LIMIT 1`, group).Scan(&id)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return one(ctx, tx, "SELECT "+recordCols+" FROM records WHERE id=?", id)
}

func (s *Service) saveVaccinationEncounter(w http.ResponseWriter, r *http.Request) {
	var in vaccinationEncounterInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "record.vaccination_encounter", in.PatientID, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		historyKind, err := in.givenKind()
		if err != nil {
			return nil, err
		}
		if _, err := vaccinationPartBody(in.History); err != nil {
			return nil, err
		}
		history, err := vaccinationEncounterRecord(ctx, tx, in, in.History, historyKind)
		if err != nil {
			return nil, err
		}
		group := vaccinationEncounterGroup(history)
		if group == "" {
			group = core.ID()
		}
		existingNext, err := currentVaccinationNext(ctx, tx, group)
		if err != nil {
			return nil, err
		}
		if existingNext != nil && (existingNext["patientId"] != in.PatientID || textField(existingNext, "visitId") != in.VisitID) {
			return nil, core.E("conflict", 409)
		}
		if in.Next != nil {
			if _, err = vaccinationPartBody(in.Next); err != nil {
				return nil, err
			}
			next, readErr := vaccinationEncounterRecord(ctx, tx, in, in.Next, "vaccination_recommendation")
			if readErr != nil {
				return nil, readErr
			}
			if next != nil && vaccinationEncounterGroup(next) != "" && vaccinationEncounterGroup(next) != group {
				return nil, core.E("conflict", 409)
			}
			if existingNext != nil && existingNext["id"] != in.Next.ID {
				return nil, core.E("conflict", 409)
			}
		}
		save := func(part *vaccinationEncounterPart, kind string) (map[string]any, error) {
			if part == nil {
				return existingNext, nil
			}
			body, _ := vaccinationPartBody(part)
			previous, err := vaccinationEncounterRecord(ctx, tx, in, part, kind)
			if err != nil {
				return nil, err
			}
			if kind == "vaccination_recommendation" && !vaccinationPartPresent(body) {
				if previous != nil {
					if !required(in.Reason) {
						return nil, core.E("reason_required", 400)
					}
					_, err = tx.ExecContext(ctx, `UPDATE records SET status='superseded',version=version+1 WHERE id=?`, part.ID)
				}
				return nil, err
			}
			if previous != nil {
				if !required(in.Reason) {
					return nil, core.E("reason_required", 400)
				}
				body["amendment"] = map[string]any{"sourceId": part.ID, "reason": in.Reason}
			}
			saveCtx := ctx
			if kind == "vaccination_recommendation" {
				saveCtx = context.WithValue(ctx, optionalVaccinationRecommendation{}, true)
			}
			record, err := s.insertRecord(saveCtx, tx, core.ActorFrom(ctx), recordInput{in.PatientID, in.VisitID, kind, json.RawMessage(core.JSON(body))}, part.ID)
			if err != nil {
				return nil, err
			}
			canonical, ok := record["body"].(map[string]any)
			if !ok {
				return nil, core.E("invalid_configuration", 409)
			}
			canonical["vaccinationEncounterId"] = group
			if _, err = tx.ExecContext(ctx, `UPDATE records SET body=? WHERE id=?`, core.JSON(canonical), record["id"]); err != nil {
				return nil, err
			}
			if previous != nil && previous["status"] == "draft" {
				if _, err = tx.ExecContext(ctx, `UPDATE records SET status='superseded',version=version+1 WHERE id=?`, part.ID); err != nil {
					return nil, err
				}
			}
			return one(ctx, tx, "SELECT "+recordCols+" FROM records WHERE id=?", record["id"])
		}
		savedHistory, err := save(in.History, historyKind)
		if err != nil {
			return nil, err
		}
		savedNext, err := save(in.Next, "vaccination_recommendation")
		if err != nil {
			return nil, err
		}
		return map[string]any{"history": savedHistory, "next": savedNext}, nil
	})
}

func (s *Service) signVaccinationEncounter(w http.ResponseWriter, r *http.Request) {
	var in vaccinationEncounterInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "record.vaccination_encounter.sign", in.PatientID, in, func(tx *sql.Tx) (any, error) {
		historyKind, err := in.givenKind()
		if err != nil {
			return nil, err
		}
		if in.History == nil || in.History.ID == "" {
			return nil, core.E("invalid_input", 400)
		}
		history, err := vaccinationEncounterRecord(r.Context(), tx, in, in.History, historyKind)
		if err != nil {
			return nil, err
		}
		next, err := currentVaccinationNext(r.Context(), tx, vaccinationEncounterGroup(history))
		if err != nil {
			return nil, err
		}
		if next != nil && (next["patientId"] != in.PatientID || textField(next, "visitId") != in.VisitID) {
			return nil, core.E("conflict", 409)
		}
		if next != nil && (in.Next == nil || next["id"] != in.Next.ID) || next == nil && in.Next != nil {
			return nil, core.E("conflict", 409)
		}
		sign := func(part *vaccinationEncounterPart, kind string) (map[string]any, error) {
			record, err := vaccinationEncounterRecord(r.Context(), tx, in, part, kind)
			if err != nil || record == nil {
				return record, err
			}
			if record["status"] == "draft" {
				if err = validateClinical(kind, core.JSON(record["body"])); err != nil {
					return nil, err
				}
				if _, err = tx.ExecContext(r.Context(), `UPDATE records SET status='signed',signed_by=?,signed_at=?,version=version+1 WHERE id=?`, core.ActorFrom(r.Context()).ID, s.stamp(), part.ID); err != nil {
					return nil, err
				}
			}
			return one(r.Context(), tx, "SELECT "+recordCols+" FROM records WHERE id=?", part.ID)
		}
		history, err = sign(in.History, historyKind)
		if err != nil {
			return nil, err
		}
		next, err = sign(in.Next, "vaccination_recommendation")
		if err != nil {
			return nil, err
		}
		return map[string]any{"history": history, "next": next}, nil
	})
}
