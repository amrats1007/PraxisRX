package app

import (
	"database/sql"
	"errors"
	"io"
	"mime"
	"net/http"
	"path/filepath"
	"strings"
	"unicode"

	"github.com/misktech/praxisrx/internal/core"
)

// A guardian attaches report files to the external results of a booking
// request. Each file is staged first, by its uploader for one linked patient,
// and the request links it when sent. Only that guardian and the clinic staff
// who review booking requests may read it. Once reception records the
// patient's arrival from that request, staff who read the visit's results
// may read the files of its results too.
func (a *App) registerBookingRequestFiles() {
	mw := a.Auth.Middleware
	a.mux.Handle("POST /api/v1/guardian/booking-requests/files", mw("", a.uploadBookingRequestFile))
	a.mux.Handle("GET /api/v1/guardian/booking-requests/files/{id}", mw("", a.downloadBookingRequestFile))
	a.mux.Handle("GET /api/v1/staff/booking-requests/files/{id}", mw(core.ReadPermissionEntry("appointments.review|clinical.read|results.capture"), a.downloadBookingRequestFile))
}

// Unsent files a guardian may hold at once; abandoned drafts stop there.
const maxStagedBookingRequestFiles = 60

func bookingRequestFilePatient(r *http.Request, q core.AccessQueryer, guardian, patient string) error {
	var allowed bool
	err := q.QueryRowContext(r.Context(), `SELECT EXISTS(SELECT 1 FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.guardian_id=? AND b.patient_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1 AND u.portal='guardian')`, guardian, patient).Scan(&allowed)
	if err != nil {
		return err
	}
	if !allowed {
		return core.E("not_found", 404)
	}
	return nil
}

func (a *App) uploadBookingRequestFile(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if user.Portal != "guardian" {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 26<<20)
	if err := r.ParseMultipartForm(26 << 20); err != nil {
		core.Fail(w, r, core.E("attachment_size", 400))
		return
	}
	defer r.MultipartForm.RemoveAll()
	patient := strings.TrimSpace(r.FormValue("patientId"))
	file, header, err := r.FormFile("file")
	if patient == "" || len(patient) > 200 || err != nil {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	defer file.Close()
	raw, err := io.ReadAll(io.LimitReader(file, 25<<20+1))
	if err != nil {
		core.Fail(w, r, core.E("attachment_size", 400))
		return
	}
	media, content, err := validateUploadedFile(r.Context(), raw)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	name := strings.Map(func(ch rune) rune {
		if unicode.IsControl(ch) {
			return -1
		}
		return ch
	}, filepath.Base(header.Filename))
	if name == "" || name == "." || len(name) > 200 {
		name = "document"
	}
	if err = bookingRequestFilePatient(r, a.Engine.DB, user.ID, patient); err != nil {
		core.Fail(w, r, err)
		return
	}
	ctx := core.WithCommandAuthorization(r.Context(), func(tx *sql.Tx) error {
		return bookingRequestFilePatient(r, tx, user.ID, patient)
	})
	payload := map[string]any{"patientId": patient, "name": name, "hash": ContentHash(content)}
	result, err := a.Engine.Command(ctx, user, core.Key(r), "booking_request.file", patient, payload, func(tx *sql.Tx) (any, error) {
		var staged int
		if err := tx.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM booking_request_files WHERE guardian_id=? AND request_id IS NULL`, user.ID).Scan(&staged); err != nil {
			return nil, err
		}
		if staged >= maxStagedBookingRequestFiles {
			return nil, core.E("too_many_files", 409)
		}
		key, err := a.Vault.Put(content)
		if err != nil {
			return nil, err
		}
		id := core.ID()
		if _, err = tx.ExecContext(r.Context(), `INSERT INTO booking_request_files(id,patient_id,guardian_id,name,media_type,size,blob_key,created_at) VALUES(?,?,?,?,?,?,?,?)`, id, patient, user.ID, name, media, len(content), key, core.Time(a.Engine.Now())); err != nil {
			return nil, err
		}
		return map[string]any{"id": id, "name": name, "mediaType": media, "size": len(content)}, nil
	})
	core.Handle(w, r, result, err)
}

// bookingRequestFileAccess lets the uploading guardian read a file while the
// patient stays linked, and staff read only files already sent with a request.
func bookingRequestFileAccess(r *http.Request, q core.AccessQueryer, user core.Actor, id string) (name, media, blob string, err error) {
	var patient, guardian string
	var request sql.NullString
	err = q.QueryRowContext(r.Context(), `SELECT patient_id,guardian_id,request_id,name,media_type,blob_key FROM booking_request_files WHERE id=?`, id).Scan(&patient, &guardian, &request, &name, &media, &blob)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", "", core.E("not_found", 404)
	}
	if err != nil {
		return "", "", "", err
	}
	switch user.Portal {
	case "guardian":
		if guardian != user.ID {
			return "", "", "", core.E("not_found", 404)
		}
		err = bookingRequestFilePatient(r, q, guardian, patient)
	case "staff":
		if !request.Valid {
			err = core.E("not_found", 404)
			break
		}
		if core.CanAny(user, core.ReadPermissionEntry("appointments.review")) {
			break
		}
		// Results readers see only files of a request a visit was registered from.
		var arrived bool
		if err = q.QueryRowContext(r.Context(), `SELECT EXISTS(SELECT 1 FROM visit_intake_sources s JOIN visits v ON v.id=s.visit_id WHERE s.request_id=? AND v.patient_id=?)`, request.String, patient).Scan(&arrived); err == nil && !arrived {
			err = core.E("not_found", 404)
		}
	default:
		err = core.E("forbidden", 403)
	}
	return name, media, blob, err
}

func (a *App) downloadBookingRequestFile(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	id := r.PathValue("id")
	name, media, blob, err := bookingRequestFileAccess(r, a.Engine.DB, user, id)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	ctx := core.WithCommandAuthorization(r.Context(), func(tx *sql.Tx) error {
		_, _, _, err := bookingRequestFileAccess(r, tx, user, id)
		return err
	})
	if err = a.Engine.AuditAccess(ctx, user, nil, nil, "data.download", "booking-request-file:"+id); err != nil {
		core.Fail(w, r, err)
		return
	}
	content, err := a.Vault.Get(blob)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", media)
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Write(content)
}
