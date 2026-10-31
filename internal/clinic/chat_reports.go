package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	_ "time/tzdata"
)

func (s *Service) registerChatReports(mux *http.ServeMux, mw core.Middleware) {
	s.route(mux, mw, "GET", "staff/chat/staff", "chat.use", false, s.staffChatRecipients)
	s.route(mux, mw, "GET", "guardian/chat/recipients", "chat.use", true, s.recipients)
	s.route(mux, mw, "GET", "staff/chat/recipients", "chat.use", false, s.familyRecipients)
	for _, portal := range []string{"staff", "guardian"} {
		guardian := portal == "guardian"
		s.route(mux, mw, "GET", portal+"/chat", "chat.use", guardian, s.threads)
		s.route(mux, mw, "GET", portal+"/chat/{id}", "chat.use", guardian, s.familyThread)
		s.route(mux, mw, "POST", portal+"/chat", "chat.use", guardian, s.createThread)
		s.route(mux, mw, "GET", portal+"/chat/{id}/messages", "chat.use", guardian, s.messages)
		s.route(mux, mw, "POST", portal+"/chat/{id}/messages", "chat.use", guardian, s.message)
	}
	s.route(mux, mw, "POST", "staff/chat/{id}/save-clinical", "clinical.write", false, s.saveClinical)
	s.route(mux, mw, "GET", "staff/reports", "reports.read", false, s.reports)
	s.route(mux, mw, "GET", "staff/reports/collections", "reports.read", false, s.collections)
	s.route(mux, mw, "GET", "staff/reports/collections/export", "reports.read", false, s.collectionsExport)
	s.route(mux, mw, "GET", "staff/clinic-settings", "clinical.read", false, func(w http.ResponseWriter, r *http.Request) {
		list, err := rows(r.Context(), s.E.DB, "SELECT key,value,version,updated_at FROM settings WHERE key IN ('clinic','schedule','vitals') ORDER BY key")
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		out := map[string]any{}
		for _, item := range list {
			var v any
			if err := json.Unmarshal([]byte(item["value"].(string)), &v); err != nil {
				core.Fail(w, r, core.E("settings_invalid", 409))
				return
			}
			out[item["key"].(string)] = v
		}
		core.Reply(w, 200, out)
	})
}
func (s *Service) staffChatRecipients(w http.ResponseWriter, r *http.Request) {
	out, err := pageRows(w, r, s.E.DB, "SELECT id,name FROM users WHERE portal='staff' AND active=1 AND must_change=0 AND id<>? ORDER BY name,id", core.ActorFrom(r.Context()).ID)
	core.Handle(w, r, out, err)
}
func (s *Service) recipients(w http.ResponseWriter, r *http.Request) {
	patient := r.URL.Query().Get("patientId")
	if !required(patient) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	tx, err := s.E.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	if err := binding(r.Context(), tx, core.ActorFrom(r.Context()), patient); err != nil {
		core.Fail(w, r, err)
		return
	}
	staff, err := rows(r.Context(), tx, "SELECT id,name,permissions FROM users WHERE portal='staff' AND active=1 AND must_change=0 ORDER BY created_at DESC,id DESC")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out := []map[string]any{}
	for _, member := range staff {
		var permissions []string
		if json.Unmarshal([]byte(member["permissions"].(string)), &permissions) != nil {
			continue
		}
		actor := core.Actor{ID: member["id"].(string), Portal: "staff", Permissions: permissions}
		if err := core.ApplyApplicationAccess(r.Context(), tx, &actor); err != nil {
			core.Fail(w, r, err)
			return
		}
		if core.CanAny(actor, "chat.use|chat.create") {
			out = append(out, map[string]any{"id": member["id"], "name": member["name"]})
		}
	}
	more := offset < len(out) && len(out)-offset > limit
	if offset >= len(out) {
		out = []map[string]any{}
	} else {
		out = out[offset:]
		if len(out) > limit {
			out = out[:limit]
		}
	}
	core.SetPageHeaders(w, limit, offset, more)
	core.Reply(w, 200, out)
}
func threadAccess(ctx context.Context, q queryer, a core.Actor, id string) (string, error) {
	var patient string
	err := q.QueryRowContext(ctx, "SELECT COALESCE(t.patient_id,'') FROM chat_threads t JOIN chat_members m ON m.thread_id=t.id JOIN users u ON u.id=m.user_id WHERE t.id=? AND m.user_id=? AND u.active=1", id, a.ID).Scan(&patient)
	if errors.Is(err, sql.ErrNoRows) {
		return "", core.E("not_found", 404)
	}
	if err != nil {
		return "", err
	}
	if a.Portal == "guardian" {
		if patient == "" {
			return "", core.E("not_found", 404)
		}
		if err = binding(ctx, q, a, patient); err != nil {
			return "", err
		}
	}
	return patient, nil
}
func (s *Service) threads(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	where, args := "m.user_id=?", []any{a.ID}
	if a.Portal == "guardian" {
		where += " AND EXISTS(SELECT 1 FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.guardian_id=? AND b.patient_id=t.patient_id AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1)"
		args = append(args, a.ID)
	}
	if patient := r.URL.Query().Get("patientId"); patient != "" {
		if a.Portal == "guardian" {
			where += " AND t.patient_id=?"
		} else {
			root, err := staffFamilyRoot(r.Context(), s.E.DB, patient)
			if err != nil {
				core.Fail(w, r, err)
				return
			}
			patient = root
			where += " AND t.patient_id IN " + staffPatientFamily
		}
		args = append(args, patient)
	}
	// No chat_threads visit column exists. Do not advertise a silently ignored
	// visit filter; patient-scoped authorized correspondence covers the child.
	if r.URL.Query().Get("visitId") != "" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	out, err := pageRows(w, r, s.E.DB, "SELECT t.* FROM chat_threads t JOIN chat_members m ON m.thread_id=t.id JOIN users own ON own.id=m.user_id AND own.active=1 WHERE "+where+" ORDER BY t.created_at DESC,t.id DESC", args...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	visible := []map[string]any{}
	for _, thread := range out {
		if _, err = threadAccess(r.Context(), s.E.DB, a, thread["id"].(string)); err != nil {
			var domain *core.Error
			if errors.As(err, &domain) && domain.Status == 404 {
				continue
			}
			core.Fail(w, r, err)
			return
		}
		members, err := rows(r.Context(), s.E.DB, "SELECT u.id,u.name,u.portal FROM chat_members m JOIN users u ON u.id=m.user_id WHERE m.thread_id=? AND u.active=1 ORDER BY u.name,u.id", thread["id"])
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		thread["members"] = members
		visible = append(visible, thread)
	}
	core.Reply(w, 200, visible)
}
func (s *Service) createThread(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Title      string   `json:"title"`
		PatientID  string   `json:"patientId"`
		GuardianID string   `json:"guardianId"`
		MemberIDs  []string `json:"memberIds"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.ActorFrom(r.Context())
	ctx := core.WithCommandAuthorization(r.Context(), func(tx *sql.Tx) error {
		return chatCreateAuthority(r.Context(), tx, a, core.Key(r), in.PatientID, in.GuardianID, in.MemberIDs)
	})
	r = r.WithContext(ctx)
	s.command(w, r, "chat.create", in.PatientID, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		a := core.ActorFrom(ctx)
		if !required(in.Title) || len(in.Title) > 200 || len(in.MemberIDs) > 100 {
			return nil, core.E("invalid_input", 400)
		}
		if in.PatientID != "" {
			if err := visitPatient(ctx, tx, in.PatientID, ""); err != nil {
				return nil, err
			}
		}
		guardian := in.GuardianID
		if a.Portal == "guardian" {
			if guardian != "" && guardian != a.ID {
				return nil, core.E("forbidden", 403)
			}
			guardian = a.ID
			if err := binding(ctx, tx, a, in.PatientID); err != nil {
				return nil, err
			}
		}
		members := map[string]bool{a.ID: true}
		for _, id := range in.MemberIDs {
			members[id] = true
		}
		if guardian != "" {
			members[guardian] = true
		}
		var staffCount int
		for id := range members {
			member, active, err := chatMemberActor(ctx, tx, id)
			if errors.Is(err, sql.ErrNoRows) {
				return nil, core.E("invalid_member", 400)
			}
			if err != nil {
				return nil, err
			}
			if !active {
				return nil, core.E("invalid_member", 400)
			}
			if member.Portal == "guardian" {
				if guardian != id || in.PatientID == "" {
					return nil, core.E("invalid_member", 400)
				}
				if err = binding(ctx, tx, member, in.PatientID); err != nil {
					return nil, err
				}
			} else {
				staffCount++
				if id != a.ID {
					if !core.CanAny(member, "chat.use|chat.create") {
						return nil, core.E("invalid_member", 400)
					}
				}
			}
		}
		if a.Portal == "guardian" && staffCount == 0 {
			return nil, core.E("staff_recipient_required", 400)
		}
		id := core.ID()
		if _, err := tx.ExecContext(ctx, "INSERT INTO chat_threads(id,title,guardian_id,patient_id,created_by,created_at) VALUES(?,?,?,?,?,?)", id, in.Title, nullable(guardian), nullable(in.PatientID), a.ID, s.stamp()); err != nil {
			return nil, err
		}
		for member := range members {
			if _, err := tx.ExecContext(ctx, "INSERT INTO chat_members(thread_id,user_id) VALUES(?,?)", id, member); err != nil {
				return nil, err
			}
		}
		return map[string]any{"id": id}, nil
	})
}
func (s *Service) messages(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, err := threadAccess(r.Context(), s.E.DB, core.ActorFrom(r.Context()), id); err != nil {
		core.Fail(w, r, err)
		return
	}
	where, args := "thread_id=?", []any{id}
	if message := r.URL.Query().Get("messageId"); message != "" {
		where += " AND m.id=?"
		args = append(args, message)
	}
	out, err := pageRows(w, r, s.E.DB, "SELECT m.id,m.thread_id,m.actor_id,u.name AS actor_name,m.body,m.created_at FROM messages m JOIN users u ON u.id=m.actor_id WHERE "+where+" ORDER BY m.created_at DESC,m.id DESC", args...)
	core.Handle(w, r, out, err)
}
func (s *Service) message(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Body string `json:"body"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "chat.message", id, in, func(tx *sql.Tx) (any, error) {
		if !required(in.Body) || len(in.Body) > 20000 {
			return nil, core.E("invalid_input", 400)
		}
		a := core.ActorFrom(r.Context())
		patient, guardian, err := chatOriginal(r.Context(), tx, a, id)
		if err != nil {
			return nil, err
		}
		messageID := core.ID()
		_, err = tx.ExecContext(r.Context(), "INSERT INTO messages(id,thread_id,actor_id,body,created_at) VALUES(?,?,?,?,?)", messageID, id, a.ID, in.Body, s.stamp())
		return map[string]any{"id": messageID, "patientId": patient, "guardianId": guardian}, err
	})
}
func (s *Service) saveClinical(w http.ResponseWriter, r *http.Request) {
	var in struct {
		MessageID string `json:"messageId"`
		Kind      string `json:"kind"`
		VisitID   string `json:"visitId"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "chat.save_clinical", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		a := core.ActorFrom(ctx)
		if !core.CanAny(a, "chat.use|chat.create") {
			return nil, core.E("forbidden", 403)
		}
		patient, err := threadAccess(ctx, tx, a, id)
		if err != nil {
			return nil, err
		}
		if patient == "" || !required(in.Kind) || in.Kind == "test_result" || in.Kind == "vaccination" {
			return nil, core.E("invalid_input", 400)
		}
		var body, actor, created string
		err = tx.QueryRowContext(ctx, "SELECT body,actor_id,created_at FROM messages WHERE id=? AND thread_id=?", in.MessageID, id).Scan(&body, &actor, &created)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, core.E("not_found", 404)
		}
		if err != nil {
			return nil, err
		}
		payload := map[string]any{"text": body, "provenance": map[string]any{"threadId": id, "messageId": in.MessageID, "actorId": actor, "createdAt": created, "savedBy": a.ID}}
		return s.insertRecord(ctx, tx, a, recordInput{patient, in.VisitID, in.Kind, json.RawMessage(core.JSON(payload))}, "")
	})
}
func (s *Service) reports(w http.ResponseWriter, r *http.Request) {
	out, err := ReportData(r.Context(), s.E, r.URL.Query().Get("from"), r.URL.Query().Get("to"))
	core.Handle(w, r, projectReportApplications(core.ActorFrom(r.Context()), out), err)
}
