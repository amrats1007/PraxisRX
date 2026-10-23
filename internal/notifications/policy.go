// Package notifications owns delivery policy only. It never authorizes source data.
package notifications

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"
	_ "time/tzdata"
)

type Channels struct {
	Bell  bool `json:"bell"`
	Popup bool `json:"popup"`
	Sound bool `json:"sound"`
}

func (c Channels) Any() bool { return c.Bell || c.Popup || c.Sound }

type Defaults struct {
	Channels
	IncludeOwn bool `json:"includeOwn"`
}
type Rule struct {
	ID          string `json:"id"`
	Scope       string `json:"scope"`
	Target      string `json:"target,omitempty"`
	Recipient   string `json:"recipient"`
	RecipientID string `json:"recipientId,omitempty"`
	Enabled     *bool  `json:"enabled,omitempty"`
	Bell        *bool  `json:"bell,omitempty"`
	Popup       *bool  `json:"popup,omitempty"`
	Sound       *bool  `json:"sound,omitempty"`
	IncludeOwn  *bool  `json:"includeOwn,omitempty"`
}
type Policy struct {
	Enabled bool `json:"enabled"`
	Portals struct {
		Staff    bool `json:"staff"`
		Guardian bool `json:"guardian"`
	} `json:"portals"`
	Defaults Defaults `json:"defaults"`
	Quiet    struct {
		Enabled bool   `json:"enabled"`
		Start   string `json:"start"`
		End     string `json:"end"`
	} `json:"quiet"`
	Mute struct {
		Until       string `json:"until"`
		AllChannels bool   `json:"allChannels"`
	} `json:"mute"`
	Presentation struct {
		DurationSeconds int     `json:"durationSeconds"`
		Volume          float64 `json:"volume"`
	} `json:"presentation"`
	Rules []Rule `json:"rules"`
}
type Recipient struct {
	ID            string
	Portal        string
	WorkspaceRole string
	AccessRoleID  string
}
type Result struct {
	Delivery Channels `json:"delivery"`
	ReasonAr string   `json:"reasonAr"`
	ReasonEn string   `json:"reasonEn"`
	Quiet    bool     `json:"-"`
	Muted    bool     `json:"-"`
}

func DefaultPolicy() Policy {
	p := Policy{Enabled: true, Defaults: Defaults{Channels: Channels{Bell: true}, IncludeOwn: true}, Rules: []Rule{}}
	p.Portals.Staff = true
	p.Portals.Guardian = true
	p.Quiet.Start = "22:00"
	p.Quiet.End = "08:00"
	p.Presentation.DurationSeconds = 6
	p.Presentation.Volume = .35
	return p
}
func Validate(p Policy) error {
	invalid := func() error { return fmt.Errorf("invalid notification policy") }
	if len(p.Rules) > 2000 || p.Presentation.DurationSeconds < 3 || p.Presentation.DurationSeconds > 30 || math.IsNaN(p.Presentation.Volume) || p.Presentation.Volume < 0 || p.Presentation.Volume > 1 {
		return invalid()
	}
	for _, clock := range []string{p.Quiet.Start, p.Quiet.End} {
		v, e := time.Parse("15:04", clock)
		if e != nil || v.Format("15:04") != clock {
			return invalid()
		}
	}
	if p.Quiet.Enabled && p.Quiet.Start == p.Quiet.End {
		return invalid()
	}
	if p.Mute.Until != "" {
		if _, err := time.Parse(time.RFC3339, p.Mute.Until); err != nil {
			return invalid()
		}
	}
	ids, selectors := map[string]bool{}, map[string]bool{}
	for _, r := range p.Rules {
		if strings.TrimSpace(r.ID) == "" || len(r.ID) > 128 || ids[r.ID] || len(r.RecipientID) > 128 {
			return invalid()
		}
		ids[r.ID] = true
		switch r.Scope {
		case "all":
			if r.Target != "" {
				return invalid()
			}
		case "category":
			if !KnownCategory(r.Target) {
				return invalid()
			}
		case "event":
			if !KnownEvent(r.Target) {
				return invalid()
			}
		default:
			return invalid()
		}
		switch r.Recipient {
		case "everyone":
			if r.RecipientID != "" {
				return invalid()
			}
		case "workspaceRole":
			if r.RecipientID != "admin" && r.RecipientID != "doctor" && r.RecipientID != "assistant" && r.RecipientID != "guardian" {
				return invalid()
			}
		case "accessRole", "account":
			if strings.TrimSpace(r.RecipientID) == "" {
				return invalid()
			}
		default:
			return invalid()
		}
		selector := r.Scope + "\x00" + r.Target + "\x00" + r.Recipient + "\x00" + r.RecipientID
		if selectors[selector] {
			return invalid()
		}
		selectors[selector] = true
	}
	return nil
}
func QuietAt(p Policy, now time.Time) bool {
	if !p.Quiet.Enabled {
		return false
	}
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return true
	}
	clock := now.In(loc).Format("15:04")
	if p.Quiet.Start < p.Quiet.End {
		return clock >= p.Quiet.Start && clock < p.Quiet.End
	}
	return clock >= p.Quiet.Start || clock < p.Quiet.End
}
func MutedAt(p Policy, now time.Time) bool {
	until, err := time.Parse(time.RFC3339, p.Mute.Until)
	return err == nil && now.Before(until)
}
func Evaluate(p Policy, action string, user Recipient, own bool, now time.Time) Result {
	out := Result{Delivery: p.Defaults.Channels, ReasonAr: "القيم الافتراضية؛ إذا كان الحساب مخولاً للاطلاع على الحدث", ReasonEn: "Defaults; if this account is entitled to see the event"}
	stop := func(ar, en string) Result {
		out.Delivery = Channels{}
		out.ReasonAr = ar
		out.ReasonEn = en
		return out
	}
	if !p.Enabled {
		return stop("الإشعارات متوقفة للنظام", "System notifications are disabled")
	}
	if user.Portal != "staff" && user.Portal != "guardian" || user.Portal == "staff" && !p.Portals.Staff || user.Portal == "guardian" && !p.Portals.Guardian {
		return stop("الإشعارات متوقفة لهذه البوابة", "Notifications are disabled for this portal")
	}
	enabled, includeOwn := true, p.Defaults.IncludeOwn
	category := EventFor(action).Category
	rules := append([]Rule{}, p.Rules...)
	rank := func(r Rule) int {
		scope := map[string]int{"all": 0, "category": 1, "event": 2}[r.Scope]
		recipient := map[string]int{"everyone": 0, "workspaceRole": 1, "accessRole": 2, "account": 3}[r.Recipient]
		return recipient*3 + scope
	}
	sort.Slice(rules, func(i, j int) bool { return rank(rules[i]) < rank(rules[j]) })
	for _, r := range rules {
		if r.Scope == "category" && r.Target != category || r.Scope == "event" && r.Target != action {
			continue
		}
		match := r.Recipient == "everyone" || r.Recipient == "workspaceRole" && (r.RecipientID == user.WorkspaceRole || user.Portal == "guardian" && r.RecipientID == "guardian") || r.Recipient == "accessRole" && r.RecipientID == user.AccessRoleID || r.Recipient == "account" && r.RecipientID == user.ID
		if !match {
			continue
		}
		if r.Enabled != nil {
			enabled = *r.Enabled
		}
		if r.Bell != nil {
			out.Delivery.Bell = *r.Bell
		}
		if r.Popup != nil {
			out.Delivery.Popup = *r.Popup
		}
		if r.Sound != nil {
			out.Delivery.Sound = *r.Sound
		}
		if r.IncludeOwn != nil {
			includeOwn = *r.IncludeOwn
		}
		out.ReasonAr, out.ReasonEn = ruleExplanation(r)
	}
	if !enabled {
		return stop("موقوف حسب قواعد الإشعارات", "Suppressed by notification rules")
	}
	if own && !includeOwn {
		return stop("استبعاد العمليات التي نفذها المستلم", "Recipient's own operations are excluded")
	}
	out.Quiet = QuietAt(p, now)
	out.Muted = MutedAt(p, now)
	if out.Muted && p.Mute.AllChannels {
		return stop("كتم مؤقت لجميع القنوات", "Temporary mute of all channels")
	}
	if out.Quiet || out.Muted {
		out.Delivery.Popup = false
		out.Delivery.Sound = false
		if out.Muted {
			out.ReasonAr = "كتم مؤقت للتنبيه المرئي والصوت"
			out.ReasonEn = "Temporary mute of popup and sound"
		} else {
			out.ReasonAr = "فترة الهدوء؛ التنبيه المرئي والصوت متوقفان"
			out.ReasonEn = "Quiet hours; popup and sound are suppressed"
		}
	}
	if !out.Delivery.Any() && !out.Quiet && !out.Muted {
		out.ReasonAr = "جميع قنوات الإشعارات متوقفة"
		out.ReasonEn = "All notification channels are disabled"
	}
	return out
}

func ruleExplanation(r Rule) (string, string) {
	ar, en := "جميع الأحداث", "All events"
	if r.Scope == "event" {
		label := EventFor(r.Target)
		ar, en = label.TitleAr, label.TitleEn
	}
	if r.Scope == "category" {
		for _, category := range Categories() {
			if category.ID == r.Target {
				ar, en = category.TitleAr, category.TitleEn
				break
			}
		}
	}
	recipientAr, recipientEn := "الجميع", "Everyone"
	switch r.Recipient {
	case "workspaceRole":
		labels := map[string][2]string{"admin": {"الإدارة", "Administration"}, "doctor": {"الطبيب", "Doctor"}, "assistant": {"الاستقبال", "Reception"}, "guardian": {"ولي الأمر", "Guardian"}}
		if label, ok := labels[r.RecipientID]; ok {
			recipientAr, recipientEn = label[0], label[1]
		}
	case "accessRole":
		recipientAr, recipientEn = "دور الوصول المعين", "Assigned access role"
	case "account":
		recipientAr, recipientEn = "الحساب المحدد", "Selected account"
	}
	return "قاعدة " + ar + " / " + recipientAr + "؛ إذا كان الحساب مخولاً للاطلاع على الحدث", "Rule: " + en + " / " + recipientEn + "; if this account is entitled to see the event"
}
