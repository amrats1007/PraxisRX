package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

type chatDestinationInfo struct {
	ID          string `json:"id"`
	Kind        string `json:"kind"`
	RoleID      string `json:"roleId,omitempty"`
	NameAr      string `json:"nameAr"`
	NameEn      string `json:"nameEn"`
	MemberCount int    `json:"memberCount"`
}

func chatDestinationMembers(ctx context.Context, q queryer, kind, role, exclude string) (int, error) {
	members, err := rows(ctx, q, `SELECT id FROM users WHERE portal='staff' AND active=1 AND must_change=0 AND id<>?`, exclude)
	if err != nil {
		return 0, err
	}
	count := 0
	for _, member := range members {
		if kind == "role" {
			current, err := core.ResolveSystemRoleID(ctx, q, member["id"].(string))
			if err != nil {
				return 0, err
			}
			if current != role {
				continue
			}
		}
		count++
	}
	return count, nil
}

func chatDestination(ctx context.Context, q queryer, a core.Actor, kind, role string, members []string, requireAvailable bool) (chatDestinationInfo, error) {
	if kind == "" {
		kind = "private"
	}
	out := chatDestinationInfo{Kind: kind, RoleID: role}
	switch kind {
	case "private":
		if role != "" {
			return out, core.E("invalid_input", 400)
		}
		return out, nil
	case "clinic":
		if role != "" || len(members) > 0 {
			return out, core.E("invalid_input", 400)
		}
		out.ID = "clinic"
		out.NameAr = "فريق العيادة"
		out.NameEn = "Clinic team"
	case "role":
		if role == "" || role == "guardian" || len(members) > 0 {
			return out, core.E("invalid_input", 400)
		}
		current, err := core.ReadSystemRole(ctx, q, role)
		if err != nil {
			var domain *core.Error
			if errors.As(err, &domain) && domain.Status == 404 {
				return out, core.E("chat_destination_unavailable", 409)
			}
			return out, err
		}
		out.ID = role
		out.NameAr = current.NameAr
		out.NameEn = current.NameEn
	default:
		return out, core.E("invalid_input", 400)
	}
	var err error
	out.MemberCount, err = chatDestinationMembers(ctx, q, kind, role, "")
	if err != nil {
		return out, err
	}
	if requireAvailable && out.MemberCount == 0 {
		return out, core.E("chat_destination_unavailable", 409)
	}
	return out, nil
}

func chatCreateDestinationAuthority(ctx context.Context, q queryer, a core.Actor, key, patient, kind, role string, members []string) error {
	destination, err := chatDestination(ctx, q, a, kind, role, members, true)
	if err != nil {
		return err
	}
	var raw string
	err = q.QueryRowContext(ctx, `SELECT response FROM commands WHERE actor_id=? AND command_key=? AND action='chat.create' AND resource=?`, a.ID, key, patient).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	var receipt struct {
		ID string `json:"id"`
	}
	if json.Unmarshal([]byte(raw), &receipt) != nil || receipt.ID == "" {
		return core.E("chat_review_required", 409)
	}
	original, err := core.ChatThreadAccess(ctx, q, a, receipt.ID)
	if err != nil {
		return err
	}
	if original.DestinationKind != destination.Kind || original.DestinationRoleID != destination.RoleID {
		return core.E("chat_review_required", 409)
	}
	return nil
}

func chatSendDestination(ctx context.Context, q queryer, a core.Actor, id string) error {
	_, err := core.ChatThreadSendAccess(ctx, q, a, id)
	return err
}

func (s *Service) chatDestinations(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	tx, err := s.E.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	if a.Portal == "guardian" {
		patient := r.URL.Query().Get("patientId")
		if patient == "" {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		err = binding(r.Context(), tx, a, patient)
	} else {
		var current core.Actor
		current, err = chatStoredStaff(r.Context(), tx, a, false)
		if err == nil && r.URL.Query().Get("patientId") != "" {
			err = chatPatientScope(r.Context(), tx, a, current, r.URL.Query().Get("patientId"))
		}
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	ids, err := core.SystemRoleIDs(r.Context(), tx)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out := []chatDestinationInfo{}
	for _, id := range append([]string{"clinic"}, ids...) {
		if id == "guardian" {
			continue
		}
		kind, role := "role", id
		if id == "clinic" {
			kind, role = "clinic", ""
		}
		item, err := chatDestination(r.Context(), tx, a, kind, role, nil, false)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		if item.MemberCount > 0 {
			out = append(out, item)
		}
	}
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	more := offset < len(out) && len(out)-offset > limit
	if offset >= len(out) {
		out = []chatDestinationInfo{}
	} else {
		out = out[offset:]
		if len(out) > limit {
			out = out[:limit]
		}
	}
	core.SetPageHeaders(w, limit, offset, more)
	core.Reply(w, 200, out)
}

// Candidate rows are authorized before pagination so a revoked family binding
// cannot consume a page or hide another visible inbox conversation.
func chatVisibleThreads(ctx context.Context, q queryer, a core.Actor, patient string) ([]map[string]any, error) {
	where := `(EXISTS(SELECT 1 FROM chat_members cm WHERE cm.thread_id=t.id AND cm.user_id=?)`
	args := []any{a.ID}
	if a.Portal == "staff" {
		where += ` OR t.destination_kind IN('clinic','role')`
	}
	where += `)`
	if patient != "" {
		if a.Portal == "staff" {
			root, err := staffFamilyRoot(ctx, q, patient)
			if err != nil {
				return nil, err
			}
			where += ` AND t.patient_id IN ` + staffPatientFamily
			args = append(args, root)
		} else {
			where += ` AND t.patient_id=?`
			args = append(args, patient)
		}
	}
	candidates, err := rows(ctx, q, `SELECT t.*,COALESCE(p.name,'') AS patient_name,COALESCE(lm.created_at,t.created_at) AS last_activity_at FROM chat_threads t LEFT JOIN patients p ON p.id=t.patient_id LEFT JOIN messages lm ON lm.id=(SELECT id FROM messages WHERE thread_id=t.id ORDER BY sequence DESC LIMIT 1) WHERE `+where+` ORDER BY COALESCE(lm.created_at,t.created_at) DESC,COALESCE(lm.sequence,0) DESC,t.id DESC`, args...)
	if err != nil {
		return nil, err
	}
	visible := []map[string]any{}
	for _, thread := range candidates {
		if _, err := core.ChatThreadAccess(ctx, q, a, thread["id"].(string)); err != nil {
			var domain *core.Error
			if errors.As(err, &domain) && domain.Status == 404 {
				continue
			}
			return nil, err
		}
		visible = append(visible, thread)
	}
	return visible, nil
}

func chatThreadMetadata(ctx context.Context, q queryer, a core.Actor, thread map[string]any) error {
	id := thread["id"].(string)
	members, err := rows(ctx, q, `SELECT u.id,u.name,u.portal FROM chat_members m JOIN users u ON u.id=m.user_id WHERE m.thread_id=? AND u.active=1 ORDER BY u.name,u.id`, id)
	if err != nil {
		return err
	}
	thread["members"] = members
	var unread int64
	if err = q.QueryRowContext(ctx, `SELECT COUNT(*) FROM messages WHERE thread_id=? AND actor_id<>? AND sequence>COALESCE((SELECT last_read_sequence FROM chat_reads WHERE thread_id=? AND user_id=?),0)`, id, a.ID, id, a.ID).Scan(&unread); err != nil {
		return err
	}
	thread["unreadCount"] = unread
	var messageID, body, actorName, createdAt string
	var sequence int64
	err = q.QueryRowContext(ctx, `SELECT m.id,m.body,u.name,m.created_at,m.sequence FROM messages m JOIN users u ON u.id=m.actor_id WHERE m.thread_id=? ORDER BY m.sequence DESC LIMIT 1`, id).Scan(&messageID, &body, &actorName, &createdAt, &sequence)
	thread["lastMessage"] = nil
	if err == nil {
		thread["lastMessage"] = map[string]any{"id": messageID, "body": body, "actorName": actorName, "createdAt": createdAt, "sequence": sequence}
		thread["lastActivityAt"] = createdAt
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	} else {
		thread["lastActivityAt"] = thread["createdAt"]
	}
	thread["destinationAvailable"] = true
	kind, _ := thread["destinationKind"].(string)
	role, _ := thread["destinationRoleId"].(string)
	if kind != "private" {
		destination, err := chatDestination(ctx, q, a, kind, role, nil, false)
		if err != nil {
			var domain *core.Error
			if errors.As(err, &domain) && domain.Code == "chat_destination_unavailable" {
				thread["destinationAvailable"] = false
				return nil
			}
			return err
		}
		thread["destinationNameAr"] = destination.NameAr
		thread["destinationNameEn"] = destination.NameEn
		thread["destinationAvailable"] = destination.MemberCount > 0
	}
	return nil
}

func (s *Service) listChatThreads(w http.ResponseWriter, r *http.Request) {
	if r.URL.Query().Get("visitId") != "" {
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
	a := core.ActorFrom(r.Context())
	visible, err := chatVisibleThreads(r.Context(), tx, a, r.URL.Query().Get("patientId"))
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	query := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("search")))
	out := []map[string]any{}
	for _, thread := range visible {
		if err = chatThreadMetadata(r.Context(), tx, a, thread); err != nil {
			core.Fail(w, r, err)
			return
		}
		if query != "" && !strings.Contains(strings.ToLower(core.JSON(thread)), query) {
			continue
		}
		switch r.URL.Query().Get("filter") {
		case "unread":
			if thread["unreadCount"].(int64) == 0 {
				continue
			}
		case "mine":
			if thread["destinationKind"] != "private" {
				continue
			}
		case "team":
			if thread["destinationKind"] == "private" {
				continue
			}
		}
		out = append(out, thread)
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

func (s *Service) chatSummary(w http.ResponseWriter, r *http.Request) {
	tx, err := s.E.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	a := core.ActorFrom(r.Context())
	visible, err := chatVisibleThreads(r.Context(), tx, a, "")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	var total, threads int64
	for _, thread := range visible {
		var unread int64
		id := thread["id"]
		if err = tx.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM messages WHERE thread_id=? AND actor_id<>? AND sequence>COALESCE((SELECT last_read_sequence FROM chat_reads WHERE thread_id=? AND user_id=?),0)`, id, a.ID, id, a.ID).Scan(&unread); err != nil {
			core.Fail(w, r, err)
			return
		}
		if unread > 0 {
			threads++
			total += unread
		}
	}
	core.Reply(w, 200, map[string]any{"unreadCount": total, "unreadThreads": threads})
}

func (s *Service) chatRead(w http.ResponseWriter, r *http.Request) {
	var in struct {
		MessageID string `json:"messageId"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	if !required(in.MessageID) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	a := core.ActorFrom(r.Context())
	id := r.PathValue("id")
	var sequence int64
	err := s.E.WriteTransaction(r.Context(), func(tx *sql.Tx) error {
		if _, err := core.ChatThreadAccess(r.Context(), tx, a, id); err != nil {
			return err
		}
		var loaded int64
		if err := tx.QueryRowContext(r.Context(), `SELECT sequence FROM messages WHERE id=? AND thread_id=?`, in.MessageID, id).Scan(&loaded); errors.Is(err, sql.ErrNoRows) {
			return core.E("not_found", 404)
		} else if err != nil {
			return err
		}
		var old int64
		if err := tx.QueryRowContext(r.Context(), `SELECT COALESCE((SELECT last_read_sequence FROM chat_reads WHERE thread_id=? AND user_id=?),0)`, id, a.ID).Scan(&old); err != nil {
			return err
		}
		if _, err := tx.ExecContext(r.Context(), `INSERT INTO chat_reads(thread_id,user_id,last_read_sequence) VALUES(?,?,?) ON CONFLICT(thread_id,user_id) DO UPDATE SET last_read_sequence=MAX(chat_reads.last_read_sequence,excluded.last_read_sequence)`, id, a.ID, loaded); err != nil {
			return err
		}
		sequence = max(old, loaded)
		if sequence > old {
			_, err := tx.ExecContext(r.Context(), `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,'chat.read',?,?)`, core.ID(), a.ID, id, s.stamp())
			return err
		}
		return nil
	})
	core.Handle(w, r, map[string]any{"lastReadSequence": sequence}, err)
}
