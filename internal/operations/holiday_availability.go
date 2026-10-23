package operations

import (
	"database/sql"
	"errors"
	"net/http"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/holidays"
	"github.com/misktech/praxisrx/internal/workday"
)

func (s *Service) holidayRoutes(m *http.ServeMux, mw core.Middleware) {
	s.route(m, mw, "GET", "staff/holidays/availability", core.HolidayAvailabilityPermissions, s.holidayAvailability)
	s.route(m, mw, "GET", "guardian/holidays/availability", "", s.holidayAvailability)
}

func (s *Service) holidayAvailability(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	actor := core.ActorFrom(ctx)
	guardian := actor.Portal == "guardian"
	action := holidays.Action(r.URL.Query().Get("action"))
	if action == "" {
		action = holidays.ReceptionBooking
		if guardian {
			action = holidays.GuardianRequest
		}
	}
	if guardian && action != holidays.GuardianRequest {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	if !holidays.ValidAction(action) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	mode := r.URL.Query().Get("mode")
	if mode != "" && mode != "day" && mode != "timed" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	timed := mode == "timed" || r.URL.Query().Get("startAt") != ""
	from, err := time.Parse("2006-01-02", r.URL.Query().Get("from"))
	if err != nil || from.Year() < 1 {
		core.Fail(w, r, core.E("invalid_date", 400))
		return
	}
	to, err := time.Parse("2006-01-02", r.URL.Query().Get("to"))
	if err != nil || to.Before(from) || to.Sub(from) > 92*24*time.Hour {
		core.Fail(w, r, core.E("invalid_date", 400))
		return
	}
	if err = s.e.SyncWorkday(ctx); err != nil {
		core.Fail(w, r, err)
		return
	}
	tx, err := s.e.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	bookingRead := false
	if guardian {
		err = s.bookingGuardianAccountAuthority(ctx, tx, actor.ID)
	} else if actor.Portal == "staff" {
		var current core.Actor
		current, err = receptionStoredActor(ctx, tx, actor.ID)
		permission := core.ReadPermissionEntry(core.HolidayAvailabilityPermissions)
		if err == nil && (!canAny(actor, permission) || !canAny(current, permission) || current.Restricted) {
			err = core.E("forbidden", 403)
		}
		bookingPermission := core.ReadPermissionEntry("appointments.manage")
		bookingRead = canAny(actor, bookingPermission) && canAny(current, bookingPermission)
	} else {
		err = core.E("forbidden", 403)
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	c, err := schedule(ctx, tx)
	// An absent schedule has no holiday rules. Only this read may use the
	// empty calendar; booking commands still require their configured schedule.
	var configurationError *core.Error
	if errors.As(err, &configurationError) && configurationError.Code == "schedule_not_configured" {
		err = nil
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	calendar := holidayCalendar(c)
	now := s.e.Now()
	today := now.In(workday.Location()).Format("2006-01-02")
	operatingDay := today
	if saved, e := core.ReadWorkday(ctx, tx, now); e != nil {
		core.Fail(w, r, e)
		return
	} else if saved != nil {
		operatingDay = saved.Day
	}
	basis := calendar.DayBasis
	if basis == "" {
		basis = "workday"
	}
	if c.Workday == nil {
		basis = "calendar"
	}
	days := []map[string]any{}
	byDay := map[string]map[string]any{}
	for day := from; !day.After(to); day = day.AddDate(0, 0, 1) {
		key := day.Format("2006-01-02")
		result, e := calendar.Evaluate(key)
		if e == nil && timed {
			result, e = s.holidayCivilDayResult(ctx, tx, c, key)
		}
		if e != nil {
			core.Fail(w, r, core.E("invalid_schedule", 409))
			return
		}
		item := map[string]any{"date": key, "holiday": result.Holiday, "allowed": result.Allowed[action]}
		if !guardian {
			names := []string{}
			for _, match := range result.Matches {
				names = append(names, match.Name)
			}
			item["holidayNames"], item["actions"] = names, result.Allowed
			if bookingRead {
				item["bookingCount"], item["appointments"] = 0, []map[string]any{}
			}
		}
		days = append(days, item)
		byDay[key] = item
	}
	if bookingRead {
		// Only the bounded preview range is read; no patient data is sent to guardians.
		start, _ := workday.Civil(from.AddDate(0, 0, -2).Format("2006-01-02"), "00:00")
		end, _ := workday.Civil(to.AddDate(0, 0, 3).Format("2006-01-02"), "00:00")
		appointments, e := rows(ctx, tx, `SELECT a.id,p.name AS patient_name,COALESCE(bp.booking_day,'') AS booking_day,a.start_at,a.end_at FROM appointments a JOIN patients p ON p.id=a.patient_id LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id WHERE a.status='scheduled' AND a.arrived_at IS NULL AND ((bp.booking_day>=? AND bp.booking_day<=?) OR (a.start_at<>'' AND julianday(a.start_at)>=julianday(?) AND julianday(a.start_at)<julianday(?))) ORDER BY COALESCE(bp.booking_day,a.start_at),a.id`, from.Format("2006-01-02"), to.Format("2006-01-02"), core.Time(start), core.Time(end))
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		for _, appointment := range appointments {
			day, _ := appointment["bookingDay"].(string)
			affected := map[string]bool{}
			if day != "" {
				affected[day] = true
			}
			if startRaw, _ := appointment["startAt"].(string); startRaw != "" {
				at, e := timeValue(startRaw)
				if e != nil {
					core.Fail(w, r, e)
					return
				}
				until, e := timeValue(appointment["endAt"].(string))
				if e != nil || !until.After(at) || until.Sub(at) > 31*24*time.Hour {
					core.Fail(w, r, core.E("invalid_input", 400))
					return
				}
				for cursor := at; cursor.Before(until); {
					key, next, e := s.holidayDayAt(ctx, tx, c, cursor)
					if e != nil {
						core.Fail(w, r, e)
						return
					}
					affected[key] = true
					if !next.After(cursor) {
						core.Fail(w, r, core.E("invalid_schedule", 409))
						return
					}
					cursor = next
				}
			}
			for key := range affected {
				if item := byDay[key]; item != nil && item["holiday"] == true {
					item["bookingCount"] = item["bookingCount"].(int) + 1
					if item["bookingCount"].(int) <= 50 {
						item["appointments"] = append(item["appointments"].([]map[string]any), appointment)
					}
				}
			}
		}
	}
	response := map[string]any{"action": action, "dayBasis": basis, "workdayConfigured": c.Workday != nil, "today": today, "operatingDay": operatingDay, "days": days}
	if startRaw := r.URL.Query().Get("startAt"); startRaw != "" {
		start, e := timeValue(startRaw)
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		end := start.Add(time.Nanosecond)
		if raw := r.URL.Query().Get("endAt"); raw != "" {
			end, e = timeValue(raw)
		} else if kind := r.URL.Query().Get("visitType"); kind != "" {
			priority := r.URL.Query().Get("priority")
			if priority == "" {
				priority = "normal"
			}
			var duration int
			_, duration, _, e = visitPrice(c, kind, priority)
			end = start.Add(time.Duration(duration) * time.Minute)
		}
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		denied, e := s.holidayIntervalResult(ctx, tx, c, action, start, end)
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		interval := map[string]any{"allowed": denied == nil}
		if denied != nil {
			interval["day"] = denied.Date
			if !guardian {
				names := []string{}
				for _, match := range denied.Matches {
					names = append(names, match.Name)
				}
				interval["holidayNames"] = names
			}
		}
		response["interval"] = interval
	}
	core.Reply(w, 200, response)
}
