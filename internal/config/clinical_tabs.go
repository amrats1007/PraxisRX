package config

import (
	"regexp"
	"strings"
	"unicode/utf8"
)

// BuiltinClinicalTabs are the physician examination workspace tabs supplied by
// the application. Administrators may hide, rename, reorder or re-icon them, but
// never delete them; their content stays defined by the application.
var BuiltinClinicalTabs = []string{
	"visitIntake",
	"clinicalProfile",
	"medicalExamination",
	"diagnosis",
	"growth",
	"vaccine",
	"test",
	"prescription",
	"treatmentPlan",
	"followup",
}

// ClinicalTabIcons is the closed set of icons an administrator may choose.
var ClinicalTabIcons = []string{
	"stethoscope", "clipboard", "file", "chart", "pen", "pill", "syringe",
	"calendar", "heart", "activity", "brain", "eye", "ear", "baby",
	"thermometer", "bone", "smile", "notebook", "microscope", "droplet",
	"wind", "apple", "ruler", "flask", "shield",
}

// CustomClinicalTabPrefix starts every administrator-added tab identifier.
// Records saved from a custom tab use the kind CustomClinicalTabKindPrefix+ID.
const (
	CustomClinicalTabPrefix     = "custom-"
	CustomClinicalTabKindPrefix = "custom_tab:"
	maxClinicalTabs             = 40
	maxClinicalTabName          = 80
)

var customClinicalTabID = regexp.MustCompile(`^custom-[a-z0-9]{4,40}$`)

type ClinicalTab struct {
	ID      string             `json:"id"`
	Custom  bool               `json:"custom,omitempty"`
	Enabled bool               `json:"enabled"`
	NameAr  string             `json:"nameAr,omitempty"`
	NameEn  string             `json:"nameEn,omitempty"`
	Icon    string             `json:"icon,omitempty"`
	Fields  []ExaminationField `json:"fields,omitempty"`
}

type ClinicalTabs struct {
	DefaultTab string        `json:"defaultTab,omitempty"`
	Tabs       []ClinicalTab `json:"tabs"`
}

func knownClinicalTabIcon(icon string) bool {
	for _, known := range ClinicalTabIcons {
		if icon == known {
			return true
		}
	}
	return false
}

func builtinClinicalTab(id string) bool {
	for _, known := range BuiltinClinicalTabs {
		if id == known {
			return true
		}
	}
	return false
}

func validClinicalTabName(name string, required bool) bool {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return !required && name == ""
	}
	return trimmed == name && utf8.RuneCountInString(name) <= maxClinicalTabName
}

// Valid checks the tab layout. Built-in tabs omitted from the list keep their
// default position after the listed tabs, so at least one tab always remains.
func (t *ClinicalTabs) Valid() bool {
	if t == nil {
		return true
	}
	if t.Tabs == nil || len(t.Tabs) > maxClinicalTabs {
		return false
	}
	seen := map[string]bool{}
	enabled := map[string]bool{}
	for _, tab := range t.Tabs {
		if seen[tab.ID] || (tab.Icon != "" && !knownClinicalTabIcon(tab.Icon)) {
			return false
		}
		seen[tab.ID] = true
		if tab.Custom {
			if !customClinicalTabID.MatchString(tab.ID) || !validClinicalTabName(tab.NameAr, true) || !validClinicalTabName(tab.NameEn, true) || len(tab.Fields) == 0 || !ValidExaminationFields(tab.Fields) {
				return false
			}
		} else if !builtinClinicalTab(tab.ID) || !validClinicalTabName(tab.NameAr, false) || !validClinicalTabName(tab.NameEn, false) || len(tab.Fields) > 0 {
			return false
		}
		if tab.Enabled {
			enabled[tab.ID] = true
		}
	}
	for _, id := range BuiltinClinicalTabs {
		if !seen[id] {
			enabled[id] = true
		}
	}
	if len(enabled) == 0 {
		return false
	}
	return t.DefaultTab == "" || enabled[t.DefaultTab]
}

// CustomClinicalTab returns the configured custom tab for a record kind.
func (t *ClinicalTabs) CustomClinicalTab(kind string) (ClinicalTab, bool) {
	if t == nil || !strings.HasPrefix(kind, CustomClinicalTabKindPrefix) {
		return ClinicalTab{}, false
	}
	id := strings.TrimPrefix(kind, CustomClinicalTabKindPrefix)
	for _, tab := range t.Tabs {
		if tab.Custom && tab.ID == id {
			return tab, true
		}
	}
	return ClinicalTab{}, false
}
