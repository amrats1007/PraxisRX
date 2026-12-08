// Package notifications owns delivery policy only. It never authorizes source data.
package notifications

import (
	"fmt"
	"time"
	_ "time/tzdata"
)

// PolicySchema marks the simple policy: one switch per curated kind. Stored
// versions written before it carry no schema and are never evaluated.
const PolicySchema = 2

// Popup presentation is fixed; the administrator only chooses popup and sound.
const (
	PresentationSeconds = 6
	PresentationVolume  = 0.35
)

type Channels struct {
	Bell  bool `json:"bell"`
	Popup bool `json:"popup"`
	Sound bool `json:"sound"`
}

func (c Channels) Any() bool { return c.Bell || c.Popup || c.Sound }

type Portals struct {
	Staff    bool `json:"staff"`
	Guardian bool `json:"guardian"`
}

type Quiet struct {
	Enabled bool   `json:"enabled"`
	Start   string `json:"start"`
	End     string `json:"end"`
}

type Policy struct {
	Schema  int             `json:"schema"`
	Enabled bool            `json:"enabled"`
	Portals Portals         `json:"portals"`
	Popup   bool            `json:"popup"`
	Sound   bool            `json:"sound"`
	Quiet   Quiet           `json:"quiet"`
	Kinds   map[string]bool `json:"kinds"`
}

// Delivery is the outcome for one recipient. A zero Delivery writes nothing.
type Delivery struct {
	Channels
	Quiet bool
}

// DefaultPolicy is the installation policy: everything on (both portals, every
// curated kind, the on-screen popup and sound) except quiet hours.
func DefaultPolicy() Policy {
	return Normalize(Policy{Schema: PolicySchema, Enabled: true, Portals: Portals{Staff: true, Guardian: true}, Popup: true, Sound: true, Quiet: Quiet{Start: "22:00", End: "08:00"}})
}

// Normalize lists every curated kind explicitly and drops unknown ones.
func Normalize(p Policy) Policy {
	out := map[string]bool{}
	for _, k := range kinds {
		v, ok := p.Kinds[k.ID]
		if !ok {
			v = k.Default
		}
		out[k.ID] = v
	}
	p.Kinds = out
	return p
}

// ErrQuietHours names the one mistake an administrator can make in the form.
var ErrQuietHours = fmt.Errorf("notification quiet hours start and end are equal")

func Validate(p Policy) error {
	invalid := fmt.Errorf("invalid notification policy")
	if p.Schema != PolicySchema {
		return invalid
	}
	for _, clock := range []string{p.Quiet.Start, p.Quiet.End} {
		v, err := time.Parse("15:04", clock)
		if err != nil || v.Format("15:04") != clock {
			return invalid
		}
	}
	if p.Quiet.Enabled && p.Quiet.Start == p.Quiet.End {
		return ErrQuietHours
	}
	for id := range p.Kinds {
		if _, ok := KindByID(id); !ok {
			return invalid
		}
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

func (p Policy) portal(portal string) bool {
	return portal == "staff" && p.Portals.Staff || portal == "guardian" && p.Portals.Guardian
}

// KindEnabled falls back to the kind's default for a kind added after the policy was saved.
func (p Policy) KindEnabled(k Kind) bool {
	if v, ok := p.Kinds[k.ID]; ok {
		return v
	}
	return k.Default
}

// Evaluate decides one curated kind for one instant. Turned off means nothing
// at all: no bell entry, no popup, no sound and no stored decision.
func Evaluate(p Policy, k Kind, at time.Time) Delivery {
	if p.Schema != PolicySchema || !p.Enabled || !p.portal(k.Portal) || !p.KindEnabled(k) {
		return Delivery{}
	}
	quiet := QuietAt(p, at)
	return Delivery{Channels: Channels{Bell: true, Popup: p.Popup && !quiet, Sound: p.Sound && !quiet}, Quiet: quiet}
}
