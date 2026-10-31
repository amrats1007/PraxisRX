package documents

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

type PrescriptionTestStyle struct {
	Position         string  `json:"position"`
	ShowTitle        bool    `json:"showTitle"`
	Title            string  `json:"title"`
	ShowInstructions bool    `json:"showInstructions"`
	Marker           string  `json:"marker"`
	Separator        string  `json:"separator"`
	Spacing          float64 `json:"spacing"`
}

type PrescriptionTest struct {
	Name         string `json:"name"`
	Instructions string `json:"instructions,omitempty"`
}

type prescriptionTestContext struct {
	RecordID             string   `json:"recordId,omitempty"`
	PatientID            string   `json:"patientId,omitempty"`
	VisitID              string   `json:"visitId,omitempty"`
	SelectedTestOrderIDs []string `json:"selectedTestOrderIds,omitempty"`
}

func (s PrescriptionTestStyle) validate() error {
	if s.Position != "before_medicines" && s.Position != "after_medicines" && s.Position != "after_instructions" {
		return fmt.Errorf("invalid tests position")
	}
	if len(s.Title) > 300 || !finite(s.Spacing) || s.Spacing < 0 || s.Spacing > 25 {
		return fmt.Errorf("invalid tests heading or spacing")
	}
	if s.Marker != "none" && s.Marker != "bullet" && s.Marker != "number" {
		return fmt.Errorf("invalid tests marker")
	}
	if s.Separator != "none" && s.Separator != "solid" && s.Separator != "dashed" {
		return fmt.Errorf("invalid tests separator")
	}
	return nil
}

func (l Layout) testsStyle() *PrescriptionTestStyle {
	if l.PrescriptionStyle == nil {
		return nil
	}
	return l.PrescriptionStyle.Tests
}

func (l Layout) testsVisible() bool {
	for _, f := range l.Fields {
		if f.Key == "tests" && f.Visible {
			return true
		}
	}
	return false
}

func (l Layout) requestedTestsText(tests []PrescriptionTest, language string) string {
	if !l.testsVisible() {
		return ""
	}
	style := l.testsStyle()
	var lines []string
	count := 0
	for _, test := range tests {
		name := strings.TrimSpace(test.Name)
		if name == "" {
			continue
		}
		count++
		if style != nil {
			switch style.Marker {
			case "number":
				name = fmt.Sprintf("%d. %s", count, name)
			case "bullet":
				name = "• " + name
			}
		}
		lines = append(lines, name)
		if (style == nil || style.ShowInstructions) && strings.TrimSpace(test.Instructions) != "" {
			lines = append(lines, strings.TrimSpace(test.Instructions))
		}
	}
	if len(lines) == 0 {
		return ""
	}
	if style != nil && style.ShowTitle {
		title := strings.TrimSpace(style.Title)
		if title == "" {
			title = "Requested tests"
			if strings.HasPrefix(strings.ToLower(language), "ar") {
				title = "الفحوصات المطلوبة"
			}
		}
		lines = append([]string{title}, lines...)
	}
	return strings.Join(lines, "\n")
}

type prescriptionTestQuery interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func prescriptionTestSelection(body string) ([]string, error) {
	var selection struct {
		SelectedTestOrderIDs []string `json:"selectedTestOrderIds"`
	}
	err := json.Unmarshal([]byte(body), &selection)
	return selection.SelectedTestOrderIDs, err
}

func visitPrescriptionTests(ctx context.Context, q prescriptionTestQuery, patient, visit string, selectedIDs []string) ([]PrescriptionTest, error) {
	if visit == "" || (selectedIDs != nil && len(selectedIDs) == 0) {
		return nil, nil
	}
	selected := make(map[string]bool, len(selectedIDs))
	for _, id := range selectedIDs {
		selected[id] = true
	}
	rows, err := q.QueryContext(ctx, `SELECT id,name,instructions FROM test_orders WHERE patient_id=? AND visit_id=? AND status IN ('ordered','resulted') AND restricted=0 ORDER BY created_at,id`, patient, visit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var tests []PrescriptionTest
	for rows.Next() {
		var id string
		var test PrescriptionTest
		if err := rows.Scan(&id, &test.Name, &test.Instructions); err != nil {
			return nil, err
		}
		if selectedIDs != nil && !selected[id] {
			continue
		}
		tests = append(tests, test)
	}
	return tests, rows.Err()
}

func (s *Service) previewPrescriptionTests(ctx context.Context, c prescriptionTestContext) ([]PrescriptionTest, error) {
	a := core.ActorFrom(ctx)
	if a.Portal != "staff" || !core.CanAny(a, "clinical.read|records.read") {
		return nil, core.E("forbidden", 403)
	}
	patient, visit := c.PatientID, c.VisitID
	if c.RecordID != "" {
		var body string
		if err := s.e.DB.QueryRowContext(ctx, `SELECT patient_id,COALESCE(visit_id,''),body FROM records r WHERE r.id=? AND r.kind='prescription' AND r.status='saved' AND `+core.ExternalSavedRecord, c.RecordID).Scan(&patient, &visit, &body); err != nil {
			return nil, docError(err)
		}
		if c.SelectedTestOrderIDs == nil {
			var err error
			c.SelectedTestOrderIDs, err = prescriptionTestSelection(body)
			if err != nil {
				return nil, err
			}
		}
	} else if visit != "" {
		var exists int
		if err := s.e.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM visits WHERE id=? AND patient_id=?`, visit, patient).Scan(&exists); err != nil {
			return nil, err
		}
		if exists != 1 {
			return nil, core.E("not_found", 404)
		}
	}
	return visitPrescriptionTests(ctx, s.e.DB, patient, visit, c.SelectedTestOrderIDs)
}
