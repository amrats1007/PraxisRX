package app

import (
	"context"
	"database/sql"
	"encoding/binary"
	"errors"
	"io"
	"mime"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/coder/websocket"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
)

// Guardian messages: each guardian account has one conversation with the
// shared clinic team. Messages are domain commands (audited, idempotent and
// published to the outbox so the bell notifies the other side). Read receipts
// and typing indicators are ephemeral pulses delivered over the live socket.

const (
	maxMessageRunes    = 4000
	messagePageDefault = 50
	messagePageMax     = 100
	messageAudioType   = "audio/wav"
)

type messageFile struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	MediaType string `json:"mediaType"`
	Size      int64  `json:"size"`
}

type conversationMessage struct {
	ID           string       `json:"id"`
	Seq          int64        `json:"seq"`
	AuthorID     string       `json:"authorId"`
	AuthorPortal string       `json:"authorPortal"`
	AuthorName   string       `json:"authorName"`
	AuthorNameEn string       `json:"authorNameEn"`
	Body         string       `json:"body"`
	PatientID    string       `json:"patientId,omitempty"`
	PatientName  string       `json:"patientName,omitempty"`
	File         *messageFile `json:"file,omitempty"`
	// TestFiles are the files of a requested-test result this message announced.
	TestFiles []messageFile `json:"testFiles,omitempty"`
	CreatedAt    string       `json:"createdAt"`
	Own          bool         `json:"own"`
}

type messageChild struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type messageGuardian struct {
	ID        string         `json:"id"`
	Name      string         `json:"name"`
	NameEn    string         `json:"nameEn"`
	Phone     string         `json:"phone"`
	Active    bool           `json:"active"`
	HasAvatar bool           `json:"hasAvatar"`
	Children  []messageChild `json:"children"`
}

type conversationState struct {
	ID            string `json:"id"`
	LastSeq       int64  `json:"lastSeq"`
	LastMessageAt string `json:"lastMessageAt"`
}

type conversationDetail struct {
	Conversation *conversationState    `json:"conversation"`
	Guardian     *messageGuardian      `json:"guardian,omitempty"`
	Children     []messageChild        `json:"children"`
	Messages     []conversationMessage `json:"messages"`
	HasMore      bool                  `json:"hasMore"`
	ReadSeq      int64                 `json:"readSeq"`
	// CounterpartReadSeq is the guardian's read position for staff, and the
	// furthest position read by any clinic team member for the guardian.
	CounterpartReadSeq int64 `json:"counterpartReadSeq"`
	Unread             int   `json:"unread"`
	// Policy is what the administration's guardian messaging settings allow.
	Policy *messagingPolicyView `json:"policy,omitempty"`
}

type inboxPreview struct {
	Body          string `json:"body"`
	AuthorPortal  string `json:"authorPortal"`
	AuthorName    string `json:"authorName"`
	AuthorNameEn  string `json:"authorNameEn"`
	FileName      string `json:"fileName,omitempty"`
	FileMediaType string `json:"fileMediaType,omitempty"`
}

type inboxConversation struct {
	ID                 string          `json:"id"`
	Guardian           messageGuardian `json:"guardian"`
	LastSeq            int64           `json:"lastSeq"`
	LastMessageAt      string          `json:"lastMessageAt"`
	LastMessage        *inboxPreview   `json:"lastMessage"`
	Unread             int             `json:"unread"`
	AwaitingReply      bool            `json:"awaitingReply"`
	CounterpartReadSeq int64           `json:"counterpartReadSeq"`
}

func (a *App) registerMessages() {
	mw := a.Auth.Middleware
	read := "messages.read|messages.send|" + core.LegacyMessagingPermissions
	write := "messages.send|" + core.LegacyMessagingPermissions
	a.mux.Handle("GET /api/v1/guardian/messages", mw("", a.guardianConversation))
	a.mux.Handle("GET /api/v1/guardian/messages/summary", mw("", a.guardianMessageSummary))
	a.mux.Handle("POST /api/v1/guardian/messages", mw("", a.guardianSendMessage))
	a.mux.Handle("POST /api/v1/guardian/messages/read", mw("", a.guardianReadMessages))
	a.mux.Handle("POST /api/v1/guardian/messages/typing", mw("", a.guardianTyping))
	a.mux.Handle("GET /api/v1/guardian/messages/files/{id}", mw("", a.guardianMessageFile))
	a.mux.Handle("GET /api/v1/guardian/messages/files/{id}/test-files/{file}", mw("", a.guardianMessageTestFile))
	a.mux.Handle("GET /api/v1/staff/messages", mw(read, a.staffInbox))
	a.mux.Handle("GET /api/v1/staff/messages/summary", mw(read, a.staffMessageSummary))
	a.mux.Handle("GET /api/v1/staff/messages/guardians", mw(read, a.staffMessageGuardians))
	a.mux.Handle("GET /api/v1/staff/messages/{guardian}", mw(read, a.staffConversation))
	a.mux.Handle("GET /api/v1/staff/messages/{guardian}/avatar", mw(read, a.staffMessageAvatar))
	a.mux.Handle("POST /api/v1/staff/messages/{guardian}", mw(write, a.staffSendMessage))
	a.mux.Handle("POST /api/v1/staff/messages/{guardian}/read", mw(read, a.staffReadMessages))
	a.mux.Handle("POST /api/v1/staff/messages/{guardian}/typing", mw(write, a.staffTyping))
	a.mux.Handle("GET /api/v1/staff/messages/{guardian}/files/{id}", mw(read, a.staffMessageFile))
	a.mux.Handle("GET /api/v1/staff/messages/{guardian}/files/{id}/test-files/{file}", mw(read, a.staffMessageTestFile))
}

// --- access ----------------------------------------------------------------

func requireMessaging(user core.Actor, minimum int) error {
	if user.Portal == "guardian" {
		if !guardianFeatureEnabled(user, "guardian-messages") {
			return core.E("forbidden", 403)
		}
		return nil
	}
	if core.MessagingLevel(user) < minimum {
		return core.WithDetails(core.E("forbidden", 403), map[string]any{"applicationId": "messages", "requiredLevel": minimum})
	}
	return nil
}

// messageGuardianAccount returns an active guardian account. Staff may start a
// conversation only with a guardian linked to at least one verified child;
// an existing conversation stays available while the account is active.
func (a *App) messageGuardianAccount(ctx context.Context, q core.AccessQueryer, guardian string, starting bool) (messageGuardian, error) {
	var g messageGuardian
	err := q.QueryRowContext(ctx, `SELECT id,name,name_en,phone,active,EXISTS(SELECT 1 FROM account_photos WHERE user_id=users.id) FROM users WHERE id=? AND portal='guardian'`, guardian).Scan(&g.ID, &g.Name, &g.NameEn, &g.Phone, &g.Active, &g.HasAvatar)
	if errors.Is(err, sql.ErrNoRows) {
		return g, core.E("not_found", 404)
	}
	if err != nil {
		return g, err
	}
	children, err := messageChildren(ctx, q, []string{guardian})
	if err != nil {
		return g, err
	}
	g.Children = children[guardian]
	if g.Children == nil {
		g.Children = []messageChild{}
	}
	if starting {
		if !g.Active {
			return g, core.E("conversation_unavailable", 400)
		}
		var exists bool
		if err = q.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM family_conversations WHERE guardian_id=? AND last_seq>0)`, guardian).Scan(&exists); err != nil {
			return g, err
		}
		if !exists && len(g.Children) == 0 {
			return g, core.E("conversation_unavailable", 400)
		}
	}
	return g, nil
}

// messageChildren lists each guardian's verified, unrevoked children.
func messageChildren(ctx context.Context, q core.AccessQueryer, guardians []string) (map[string][]messageChild, error) {
	out := map[string][]messageChild{}
	if len(guardians) == 0 {
		return out, nil
	}
	args := make([]any, 0, len(guardians))
	for _, id := range guardians {
		args = append(args, id)
	}
	rows, err := q.QueryContext(ctx, `SELECT b.guardian_id,p.id,p.name FROM bindings b JOIN patients p ON p.id=b.patient_id
 WHERE b.guardian_id IN (?`+strings.Repeat(",?", len(guardians)-1)+`) AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>''
 ORDER BY p.name,p.id`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var guardian string
		var child messageChild
		if err := rows.Scan(&guardian, &child.ID, &child.Name); err != nil {
			return nil, err
		}
		out[guardian] = append(out[guardian], child)
	}
	return out, rows.Err()
}

// likePattern matches text containing search literally (ESCAPE '\').
func likePattern(search string) string {
	return "%" + strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(search) + "%"
}

// messageSearchCandidates finds matching guardian IDs through account fields or
// linked child names. FTS only narrows the search; LIKE preserves literal
// substring matching and SQLite's existing case rules on the source fields.
func messageSearchCandidates(search string, verifiedOnly bool) (string, []any) {
	query := `WITH `
	users, patients := `users u`, `patients p`
	var args []any
	if match, indexed := identity.SearchTrigramQuery(search); indexed {
		query += `matches(source,source_id) AS MATERIALIZED (
 SELECT s.source,s.source_id FROM family_message_search_fts f
 CROSS JOIN family_message_search_sources s ON s.id=f.rowid WHERE family_message_search_fts MATCH ?
 ), `
		users = `matches m CROSS JOIN users u ON m.source='user' AND u.id=m.source_id`
		patients = `matches m CROSS JOIN patients p ON m.source='patient' AND p.id=m.source_id`
		args = append(args, match)
	}
	verified := ""
	if verifiedOnly {
		verified = ` AND b.verified_by<>'' AND b.verified_at<>''`
	}
	like := likePattern(search)
	return query + `matching_guardians(id) AS (
 SELECT u.id FROM ` + users + ` WHERE u.name LIKE ? ESCAPE '\' OR u.name_en LIKE ? ESCAPE '\' OR u.phone LIKE ? ESCAPE '\'
 UNION
 SELECT b.guardian_id FROM ` + patients + ` CROSS JOIN bindings b ON b.patient_id=p.id
 WHERE p.name LIKE ? ESCAPE '\' AND b.revoked_at IS NULL` + verified + `
 )`, append(args, like, like, like, like)
}

// The last guardian sequence usually determines whether staff owe a reply.
// For historical rows with a lagging last_seq, inspect the exact stored latest
// message, as the inbox preview does.
const messageAwaitingReply = `CASE WHEN c.last_guardian_seq<=c.last_seq THEN c.last_guardian_seq=c.last_seq
 ELSE EXISTS(SELECT 1 FROM family_conversation_messages m WHERE m.conversation_id=c.id AND m.author_portal='guardian' AND m.seq=c.last_seq) END`

func messageLimit(r *http.Request) int {
	limit, err := strconv.Atoi(r.URL.Query().Get("limit"))
	if err != nil || limit <= 0 {
		return messagePageDefault
	}
	if limit > messagePageMax {
		return messagePageMax
	}
	return limit
}

// --- reads -----------------------------------------------------------------

func (a *App) loadConversation(ctx context.Context, viewer core.Actor, guardian string, before int64, limit int) (conversationDetail, error) {
	out := conversationDetail{Messages: []conversationMessage{}, Children: []messageChild{}}
	var state conversationState
	err := a.Engine.DB.QueryRowContext(ctx, `SELECT id,last_seq,last_message_at FROM family_conversations WHERE guardian_id=?`, guardian).Scan(&state.ID, &state.LastSeq, &state.LastMessageAt)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return out, err
	}
	children, err := messageChildren(ctx, a.Engine.DB, []string{guardian})
	if err != nil {
		return out, err
	}
	if children[guardian] != nil {
		out.Children = children[guardian]
	}
	if state.ID == "" {
		return out, nil
	}
	out.Conversation = &state
	if err = a.Engine.DB.QueryRowContext(ctx, `SELECT COALESCE((SELECT seq FROM family_conversation_reads WHERE conversation_id=? AND user_id=?),0)`, state.ID, viewer.ID).Scan(&out.ReadSeq); err != nil {
		return out, err
	}
	counterpart := `SELECT COALESCE((SELECT seq FROM family_conversation_reads WHERE conversation_id=? AND user_id=?),0)`
	counterpartArgs := []any{state.ID, guardian}
	unreadPortal := "guardian"
	if viewer.Portal == "guardian" {
		counterpart = `SELECT COALESCE(MAX(r.seq),0) FROM family_conversation_reads r JOIN users u ON u.id=r.user_id WHERE r.conversation_id=? AND u.portal='staff'`
		counterpartArgs = []any{state.ID}
		unreadPortal = "staff"
	}
	if err = a.Engine.DB.QueryRowContext(ctx, counterpart, counterpartArgs...).Scan(&out.CounterpartReadSeq); err != nil {
		return out, err
	}
	if err = a.Engine.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM family_conversation_messages WHERE conversation_id=? AND author_portal=? AND seq>?`, state.ID, unreadPortal, out.ReadSeq).Scan(&out.Unread); err != nil {
		return out, err
	}
	if before <= 0 {
		before = state.LastSeq + 1
	}
	rows, err := a.Engine.DB.QueryContext(ctx, `SELECT m.id,m.seq,m.author_id,m.author_portal,COALESCE(u.name,''),COALESCE(u.name_en,''),m.body,COALESCE(m.patient_id,''),COALESCE(p.name,''),m.file_name,m.file_media_type,m.file_size,m.file_blob_key IS NOT NULL,m.created_at
 FROM family_conversation_messages m LEFT JOIN users u ON u.id=m.author_id LEFT JOIN patients p ON p.id=m.patient_id
 WHERE m.conversation_id=? AND m.seq<? ORDER BY m.seq DESC LIMIT ?`, state.ID, before, limit+1)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var m conversationMessage
		var name, media string
		var size int64
		var hasFile bool
		if err := rows.Scan(&m.ID, &m.Seq, &m.AuthorID, &m.AuthorPortal, &m.AuthorName, &m.AuthorNameEn, &m.Body, &m.PatientID, &m.PatientName, &name, &media, &size, &hasFile, &m.CreatedAt); err != nil {
			return out, err
		}
		if hasFile {
			m.File = &messageFile{ID: m.ID, Name: name, MediaType: media, Size: size}
		}
		m.Own = m.AuthorID == viewer.ID
		out.Messages = append(out.Messages, m)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	if len(out.Messages) > limit {
		out.HasMore = true
		out.Messages = out.Messages[:limit]
	}
	for i, j := 0, len(out.Messages)-1; i < j; i, j = i+1, j-1 {
		out.Messages[i], out.Messages[j] = out.Messages[j], out.Messages[i]
	}
	return out, a.attachMessageTestFiles(ctx, out.Messages)
}

// messageTestFilesJoin keeps only result files that still belong to the
// guardian's submission for the test; files the guardian later removed drop out.
const messageTestFilesJoin = ` FROM family_conversation_message_test_files l
 JOIN family_conversation_messages m ON m.id=l.message_id
 JOIN guardian_test_submission_files f ON f.id=l.file_id AND f.test_order_id=l.test_order_id AND f.guardian_id=m.author_id AND f.linked=1
 JOIN guardian_test_submissions s ON s.test_order_id=f.test_order_id AND s.guardian_id=f.guardian_id`

func (a *App) attachMessageTestFiles(ctx context.Context, messages []conversationMessage) error {
	if len(messages) == 0 {
		return nil
	}
	index := make(map[string]int, len(messages))
	ids := make([]string, 0, len(messages))
	for i, m := range messages {
		index[m.ID] = i
		ids = append(ids, m.ID)
	}
	rows, err := a.Engine.DB.QueryContext(ctx, `SELECT l.message_id,f.id,f.name,f.media_type,f.size`+messageTestFilesJoin+`
 WHERE l.message_id IN (SELECT value FROM json_each(?)) ORDER BY l.message_id,l.position`, core.JSON(ids))
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var message string
		var f messageFile
		if err := rows.Scan(&message, &f.ID, &f.Name, &f.MediaType, &f.Size); err != nil {
			return err
		}
		if i, ok := index[message]; ok {
			messages[i].TestFiles = append(messages[i].TestFiles, f)
		}
	}
	return rows.Err()
}

func (a *App) guardianConversation(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	before, _ := strconv.ParseInt(r.URL.Query().Get("before"), 10, 64)
	detail, err := a.loadConversation(r.Context(), user, user.ID, before, messageLimit(r))
	if err == nil {
		err = a.attachMessagingPolicy(r.Context(), user, &detail)
	}
	core.Handle(w, r, detail, err)
}

func (a *App) guardianMessageSummary(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	var unread int
	err := a.Engine.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM family_conversation_messages m JOIN family_conversations c ON c.id=m.conversation_id
 WHERE c.guardian_id=? AND m.author_portal='staff' AND m.seq>COALESCE((SELECT seq FROM family_conversation_reads WHERE conversation_id=c.id AND user_id=?),0)`, user.ID, user.ID).Scan(&unread)
	core.Handle(w, r, map[string]int{"unread": unread}, err)
}

func (a *App) staffConversation(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	guardian, err := a.messageGuardianAccount(r.Context(), a.Engine.DB, r.PathValue("guardian"), false)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if err = a.Engine.AuditAccess(r.Context(), user, nil, map[string]int{"messages": 1}, "data.read", "conversation:"+guardian.ID); err != nil {
		core.Fail(w, r, err)
		return
	}
	before, _ := strconv.ParseInt(r.URL.Query().Get("before"), 10, 64)
	detail, err := a.loadConversation(r.Context(), user, guardian.ID, before, messageLimit(r))
	detail.Guardian = &guardian
	if err == nil {
		err = a.attachMessagingPolicy(r.Context(), user, &detail)
	}
	core.Handle(w, r, detail, err)
}

func (a *App) staffInbox(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	filter := r.URL.Query().Get("filter")
	search := strings.TrimSpace(r.URL.Query().Get("q"))
	if utf8.RuneCountInString(search) > 100 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	where := []string{"c.last_seq>0"}
	switch filter {
	case "", "all":
	case "awaiting":
		where = append(where, messageAwaitingReply)
	case "unread":
		where = append(where, `c.last_guardian_seq>MAX(COALESCE(r.seq,0),0)`)
	default:
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	query := `WITH `
	// The unsearched inbox can stop at the first 200 qualifying conversations
	// in recency order. The summary's unread index would require an archive sort.
	source := `family_conversations c INDEXED BY family_conversation_recent`
	var args []any
	if search != "" {
		query, args = messageSearchCandidates(search, false)
		query += ", "
		source = `matching_guardians g CROSS JOIN family_conversations c ON c.guardian_id=g.id`
	}
	// Compute counts, receipts and previews only for the selected page.
	query += `inbox_page AS MATERIALIZED (
 SELECT c.id,c.guardian_id,u.name,u.name_en,u.phone,u.active,c.last_seq,c.last_message_at,COALESCE(r.seq,0) AS read_seq
 FROM ` + source + ` CROSS JOIN users u ON u.id=c.guardian_id
 LEFT JOIN family_conversation_reads r ON r.conversation_id=c.id AND r.user_id=?
 WHERE ` + strings.Join(where, " AND ") + ` ORDER BY c.last_message_at DESC,c.id LIMIT 200
 ) SELECT c.id,c.guardian_id,c.name,c.name_en,c.phone,c.active,
 EXISTS(SELECT 1 FROM account_photos WHERE user_id=c.guardian_id),c.last_seq,c.last_message_at,
 (SELECT COUNT(*) FROM family_conversation_messages m WHERE m.conversation_id=c.id AND m.author_portal='guardian' AND m.seq>c.read_seq),
 COALESCE((SELECT g.seq FROM family_conversation_reads g WHERE g.conversation_id=c.id AND g.user_id=c.guardian_id),0),
 COALESCE(lm.body,''),COALESCE(lm.author_portal,''),COALESCE(au.name,''),COALESCE(au.name_en,''),COALESCE(lm.file_name,''),COALESCE(lm.file_media_type,'')
 FROM inbox_page c
 LEFT JOIN family_conversation_messages lm ON lm.conversation_id=c.id AND lm.seq=c.last_seq
 LEFT JOIN users au ON au.id=lm.author_id ORDER BY c.last_message_at DESC,c.id`
	rows, err := a.Engine.DB.QueryContext(r.Context(), query, append(args, user.ID)...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	items := []inboxConversation{}
	guardians := []string{}
	for rows.Next() {
		var item inboxConversation
		var preview inboxPreview
		if err = rows.Scan(&item.ID, &item.Guardian.ID, &item.Guardian.Name, &item.Guardian.NameEn, &item.Guardian.Phone, &item.Guardian.Active, &item.Guardian.HasAvatar, &item.LastSeq, &item.LastMessageAt, &item.Unread, &item.CounterpartReadSeq, &preview.Body, &preview.AuthorPortal, &preview.AuthorName, &preview.AuthorNameEn, &preview.FileName, &preview.FileMediaType); err != nil {
			rows.Close()
			core.Fail(w, r, err)
			return
		}
		if runes := []rune(preview.Body); len(runes) > 160 {
			preview.Body = string(runes[:160]) + "…"
		}
		item.LastMessage = &preview
		item.AwaitingReply = preview.AuthorPortal == "guardian"
		items = append(items, item)
		guardians = append(guardians, item.Guardian.ID)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	children, err := messageChildren(r.Context(), a.Engine.DB, guardians)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	for i := range items {
		items[i].Guardian.Children = children[items[i].Guardian.ID]
		if items[i].Guardian.Children == nil {
			items[i].Guardian.Children = []messageChild{}
		}
	}
	core.Reply(w, 200, items)
}

func (a *App) staffMessageSummary(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	var unread, awaiting int
	// Everyone starts unread on conversations with guardian messages; only
	// this staff member's receipts can mark those conversations caught up.
	err := a.Engine.DB.QueryRowContext(r.Context(), `SELECT
 COUNT(*) - (SELECT COUNT(*) FROM family_conversation_reads r
 CROSS JOIN family_conversations seen ON seen.id=r.conversation_id
 WHERE r.user_id=? AND seen.last_seq>0 AND seen.last_guardian_seq>0 AND r.seq>=seen.last_guardian_seq),
 COALESCE(SUM(`+messageAwaitingReply+`),0)
 FROM family_conversations c WHERE c.last_seq>0 AND c.last_guardian_seq>0`, user.ID).Scan(&unread, &awaiting)
	core.Handle(w, r, map[string]int{"unread": unread, "awaiting": awaiting}, err)
}

// staffMessageGuardians finds guardian accounts a team member can write to.
func (a *App) staffMessageGuardians(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 2); err != nil {
		core.Fail(w, r, err)
		return
	}
	search := strings.TrimSpace(r.URL.Query().Get("q"))
	if utf8.RuneCountInString(search) > 100 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	query, source := "", "users u"
	var args []any
	if search != "" {
		query, args = messageSearchCandidates(search, true)
		source = `matching_guardians g CROSS JOIN users u ON u.id=g.id`
	}
	query += ` SELECT u.id,u.name,u.name_en,u.phone,u.active,EXISTS(SELECT 1 FROM account_photos WHERE user_id=u.id) FROM ` + source + `
 WHERE u.portal='guardian' AND u.active=1 AND EXISTS(SELECT 1 FROM bindings b JOIN patients p ON p.id=b.patient_id
 WHERE b.guardian_id=u.id AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'')
 ORDER BY u.name,u.id LIMIT 30`
	rows, err := a.Engine.DB.QueryContext(r.Context(), query, args...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out := []messageGuardian{}
	ids := []string{}
	for rows.Next() {
		var g messageGuardian
		if err = rows.Scan(&g.ID, &g.Name, &g.NameEn, &g.Phone, &g.Active, &g.HasAvatar); err != nil {
			rows.Close()
			core.Fail(w, r, err)
			return
		}
		out = append(out, g)
		ids = append(ids, g.ID)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	children, err := messageChildren(r.Context(), a.Engine.DB, ids)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	for i := range out {
		out[i].Children = children[out[i].ID]
		if out[i].Children == nil {
			out[i].Children = []messageChild{}
		}
	}
	core.Reply(w, 200, out)
}

// --- sending ---------------------------------------------------------------

type messageInput struct {
	body      string
	patientID string
	fileName  string
	media     string
	content   []byte
}

func readMessageInput(r *http.Request, w http.ResponseWriter) (messageInput, error) {
	var in messageInput
	r.Body = http.MaxBytesReader(w, r.Body, 26<<20)
	if err := r.ParseMultipartForm(26 << 20); err != nil {
		return in, core.E("attachment_size", 400)
	}
	defer r.MultipartForm.RemoveAll()
	in.body = strings.TrimSpace(strings.ReplaceAll(r.FormValue("body"), "\r\n", "\n"))
	in.patientID = strings.TrimSpace(r.FormValue("patientId"))
	if !utf8.ValidString(in.body) {
		return in, core.E("invalid_input", 400)
	}
	if utf8.RuneCountInString(in.body) > maxMessageRunes {
		return in, core.E("message_too_long", 400)
	}
	file, header, err := r.FormFile("file")
	if err != nil && !errors.Is(err, http.ErrMissingFile) {
		return in, core.E("invalid_input", 400)
	}
	if err == nil {
		defer file.Close()
		content, err := io.ReadAll(io.LimitReader(file, 25<<20+1))
		if err != nil {
			return in, core.E("attachment_size", 400)
		}
		if http.DetectContentType(content) == "audio/wave" {
			if err := validateMessageAudio(content); err != nil {
				return in, err
			}
			in.media, in.content = messageAudioType, content
		} else {
			in.media, in.content, err = validateUploadedFile(r.Context(), content)
			if err != nil {
				return in, err
			}
		}
		in.fileName = strings.Map(func(ch rune) rune {
			if unicode.IsControl(ch) {
				return -1
			}
			return ch
		}, filepath.Base(header.Filename))
		if in.fileName == "" || in.fileName == "." || len(in.fileName) > 200 {
			in.fileName = "document"
		}
	}
	if in.body == "" && in.content == nil {
		return in, core.E("message_required", 400)
	}
	return in, nil
}

// Voice messages use one WAV header followed by 16-bit mono PCM. Restricting
// the upload to the recorder's format lets us bound duration and reject extra chunks.
func validateMessageAudio(content []byte) error {
	const headerSize = 44
	const sampleRate = 16000
	const sampleBytes = 2
	if len(content) > headerSize+5*60*sampleRate*sampleBytes {
		return core.E("message_audio_too_long", 400)
	}
	le := binary.LittleEndian
	if len(content) <= headerSize || (len(content)-headerSize)%sampleBytes != 0 ||
		string(content[:4]) != "RIFF" || le.Uint32(content[4:]) != uint32(len(content)-8) ||
		string(content[8:16]) != "WAVEfmt " || le.Uint32(content[16:]) != 16 ||
		le.Uint16(content[20:]) != 1 || le.Uint16(content[22:]) != 1 ||
		le.Uint32(content[24:]) != sampleRate || le.Uint32(content[28:]) != sampleRate*sampleBytes ||
		le.Uint16(content[32:]) != sampleBytes || le.Uint16(content[34:]) != sampleBytes*8 ||
		string(content[36:40]) != "data" || le.Uint32(content[40:]) != uint32(len(content)-headerSize) {
		return core.E("invalid_message_audio", 400)
	}
	return nil
}

func (a *App) messageChildAllowed(ctx context.Context, q core.AccessQueryer, guardian, patient string) error {
	if patient == "" {
		return nil
	}
	var linked bool
	if err := q.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM bindings WHERE guardian_id=? AND patient_id=? AND revoked_at IS NULL AND verified_by<>'' AND verified_at<>'')`, guardian, patient).Scan(&linked); err != nil {
		return err
	}
	if !linked {
		return core.E("invalid_input", 400)
	}
	return nil
}

const (
	guardianMessageAttachmentBytes = 250 << 20
	guardianMessageAttachmentCount = 500
	clinicMessageAttachmentBytes   = 2 << 30
	clinicMessageAttachmentCount   = 10000
)

func (a *App) checkMessageAttachmentBudget(ctx context.Context, tx *sql.Tx, user core.Actor, size int64) error {
	var clinicCount, clinicBytes, guardianCount, guardianBytes int64
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*),COALESCE(SUM(file_size),0),
		COUNT(*) FILTER (WHERE author_id=?),COALESCE(SUM(file_size) FILTER (WHERE author_id=?),0)
		FROM family_conversation_messages WHERE file_blob_key IS NOT NULL`, user.ID, user.ID).Scan(&clinicCount, &clinicBytes, &guardianCount, &guardianBytes); err != nil {
		return err
	}
	if clinicCount >= clinicMessageAttachmentCount || clinicBytes > clinicMessageAttachmentBytes-size ||
		user.Portal == "guardian" && (guardianCount >= guardianMessageAttachmentCount || guardianBytes > guardianMessageAttachmentBytes-size) {
		return core.E("message_attachment_quota", http.StatusTooManyRequests)
	}
	available, err := a.Vault.HasWriteHeadroom(uint64(size))
	if err != nil {
		return core.E("storage_unavailable", http.StatusServiceUnavailable)
	}
	if !available {
		return core.E("storage_capacity", http.StatusInsufficientStorage)
	}
	return nil
}

func (a *App) sendMessage(w http.ResponseWriter, r *http.Request, user core.Actor, guardian string) {
	in, err := readMessageInput(r, w)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	staff := user.Portal == "staff"
	check := func(ctx context.Context, q core.AccessQueryer, now time.Time) error {
		if err := a.requireMessagingSend(ctx, q, user, now, in.media); err != nil {
			return err
		}
		if staff {
			if _, err := a.messageGuardianAccount(ctx, q, guardian, true); err != nil {
				return err
			}
		}
		return a.messageChildAllowed(ctx, q, guardian, in.patientID)
	}
	if err := check(r.Context(), a.Engine.DB, a.Engine.Now()); err != nil {
		core.Fail(w, r, err)
		return
	}
	payload := map[string]any{"guardianId": guardian, "body": in.body, "patientId": in.patientID}
	if in.content != nil {
		payload["fileHash"] = ContentHash(in.content)
		payload["fileName"] = in.fileName
	}
	portal := user.Portal
	var writtenBlob string
	result, err := a.Engine.Command(r.Context(), user, core.Key(r), "conversation.message", guardian, payload, func(tx *sql.Tx) (any, error) {
		if err := check(r.Context(), tx, a.Engine.CommandTime(tx)); err != nil {
			return nil, err
		}
		if err := requireMessaging(user, 2); err != nil {
			return nil, err
		}
		now := core.Time(a.Engine.CommandTime(tx))
		var conversation string
		var last int64
		err := tx.QueryRowContext(r.Context(), `SELECT id,last_seq FROM family_conversations WHERE guardian_id=?`, guardian).Scan(&conversation, &last)
		if errors.Is(err, sql.ErrNoRows) {
			conversation = core.ID()
			_, err = tx.ExecContext(r.Context(), `INSERT INTO family_conversations(id,guardian_id,created_at) VALUES(?,?,?)`, conversation, guardian, now)
		}
		if err != nil {
			return nil, err
		}
		seq := last + 1
		id := core.ID()
		var blob any
		if in.content != nil {
			if err := a.checkMessageAttachmentBudget(r.Context(), tx, user, int64(len(in.content))); err != nil {
				return nil, err
			}
			key, err := a.Vault.Put(in.content)
			if err != nil {
				return nil, err
			}
			writtenBlob = key
			blob = key
		}
		if _, err = tx.ExecContext(r.Context(), `INSERT INTO family_conversation_messages(id,conversation_id,seq,author_id,author_portal,body,patient_id,file_name,file_media_type,file_size,file_blob_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
			id, conversation, seq, user.ID, portal, in.body, nullable(in.patientID), in.fileName, in.media, len(in.content), blob, now); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(r.Context(), `UPDATE family_conversations SET last_seq=?,last_message_at=? WHERE id=?`, seq, now, conversation); err != nil {
			return nil, err
		}
		if err = upsertConversationRead(r.Context(), tx, conversation, user.ID, seq, now); err != nil {
			return nil, err
		}
		return map[string]any{"id": id, "conversationId": conversation, "seq": seq, "createdAt": now}, nil
	})
	if err != nil && writtenBlob != "" {
		_ = a.Vault.Delete(writtenBlob)
	}
	if err == nil {
		conversation, _ := result.(map[string]any)["conversationId"].(string)
		a.messagePulses().publish(conversationPulse{Action: "conversation.updated", Resource: conversation, GuardianID: guardian, ActorID: user.ID, Portal: portal})
	}
	core.Handle(w, r, result, err)
}

func upsertConversationRead(ctx context.Context, tx *sql.Tx, conversation, user string, seq int64, now string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO family_conversation_reads(conversation_id,user_id,seq,read_at) VALUES(?,?,?,?)
 ON CONFLICT(conversation_id,user_id) DO UPDATE SET seq=excluded.seq,read_at=excluded.read_at WHERE excluded.seq>family_conversation_reads.seq`, conversation, user, seq, now)
	return err
}

func (a *App) guardianSendMessage(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 2); err != nil {
		core.Fail(w, r, err)
		return
	}
	a.sendMessage(w, r, user, user.ID)
}

func (a *App) staffSendMessage(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 2); err != nil {
		core.Fail(w, r, err)
		return
	}
	a.sendMessage(w, r, user, r.PathValue("guardian"))
}

// --- read receipts and typing ----------------------------------------------

func (a *App) markConversationRead(w http.ResponseWriter, r *http.Request, user core.Actor, guardian string) {
	var in struct {
		Seq int64 `json:"seq"`
	}
	if err := core.Decode(r, &in); err != nil || in.Seq < 0 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	var conversation string
	advanced := false
	err := a.Engine.WriteTransaction(r.Context(), func(tx *sql.Tx) error {
		var last, previous int64
		err := tx.QueryRowContext(r.Context(), `SELECT c.id,c.last_seq,COALESCE((SELECT seq FROM family_conversation_reads WHERE conversation_id=c.id AND user_id=?),0) FROM family_conversations c WHERE c.guardian_id=?`, user.ID, guardian).Scan(&conversation, &last, &previous)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		seq := min(in.Seq, last)
		if seq <= previous {
			return nil
		}
		advanced = true
		return upsertConversationRead(r.Context(), tx, conversation, user.ID, seq, core.Time(a.Engine.Now()))
	})
	if err == nil && advanced {
		a.messagePulses().publish(conversationPulse{Action: "conversation.read", Resource: conversation, GuardianID: guardian, ActorID: user.ID, Portal: user.Portal})
	}
	core.Handle(w, r, map[string]bool{"advanced": advanced}, err)
}

func (a *App) guardianReadMessages(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	a.markConversationRead(w, r, user, user.ID)
}

func (a *App) staffReadMessages(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	a.markConversationRead(w, r, user, r.PathValue("guardian"))
}

func (a *App) attachMessagingPolicy(ctx context.Context, user core.Actor, detail *conversationDetail) error {
	policy, err := a.messagingPolicy(ctx, a.Engine.DB, user, a.Engine.Now())
	if err != nil {
		return err
	}
	detail.Policy = &policy
	return nil
}

func (a *App) typing(w http.ResponseWriter, r *http.Request, user core.Actor, guardian string) {
	if err := a.requireMessagingSend(r.Context(), a.Engine.DB, user, a.Engine.Now(), ""); err != nil {
		core.Fail(w, r, err)
		return
	}
	var conversation string
	err := a.Engine.DB.QueryRowContext(r.Context(), `SELECT id FROM family_conversations WHERE guardian_id=?`, guardian).Scan(&conversation)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		core.Fail(w, r, err)
		return
	}
	name := user.Name
	a.messagePulses().publish(conversationPulse{Action: "conversation.typing", Resource: conversation, GuardianID: guardian, ActorID: user.ID, Portal: user.Portal, Name: name})
	core.Reply(w, 200, map[string]bool{"sent": true})
}

func (a *App) guardianTyping(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 2); err != nil {
		core.Fail(w, r, err)
		return
	}
	a.typing(w, r, user, user.ID)
}

func (a *App) staffTyping(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 2); err != nil {
		core.Fail(w, r, err)
		return
	}
	if _, err := a.messageGuardianAccount(r.Context(), a.Engine.DB, r.PathValue("guardian"), false); err != nil {
		core.Fail(w, r, err)
		return
	}
	a.typing(w, r, user, r.PathValue("guardian"))
}

// --- files -----------------------------------------------------------------

func (a *App) staffMessageAvatar(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	guardianID := r.PathValue("guardian")
	var avatar string
	err := a.Engine.DB.QueryRowContext(r.Context(), `SELECT photo.avatar FROM account_photos photo JOIN users u ON u.id=photo.user_id
 WHERE u.id=? AND u.portal='guardian' AND (
 EXISTS(SELECT 1 FROM family_conversations c WHERE c.guardian_id=u.id AND c.last_seq>0)
 OR (? AND u.active=1 AND EXISTS(SELECT 1 FROM bindings b WHERE b.guardian_id=u.id AND b.revoked_at IS NULL AND b.verified_at<>'' AND b.verified_by<>'')))`, guardianID, core.MessagingLevel(user) >= 2).Scan(&avatar)
	if errors.Is(err, sql.ErrNoRows) {
		err = core.E("not_found", 404)
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if err := a.Engine.AuditAccess(r.Context(), user, nil, map[string]int{"messages": 1}, "data.read", "message-avatar:"+guardianID); err != nil {
		core.Fail(w, r, err)
		return
	}
	core.Reply(w, 200, map[string]string{"avatar": avatar})
}

func (a *App) serveMessageFile(w http.ResponseWriter, r *http.Request, user core.Actor, guardian string) {
	var name, media string
	var blob sql.NullString
	err := a.Engine.DB.QueryRowContext(r.Context(), `SELECT m.file_name,m.file_media_type,m.file_blob_key FROM family_conversation_messages m JOIN family_conversations c ON c.id=m.conversation_id WHERE m.id=? AND c.guardian_id=?`, r.PathValue("id"), guardian).Scan(&name, &media, &blob)
	if err != nil || !blob.Valid {
		core.Fail(w, r, core.E("not_found", 404))
		return
	}
	var levels map[string]int
	if user.Portal == "staff" {
		levels = map[string]int{"messages": 1}
	}
	if err = a.Engine.AuditAccess(r.Context(), user, nil, levels, "data.download", "conversation-file:"+r.PathValue("id")); err != nil {
		core.Fail(w, r, err)
		return
	}
	content, err := a.Vault.Get(blob.String)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	disposition := "attachment"
	if r.URL.Query().Get("inline") == "1" && strings.HasPrefix(media, "image/") {
		disposition = "inline"
	}
	w.Header().Set("Content-Type", media)
	w.Header().Set("Content-Disposition", mime.FormatMediaType(disposition, map[string]string{"filename": name}))
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Write(content)
}

// serveMessageTestFile serves a requested-test result file to whoever can read
// the conversation whose automatic message announced it.
func (a *App) serveMessageTestFile(w http.ResponseWriter, r *http.Request, user core.Actor, guardian string) {
	var name, media, blob string
	err := a.Engine.DB.QueryRowContext(r.Context(), `SELECT f.name,f.media_type,f.blob_key`+messageTestFilesJoin+`
 JOIN family_conversations c ON c.id=m.conversation_id WHERE l.message_id=? AND l.file_id=? AND c.guardian_id=?`,
		r.PathValue("id"), r.PathValue("file"), guardian).Scan(&name, &media, &blob)
	if err != nil {
		core.Fail(w, r, core.E("not_found", 404))
		return
	}
	var levels map[string]int
	if user.Portal == "staff" {
		levels = map[string]int{"messages": 1}
	}
	if err = a.Engine.AuditAccess(r.Context(), user, nil, levels, "data.download", "guardian-test-file:"+r.PathValue("file")); err != nil {
		core.Fail(w, r, err)
		return
	}
	content, err := a.Vault.Get(blob)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	disposition := "attachment"
	if r.URL.Query().Get("inline") == "1" && strings.HasPrefix(media, "image/") {
		disposition = "inline"
	}
	w.Header().Set("Content-Type", media)
	w.Header().Set("Content-Disposition", mime.FormatMediaType(disposition, map[string]string{"filename": name}))
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Write(content)
}

func (a *App) guardianMessageTestFile(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	a.serveMessageTestFile(w, r, user, user.ID)
}

func (a *App) staffMessageTestFile(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	a.serveMessageTestFile(w, r, user, r.PathValue("guardian"))
}

func (a *App) guardianMessageFile(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	a.serveMessageFile(w, r, user, user.ID)
}

func (a *App) staffMessageFile(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if err := requireMessaging(user, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	a.serveMessageFile(w, r, user, r.PathValue("guardian"))
}

// --- live projection -------------------------------------------------------

// conversationEvent decides who is notified of a durable conversation event:
// the guardian when the clinic writes, and the messaging team when the
// guardian writes. Status changes and colleagues' replies refresh open views
// through pulses instead of ringing every team member's bell.
func (a *App) conversationEvent(user core.Actor, actor string, event Event) (Event, bool, error) {
	if event.Action == "conversation.avatar.changed" {
		return event, user.Portal == "staff" && core.MessagingLevel(user) >= 1, nil
	}
	if event.Action != "conversation.message" || actor == user.ID {
		return event, false, nil
	}
	guardianAuthored := actor == event.Resource
	switch user.Portal {
	case "guardian":
		return event, !guardianAuthored && event.Resource == user.ID && guardianFeatureEnabled(user, "guardian-messages"), nil
	case "staff":
		return event, guardianAuthored && core.MessagingLevel(user) >= 1, nil
	}
	return event, false, nil
}

// conversationPulse is an ephemeral live signal. It names only the
// conversation; clients fetch content through the authorized HTTP routes.
type conversationPulse struct {
	seq        int64
	Action     string `json:"action"`
	Resource   string `json:"resource"`
	GuardianID string `json:"guardianId"`
	ActorID    string `json:"actorId"`
	Portal     string `json:"portal"`
	Name       string `json:"name,omitempty"`
	CreatedAt  string `json:"createdAt"`
}

type pulseHub struct {
	mu     sync.Mutex
	seq    int64
	recent []conversationPulse
	wake   chan struct{}
}

func (a *App) messagePulses() *pulseHub {
	a.pulseOnce.Do(func() { a.pulses = &pulseHub{wake: make(chan struct{})} })
	return a.pulses
}

func (h *pulseHub) publish(p conversationPulse) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.seq++
	p.seq = h.seq
	p.CreatedAt = core.Time(time.Now())
	h.recent = append(h.recent, p)
	if len(h.recent) > 512 {
		h.recent = append([]conversationPulse(nil), h.recent[len(h.recent)-256:]...)
	}
	close(h.wake)
	h.wake = make(chan struct{})
}

// cursor returns the current position and a channel closed by the next publish.
func (h *pulseHub) cursor() (int64, <-chan struct{}) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.seq, h.wake
}

func (h *pulseHub) since(after int64) ([]conversationPulse, int64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := []conversationPulse{}
	for _, p := range h.recent {
		if p.seq > after {
			out = append(out, p)
		}
	}
	return out, h.seq
}

func pulseVisible(user core.Actor, p conversationPulse) bool {
	if p.Action == "conversation.typing" && p.ActorID == user.ID {
		return false
	}
	switch user.Portal {
	case "guardian":
		// A guardian sees the clinic's activity only, never a colleague's name
		// beyond the team member writing to them.
		return p.GuardianID == user.ID && guardianFeatureEnabled(user, "guardian-messages") && (p.Action != "conversation.typing" || p.Portal == "staff")
	case "staff":
		if core.MessagingLevel(user) < 1 {
			return false
		}
		return p.Action != "conversation.typing" || p.Portal == "guardian" || p.ActorID != user.ID
	}
	return false
}

func (a *App) deliverMessagePulses(ctx context.Context, conn *websocket.Conn, user core.Actor, after int64) (int64, error) {
	pulses, cursor := a.messagePulses().since(after)
	for _, p := range pulses {
		if !pulseVisible(user, p) {
			continue
		}
		if err := conn.Write(ctx, websocket.MessageText, []byte(core.JSON(p))); err != nil {
			return cursor, err
		}
	}
	return cursor, nil
}
