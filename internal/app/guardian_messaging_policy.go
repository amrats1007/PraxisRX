package app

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

// messagingPolicyView tells a conversation viewer what the administration's
// guardian messaging settings allow right now. The server enforces the same
// decision on every send; the view only shapes the composer.
type messagingPolicyView struct {
	Mode             string `json:"mode"`
	CanSend          bool   `json:"canSend"`
	Reason           string `json:"reason,omitempty"`
	Photos           bool   `json:"photos"`
	Files            bool   `json:"files"`
	Voice            bool   `json:"voice"`
	WorkingHoursOnly bool   `json:"workingHoursOnly"`
	ChangesAt        string `json:"changesAt,omitempty"`
}

func messagingSchedule(ctx context.Context, q core.AccessQueryer) (config.Schedule, bool, error) {
	var raw string
	var out config.Schedule
	err := q.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='schedule'").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return out, false, nil
	}
	if err != nil {
		return out, false, err
	}
	if json.Unmarshal([]byte(raw), &out) != nil || !out.HasWorkingHours() {
		return out, false, nil
	}
	return out, true, nil
}

func (a *App) messagingPolicy(ctx context.Context, q core.AccessQueryer, viewer core.Actor, now time.Time) (messagingPolicyView, error) {
	setting, err := core.ReadGuardianMessaging(ctx, q)
	if err != nil {
		return messagingPolicyView{}, err
	}
	view := messagingPolicyView{Mode: setting.Mode, CanSend: true, Photos: setting.Photos, Files: setting.Files, Voice: setting.Voice, WorkingHoursOnly: setting.WorkingHoursOnly}
	if viewer.Portal != "guardian" {
		// Clinic team attachments and hours are not restricted.
		view.Photos, view.Files, view.Voice = true, true, true
		if setting.Mode == core.GuardianMessagingDisabled {
			view.CanSend, view.Reason = false, "guardianMessagesDisabled"
		}
		return view, nil
	}
	switch setting.Mode {
	case core.GuardianMessagingDisabled:
		view.CanSend, view.Reason = false, "guardianMessagesDisabled"
		return view, nil
	case core.GuardianMessagingReadOnly:
		view.CanSend, view.Reason = false, "readOnly"
		return view, nil
	}
	if setting.WorkingHoursOnly {
		schedule, configured, err := messagingSchedule(ctx, q)
		if err != nil {
			return view, err
		}
		if configured {
			open, changesAt := schedule.MessagingWindow(now)
			if !changesAt.IsZero() {
				view.ChangesAt = core.Time(changesAt)
			}
			if !open {
				view.CanSend, view.Reason = false, "outsideHours"
			}
		}
	}
	return view, nil
}

// messageAttachmentKind classifies a validated attachment media type.
func messageAttachmentKind(media string) string {
	switch {
	case media == "":
		return ""
	case media == messageAudioType:
		return "voice"
	case strings.HasPrefix(media, "image/"):
		return "photos"
	default:
		return "files"
	}
}

// requireMessagingSend checks the administration's guardian messaging policy
// for a send (or typing signal when media is empty and typing is true).
func (a *App) requireMessagingSend(ctx context.Context, q core.AccessQueryer, user core.Actor, now time.Time, media string) error {
	policy, err := a.messagingPolicy(ctx, q, user, now)
	if err != nil {
		return err
	}
	if !policy.CanSend {
		switch policy.Reason {
		case "readOnly":
			return core.E("guardian_messages_read_only", 403)
		case "outsideHours":
			details := map[string]any{}
			if policy.ChangesAt != "" {
				details["changesAt"] = policy.ChangesAt
			}
			return core.WithDetails(core.E("messages_outside_hours", 409), details)
		default:
			return core.E("guardian_messages_disabled", 403)
		}
	}
	allowed := map[string]bool{"": true, "photos": policy.Photos, "files": policy.Files, "voice": policy.Voice}
	if kind := messageAttachmentKind(media); !allowed[kind] {
		return core.WithDetails(core.E("message_attachment_type_disabled", 400), map[string]any{"attachment": kind})
	}
	return nil
}
