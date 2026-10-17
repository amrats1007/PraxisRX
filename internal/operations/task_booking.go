package operations

import (
	"database/sql"
	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
)

type taskBookingInput struct {
	PaymentMode      *string `json:"paymentMode,omitempty"`
	TransferType     string  `json:"transferType,omitempty"`
	Version          int64   `json:"version"`
	StartAt          string  `json:"startAt"`
	VisitType        string  `json:"visitType"`
	Priority         string  `json:"priority"`
	Source           string  `json:"source,omitempty"`
	Notes            string  `json:"notes,omitempty"`
	CapacityOverride bool    `json:"capacityOverride,omitempty"`
}

func (s *Service) bookTask(w http.ResponseWriter, r *http.Request) {
	actor := core.ActorFrom(r.Context())
	if !actor.Can("tasks.manage") || !actor.Can("appointments.manage") {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	var in taskBookingInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	if in.Version < 1 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	id := r.PathValue("id")
	c := clinic.New(s.e)
	ctx := receptionCommandAuthority(r.Context(), actor, "tasks.manage", "tasks.manage", "appointments.manage")
	ctx = core.WithCommandAuthorization(ctx, func(tx *sql.Tx) error { return c.AuthorizeTaskBookingTx(ctx, tx, id, in.Version) })
	s.command(w, r.WithContext(ctx), "task.book", id, in, func(tx *sql.Tx) (any, error) {
		task, err := c.FollowupTaskTx(ctx, tx, id, in.Version)
		if err != nil {
			return nil, err
		}
		source := in.Source
		if source == "" {
			source = "staff"
		}
		appointment, err := s.reserveTx(ctx, tx, actor, appointmentInput{PatientID: task.PatientID, StartAt: in.StartAt, VisitType: in.VisitType, Priority: in.Priority, Source: source, Notes: in.Notes, PaymentMode: in.PaymentMode, TransferType: in.TransferType, CapacityOverride: in.CapacityOverride}, reservationOptions{})
		if err != nil {
			return nil, err
		}
		if err = c.CompleteTaskBookingTx(ctx, tx, id, appointment["id"].(string)); err != nil {
			return nil, err
		}
		current, err := one(ctx, tx, "SELECT * FROM tasks WHERE id=?", id)
		if err != nil {
			return nil, err
		}
		return map[string]any{"task": current, "appointment": appointment}, nil
	})
}
