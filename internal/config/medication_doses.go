package config

import (
	"math"
	"strings"
)

type MedicationDose struct {
	ID           string  `json:"id"`
	NameAr       string  `json:"nameAr"`
	NameEn       string  `json:"nameEn"`
	Amount       float64 `json:"amount"`
	Unit         string  `json:"unit"`
	Schedule     string  `json:"schedule"`
	Duration     string  `json:"duration,omitempty"`
	Instructions string  `json:"instructions,omitempty"`
	Enabled      bool    `json:"enabled"`
}

func ValidMedicationDoses(doses []MedicationDose) bool {
	if len(doses) > 200 {
		return false
	}
	seen := map[string]bool{}
	for _, d := range doses {
		if strings.TrimSpace(d.ID) == "" || len(d.ID) > 80 || seen[d.ID] || strings.TrimSpace(d.NameAr) == "" || strings.TrimSpace(d.NameEn) == "" || len(d.NameAr) > 300 || len(d.NameEn) > 300 || math.IsNaN(d.Amount) || math.IsInf(d.Amount, 0) || d.Amount <= 0 || strings.TrimSpace(d.Unit) == "" || len(d.Unit) > 100 || strings.TrimSpace(d.Schedule) == "" || len(d.Schedule) > 2000 || len(d.Duration) > 2000 || len(d.Instructions) > 4000 {
			return false
		}
		seen[d.ID] = true
	}
	return true
}
