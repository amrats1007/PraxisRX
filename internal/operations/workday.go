package operations

import (
	"context"
	"database/sql"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

// Callers reconcile before opening a read transaction. Commands already do so
// under Engine's write lock; this helper only reads that saved snapshot.
func (s *Service) operatingWindow(ctx context.Context, q queryer) (string, time.Time, time.Time, error) {
	now := s.operationTime(q)
	w, err := core.ReadWorkday(ctx, q, now)
	if err != nil {
		return "", time.Time{}, time.Time{}, err
	}
	if w != nil {
		start, err := timeValue(w.StartsAt)
		if err != nil {
			return "", time.Time{}, time.Time{}, err
		}
		next, err := timeValue(w.NextDayAt)
		if err != nil {
			return "", time.Time{}, time.Time{}, err
		}
		loc, err := time.LoadLocation("Africa/Cairo")
		if err != nil {
			return "", time.Time{}, time.Time{}, err
		}
		return w.Day, start.In(loc), next.In(loc), nil
	}
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return "", time.Time{}, time.Time{}, err
	}
	day := now.In(loc).Format("2006-01-02")
	start, err := clinicDay(day)
	if err != nil {
		return "", time.Time{}, time.Time{}, err
	}
	next, err := nextClinicDay(start)
	return day, start, next, err
}

func (s *Service) operationTime(q queryer) time.Time {
	if tx, ok := q.(*sql.Tx); ok {
		return s.e.CommandTime(tx)
	}
	return s.e.Now()
}

func (s *Service) calendarDay() (string, error) {
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return "", err
	}
	return s.e.Now().In(loc).Format("2006-01-02"), nil
}
