package operations

import (
	"encoding/base64"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"unicode/utf8"
)

type patientCursor struct {
	CreatedAt string `json:"at"`
	ID        string `json:"id"`
}

// Cursor is a bounded ordering coordinate, never an authorization token. The
// normal registry permission and canonical-patient filter apply on every page.
func (s *Service) patientsCursor(w http.ResponseWriter, r *http.Request) {
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if offset != 0 || r.URL.Query().Get("search") != "" {
		core.Fail(w, r, core.E("invalid_page", 400))
		return
	}
	statement := "SELECT p.*," + patientNumberFields + "," + patientGuardianPresenceFields + " FROM patients p WHERE p.canonical_id IS NULL"
	args := []any{}
	if token := r.URL.Query().Get("cursor"); token != "" {
		if len(token) > 768 {
			core.Fail(w, r, core.E("invalid_page", 400))
			return
		}
		raw, err := base64.RawURLEncoding.DecodeString(token)
		var after patientCursor
		if len(token) > 768 || err != nil || json.Unmarshal(raw, &after) != nil || after.ID == "" || after.CreatedAt == "" || len(after.ID) > 128 || len(after.CreatedAt) > 128 || !utf8.ValidString(after.ID+after.CreatedAt) {
			core.Fail(w, r, core.E("invalid_page", 400))
			return
		}
		statement += " AND (p.created_at,p.id)<(?,?)"
		args = append(args, after.CreatedAt, after.ID)
	}
	statement += " ORDER BY p.created_at DESC,p.id DESC LIMIT ?"
	args = append(args, limit+1)
	out, err := rows(r.Context(), s.e.DB, statement, args...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	more := len(out) > limit
	if more {
		out = out[:limit]
	}
	if more && len(out) > 0 {
		last := out[len(out)-1]
		coordinate := patientCursor{CreatedAt: last["createdAt"].(string), ID: last["id"].(string)}
		encoded, _ := json.Marshal(coordinate)
		w.Header().Set("X-Next-Cursor", base64.RawURLEncoding.EncodeToString(encoded))
	}
	core.SetPageHeaders(w, limit, 0, more)
	core.Reply(w, 200, out)
}
