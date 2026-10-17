package operations

import (
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"
)

type ReceptionPreferences struct {
	Version    int64                `json:"version"`
	Layout     string               `json:"layout"`
	QueueShare int                  `json:"queueShare"`
	Density    string               `json:"density"`
	Columns    []string             `json:"columns"`
	Views      []SavedReceptionView `json:"views"`
}
type SavedReceptionView struct {
	ID      string            `json:"id"`
	Name    string            `json:"name"`
	Panel   string            `json:"panel"`
	Filters map[string]string `json:"filters"`
	Sort    string            `json:"sort"`
}

func defaultReceptionPreferences() ReceptionPreferences {
	return ReceptionPreferences{Layout: "split", QueueShare: 55, Density: "comfortable", Columns: []string{"name", "status", "slot", "arrival", "visitType", "priority", "source"}, Views: []SavedReceptionView{}}
}
func (s *Service) receptionRoutes(m *http.ServeMux, mw core.Middleware) {
	s.route(m, mw, "GET", "staff/reception/day", receptionQueuePermission+"|visits.intake", s.receptionDay)
	s.route(m, mw, "GET", "staff/reception/preferences", receptionPreferencesPermission, s.getReceptionPreferences)
	s.route(m, mw, "PUT", "staff/reception/preferences", receptionPreferencesPermission, s.putReceptionPreferences)
}
func (s *Service) getReceptionPreferences(w http.ResponseWriter, r *http.Request) {
	var body string
	var version int64
	err := s.e.DB.QueryRowContext(r.Context(), `SELECT body,version FROM reception_preferences WHERE user_id=?`, core.ActorFrom(r.Context()).ID).Scan(&body, &version)
	if errors.Is(err, sql.ErrNoRows) {
		core.Reply(w, 200, defaultReceptionPreferences())
		return
	}
	var prefs ReceptionPreferences
	if err == nil {
		err = json.Unmarshal([]byte(body), &prefs)
		prefs.Version = version
	}
	core.Handle(w, r, prefs, err)
}
func (s *Service) putReceptionPreferences(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 32<<10)
	var in ReceptionPreferences
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	if err := s.validateReceptionPreferences(r, in); err != nil {
		core.Fail(w, r, err)
		return
	}
	actor := core.ActorFrom(r.Context())
	required := []string{}
	for _, view := range in.Views {
		for key := range view.Filters {
			if key == "payment" || key == "preparation" {
				required = append(required, key)
			}
		}
	}
	for _, column := range in.Columns {
		if column == "payment" || column == "preparation" {
			required = append(required, column)
		}
	}
	ctx := receptionCommandAuthority(r.Context(), actor, receptionPreferencesPermission)
	// Filter/column rights must be rechecked before cached replay as well.
	ctx = core.WithCommandAuthorization(ctx, func(tx *sql.Tx) error {
		var raw string
		if err := tx.QueryRowContext(ctx, `SELECT permissions FROM users WHERE id=?`, actor.ID).Scan(&raw); err != nil {
			return err
		}
		current := core.Actor{Portal: "staff"}
		if err := json.Unmarshal([]byte(raw), &current.Permissions); err != nil {
			return err
		}
		for _, key := range required {
			if key == "payment" && !receptionPaymentChoiceRead(current) || key == "preparation" && !receptionPreparationRead(current) {
				return core.E("forbidden", 403)
			}
		}
		return nil
	})
	s.command(w, r.WithContext(ctx), "reception.preferences", actor.ID, in, func(tx *sql.Tx) (any, error) {
		var version int64
		err := tx.QueryRowContext(ctx, `SELECT version FROM reception_preferences WHERE user_id=?`, actor.ID).Scan(&version)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		if version != in.Version {
			return nil, core.E("conflict", 409)
		}
		in.Version = version + 1
		if _, err = tx.ExecContext(ctx, `INSERT INTO reception_preferences(user_id,body,version) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET body=excluded.body,version=excluded.version`, actor.ID, core.JSON(in), in.Version); err != nil {
			return nil, err
		}
		return in, nil
	})
}
func receptionChoice(value string, choices ...string) bool {
	for _, choice := range choices {
		if value == choice {
			return true
		}
	}
	return false
}
func (s *Service) validateReceptionPreferences(r *http.Request, in ReceptionPreferences) error {
	invalid := core.E("invalid_input", 400)
	actor := core.ActorFrom(r.Context())
	if in.Version < 0 || !receptionChoice(in.Layout, "split", "stacked", "queue", "appointments", "bookings-overlay", "queue-overlay") || in.QueueShare < 40 || in.QueueShare > 65 || !receptionChoice(in.Density, "comfortable", "compact") || len(in.Views) > 20 {
		return invalid
	}
	columns := map[string]bool{}
	for _, column := range in.Columns {
		if columns[column] || !receptionChoice(column, "identity", "name", "age", "phone", "address", "visitType", "priority", "source", "status", "slot", "arrival", "payment", "preparation", "queueOrder") {
			return invalid
		}
		columns[column] = true
		if column == "payment" && !receptionPaymentChoiceRead(actor) || column == "preparation" && !receptionPreparationRead(actor) {
			return core.E("forbidden", 403)
		}
	}
	ids := map[string]bool{}
	for _, view := range in.Views {
		if !req(view.ID) || len(view.ID) > 80 || ids[view.ID] || !req(view.Name) || utf8.RuneCountInString(view.Name) > 80 || !receptionChoice(view.Panel, "queue", "appointments") || !receptionChoice(view.Sort, "queue", "slot", "arrival", "name") {
			return invalid
		}
		ids[view.ID] = true
		for key, value := range view.Filters {
			switch key {
			case "status":
				if !receptionChoice(value, "all", "expected", "waiting", "in_room", "post_consultation", "previous") && !(view.Panel == "appointments" && value == "scheduled") {
					return invalid
				}
			case "priority":
				if !receptionChoice(value, "all", "normal", "urgent") {
					return invalid
				}
			case "payment":
				if !receptionPaymentChoiceRead(actor) {
					return core.E("forbidden", 403)
				}
				if !receptionChoice(value, "all", "paid", "unpaid", "settled", "outstanding", "transfer_pending") {
					return invalid
				}
			case "preparation":
				if !receptionPreparationRead(actor) {
					return core.E("forbidden", 403)
				}
				if !receptionChoice(value, "all", "not_started", "incomplete", "complete") {
					return invalid
				}
			case "source":
				if !req(value) || utf8.RuneCountInString(value) > 100 {
					return invalid
				}
			case "fromTime", "toTime":
				if parsed, err := time.Parse("15:04", value); err != nil || parsed.Format("15:04") != value {
					return invalid
				}
			case "visitType":
				if value != "all" {
					config, err := schedule(r.Context(), s.e.DB)
					if err != nil {
						return err
					}
					if _, ok := config.Type(value); !ok {
						return invalid
					}
				}
			default:
				return invalid
			}
			if strings.TrimSpace(value) != value {
				return invalid
			}
		}
	}
	return nil
}
