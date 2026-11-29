package operations

import (
	"context"
	"database/sql"
	"strings"
	"time"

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

// Guardians choose among the built-in categories; the clinic's own catalog
// categories are a staff concern.
var bookingResultCategories = map[string]bool{"laboratory": true, "imaging": true, "other": true}

// cleanBookingExternalResults trims and checks the guardian's reported results.
// Like reception capture, a result needs a test name and a category, and
// states its outcome as text, attached report files, or both. A test date,
// when given, is a real calendar day no later than today in clinic time.
func cleanBookingExternalResults(in []bookingExternalResultInput, today string) ([]bookingExternalResultInput, error) {
	if len(in) > maxBookingExternalResults {
		return nil, core.E("invalid_input", 400)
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
		if entry.Name == "" || len(entry.Name) > 200 || !bookingResultCategories[entry.Category] || len(entry.Source) > 200 || len(entry.Provider) > 200 || len(entry.Result) > 4000 || len(entry.TestDate) > 10 || len(entry.AttachmentIDs) > maxBookingResultFiles {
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
