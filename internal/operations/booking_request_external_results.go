package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
)

// BookingExternalResult is an external test result as the guardian reported
// it with a booking request, in the shape reception records external results.
// It is the guardian's account for the clinic to read, never a clinical record.
type BookingExternalResult struct {
	Name        string                  `json:"name"`
	Category    string                  `json:"category"`
	TestDate    string                  `json:"testDate"`
	Source      string                  `json:"source"`
	Provider    string                  `json:"provider"`
	Result      string                  `json:"result"`
	Attachments []BookingRequestFileRef `json:"attachments"`
}

// BookingRequestFileRef names a report file the guardian attached to a result.
type BookingRequestFileRef struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	MediaType string `json:"mediaType"`
	Size      int64  `json:"size"`
}

// Only the guardian who submitted a request can see its details on a
// confirmed booking. Other verified guardians can still see the appointment.
func addGuardianAppointmentRequestDetails(ctx context.Context, q queryer, guardian string, appointments []map[string]any) error {
	if len(appointments) == 0 {
		return nil
	}
	byID := make(map[string]map[string]any, len(appointments))
	args := []any{guardian}
	for _, appointment := range appointments {
		id := appointment["id"].(string)
		byID[id] = appointment
		args = append(args, id)
	}
	cursor, err := q.QueryContext(ctx, `SELECT r.id,r.appointment_id,r.chief_complaint,r.notes`+bookingRequestFrom+`
 WHERE r.guardian_id=? AND r.status='approved' AND a.patient_id=r.patient_id AND a.actor_id=r.guardian_id AND a.source='guardian'
 AND EXISTS(SELECT 1 FROM bindings b WHERE b.patient_id=r.patient_id AND b.guardian_id=r.guardian_id AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'')
 AND r.appointment_id IN (`+placeholders(len(appointments))+`)`, args...)
	if err != nil {
		return err
	}
	requests := []BookingRequest{}
	for cursor.Next() {
		var request BookingRequest
		if err := cursor.Scan(&request.ID, &request.AppointmentID, &request.ChiefComplaint, &request.Notes); err != nil {
			cursor.Close()
			return err
		}
		requests = append(requests, request)
	}
	err = cursor.Err()
	cursor.Close()
	if err != nil {
		return err
	}
	if err = loadBookingExternalResults(ctx, q, requests); err != nil {
		return err
	}
	for _, request := range requests {
		appointment := byID[request.AppointmentID]
		appointment["chiefComplaint"] = request.ChiefComplaint
		appointment["guardianRequestNotes"] = request.Notes
		if len(request.TestResults) > 0 {
			appointment["testResults"] = request.TestResults
		}
	}
	return nil
}

type bookingExternalResultInput struct {
	Name          string   `json:"name"`
	Category      string   `json:"category"`
	TestDate      string   `json:"testDate"`
	Source        string   `json:"source"`
	Provider      string   `json:"provider"`
	Result        string   `json:"result"`
	AttachmentIDs []string `json:"attachmentIds,omitempty"`
}

const (
	maxBookingExternalResults = 20
	maxBookingResultFiles     = 10
)

func bookingResultCategories(ctx context.Context, q queryer) ([]string, error) {
	var raw string
	var catalog config.ClinicalMasters
	if err := q.QueryRowContext(ctx, `SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&raw); err == nil {
		if err = json.Unmarshal([]byte(raw), &catalog); err != nil {
			return nil, err
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	categories := []string{"laboratory", "imaging"}
	seen := map[string]bool{"laboratory": true, "imaging": true, "other": true}
	add := func(value string) {
		if value = strings.TrimSpace(value); value != "" && !seen[value] {
			seen[value] = true
			categories = append(categories, value)
		}
	}
	for _, category := range catalog.InvestigationCategories {
		add(category)
	}
	for _, item := range catalog.Investigations {
		add(item.Category)
	}
	return append(categories, "other"), nil
}

// cleanBookingExternalResults trims and checks the guardian's reported results.
// Like reception capture, a result needs a test name and a category, and
// states its outcome as text, attached report files, or both. A test date,
// when given, is a real calendar day no later than today in clinic time.
func cleanBookingExternalResults(ctx context.Context, q queryer, in []bookingExternalResultInput, today string, saved []BookingExternalResult) ([]bookingExternalResultInput, error) {
	if len(in) > maxBookingExternalResults {
		return nil, core.E("invalid_input", 400)
	}
	if len(in) == 0 {
		return nil, nil
	}
	categories, err := bookingResultCategories(ctx, q)
	if err != nil {
		return nil, err
	}
	allowed := make(map[string]bool, len(categories)+len(saved))
	for _, category := range categories {
		allowed[category] = true
	}
	for _, entry := range saved {
		allowed[entry.Category] = true
	}
	seen := map[string]bool{}
	out := make([]bookingExternalResultInput, 0, len(in))
	for _, entry := range in {
		entry.Name = strings.TrimSpace(entry.Name)
		entry.Category = strings.TrimSpace(entry.Category)
		entry.TestDate = strings.TrimSpace(entry.TestDate)
		entry.Source = strings.TrimSpace(entry.Source)
		entry.Provider = strings.TrimSpace(entry.Provider)
		entry.Result = strings.TrimSpace(entry.Result)
		if entry.Name == "" || len(entry.Name) > 200 || !allowed[entry.Category] || len(entry.Category) > 200 || len(entry.Source) > 200 || len(entry.Provider) > 200 || len(entry.Result) > 4000 || len(entry.TestDate) > 10 || len(entry.AttachmentIDs) > maxBookingResultFiles {
			return nil, core.E("invalid_input", 400)
		}
		for _, id := range entry.AttachmentIDs {
			if id == "" || len(id) > 200 || seen[id] {
				return nil, core.E("invalid_input", 400)
			}
			seen[id] = true
		}
		if entry.Result == "" && len(entry.AttachmentIDs) == 0 {
			return nil, core.E("result_content_required", 400)
		}
		if entry.TestDate != "" {
			parsed, err := time.Parse("2006-01-02", entry.TestDate)
			if err != nil || parsed.Format("2006-01-02") != entry.TestDate {
				return nil, core.E("invalid_input", 400)
			}
			if entry.TestDate > today {
				return nil, core.E("future_test_date", 400)
			}
		}
		out = append(out, entry)
	}
	return out, nil
}

// saveBookingExternalResults stores the results of a new request and links
// each attached file. Only a file the same guardian staged for this patient
// and has not yet sent with another request may be linked.
func saveBookingExternalResults(ctx context.Context, tx *sql.Tx, request, patient, guardian, stamp string, results []bookingExternalResultInput) error {
	for i, entry := range results {
		id := core.ID()
		if _, err := tx.ExecContext(ctx, `INSERT INTO booking_request_external_results(id,request_id,position,name,category,test_date,source,provider,result,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`, id, request, i+1, entry.Name, entry.Category, entry.TestDate, entry.Source, entry.Provider, entry.Result, stamp); err != nil {
			return err
		}
		for _, file := range entry.AttachmentIDs {
			linked, err := tx.ExecContext(ctx, `UPDATE booking_request_files SET request_id=?,result_id=? WHERE id=? AND patient_id=? AND guardian_id=? AND request_id IS NULL`, request, id, file, patient, guardian)
			if err != nil {
				return err
			}
			count, err := linked.RowsAffected()
			if err != nil {
				return err
			}
			if count != 1 {
				return core.E("booking_request_file_unavailable", 409)
			}
		}
	}
	return nil
}

// Replace the report rows in the same transaction as the request edit. Kept
// files are relinked to the replacement rows; files on other requests remain
// linked there and cannot be used by this edit.
func replaceBookingExternalResults(ctx context.Context, tx *sql.Tx, request BookingRequest, stamp string, results []bookingExternalResultInput) error {
	retained := make(map[string]bool)
	for _, entry := range results {
		for _, id := range entry.AttachmentIDs {
			retained[id] = true
		}
	}
	for _, entry := range request.TestResults {
		for _, file := range entry.Attachments {
			if !retained[file.ID] {
				if _, err := tx.ExecContext(ctx, `DELETE FROM booking_request_files WHERE request_id=? AND id=?`, request.ID, file.ID); err != nil {
					return err
				}
			}
		}
	}
	if _, err := tx.ExecContext(ctx, `UPDATE booking_request_files SET request_id=NULL,result_id=NULL WHERE request_id=?`, request.ID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM booking_request_external_results WHERE request_id=?`, request.ID); err != nil {
		return err
	}
	return saveBookingExternalResults(ctx, tx, request.ID, request.PatientID, request.GuardianID, stamp, results)
}

// loadBookingExternalResults fills each request's reported results in order,
// with the files attached to each.
func loadBookingExternalResults(ctx context.Context, q queryer, rows []BookingRequest) error {
	if len(rows) == 0 {
		return nil
	}
	index := make(map[string]int, len(rows))
	args := make([]any, 0, len(rows))
	marks := make([]string, 0, len(rows))
	for i := range rows {
		rows[i].TestResults = []BookingExternalResult{}
		index[rows[i].ID] = i
		args = append(args, rows[i].ID)
		marks = append(marks, "?")
	}
	in := "(" + strings.Join(marks, ",") + ")"
	cursor, err := q.QueryContext(ctx, `SELECT id,request_id,name,category,test_date,source,provider,result FROM booking_request_external_results WHERE request_id IN `+in+` ORDER BY request_id,position`, args...)
	if err != nil {
		return err
	}
	type slot struct{ row, result int }
	results := map[string]slot{}
	for cursor.Next() {
		var id, request string
		var entry BookingExternalResult
		if err = cursor.Scan(&id, &request, &entry.Name, &entry.Category, &entry.TestDate, &entry.Source, &entry.Provider, &entry.Result); err != nil {
			cursor.Close()
			return err
		}
		i, ok := index[request]
		if !ok {
			continue
		}
		entry.Attachments = []BookingRequestFileRef{}
		rows[i].TestResults = append(rows[i].TestResults, entry)
		results[id] = slot{i, len(rows[i].TestResults) - 1}
	}
	err = cursor.Err()
	cursor.Close()
	if err != nil || len(results) == 0 {
		return err
	}
	files, err := q.QueryContext(ctx, `SELECT f.result_id,f.id,f.name,f.media_type,f.size FROM booking_request_files f WHERE f.request_id IN `+in+` ORDER BY f.created_at,f.id`, args...)
	if err != nil {
		return err
	}
	defer files.Close()
	for files.Next() {
		var result string
		var file BookingRequestFileRef
		if err = files.Scan(&result, &file.ID, &file.Name, &file.MediaType, &file.Size); err != nil {
			return err
		}
		if at, ok := results[result]; ok {
			entry := &rows[at.row].TestResults[at.result]
			entry.Attachments = append(entry.Attachments, file)
		}
	}
	return files.Err()
}
