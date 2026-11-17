package documents

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

type PrescriptionTestStyle struct {
	Position         string  `json:"position"`
	TestsPerRow      int     `json:"testsPerRow,omitempty"`
	NameLanguage     string  `json:"nameLanguage,omitempty"`
	ShowTitle        bool    `json:"showTitle"`
	Title            string  `json:"title"`
	ShowInstructions bool    `json:"showInstructions"`
	Marker           string  `json:"marker"`
	Separator        string  `json:"separator"`
	Spacing          float64 `json:"spacing"`
}

type PrescriptionTest struct {
	ID               string `json:"id,omitempty"`
	Name             string `json:"name"`
	NameAr           string `json:"nameAr,omitempty"`
	NameEn           string `json:"nameEn,omitempty"`
	Instructions     string `json:"instructions,omitempty"`
	RowLayout        string `json:"rowLayout,omitempty"`
	ShowInstructions *bool  `json:"showInstructions,omitempty"`
}

func (t *PrescriptionTest) UnmarshalJSON(data []byte) error {
	type displayFields PrescriptionTest
	var fields displayFields
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&fields); err != nil {
		return err
	}
	if err := validatePrescriptionRowLayoutJSON(data); err != nil {
		return err
	}
	if err := validatePrescriptionRowLayout(fields.RowLayout); err != nil {
		return err
	}
	var raw struct {
		ShowInstructions json.RawMessage `json:"showInstructions"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	if string(raw.ShowInstructions) == "null" {
		return fmt.Errorf("show instructions must be boolean")
	}
	*t = PrescriptionTest(fields)
	return nil
}

type prescriptionTestContext struct {
	RecordID             string                         `json:"recordId,omitempty"`
	PatientID            string                         `json:"patientId,omitempty"`
	VisitID              string                         `json:"visitId,omitempty"`
	SelectedTestOrderIDs []string                       `json:"selectedTestOrderIds,omitempty"`
	TestPrintOverrides   prescriptionTestPrintOverrides `json:"testPrintOverrides,omitempty"`
}

func (s PrescriptionTestStyle) validate() error {
	if s.TestsPerRow < 0 || s.TestsPerRow > 2 {
		return fmt.Errorf("invalid tests per row")
	}
	if s.NameLanguage != "" && s.NameLanguage != "ar" && s.NameLanguage != "en" {
		return fmt.Errorf("invalid test name language")
	}
	if s.Position != "before_medicines" && s.Position != "after_medicines" && s.Position != "after_instructions" {
		return fmt.Errorf("invalid tests position")
	}
	if len(s.Title) > 300 || !finite(s.Spacing) || s.Spacing < 0 || s.Spacing > 25 {
		return fmt.Errorf("invalid tests heading or spacing")
	}
	if s.Marker != "none" && s.Marker != "bullet" && s.Marker != "dash" && s.Marker != "number" {
		return fmt.Errorf("invalid tests marker")
	}
	if s.Separator != "none" && s.Separator != "solid" && s.Separator != "dashed" {
		return fmt.Errorf("invalid tests separator")
	}
	return nil
}

func (s PrescriptionTestStyle) columns() int {
	if s.TestsPerRow == 2 {
		return 2
	}
	return 1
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
	return l.requestedTestContent(tests, language).text()
}

type prescriptionTestContent struct {
	Heading    string
	Items      []string
	RowLayouts []string
}

func (c prescriptionTestContent) text() string {
	lines := c.Items
	if c.Heading != "" {
		lines = append([]string{c.Heading}, lines...)
	}
	return strings.Join(lines, "\n")
}

var defaultTestsMarkerField = Field{Alignment: "right", RTL: true}

func (l Layout) requestedTestContent(tests []PrescriptionTest, language string) prescriptionTestContent {
	var content prescriptionTestContent
	if !l.testsVisible() {
		return content
	}
	style := l.testsStyle()
	nameLanguage := "en"
	if strings.HasPrefix(strings.ToLower(strings.TrimSpace(language)), "ar") {
		nameLanguage = "ar"
	}
	if style != nil && style.NameLanguage != "" {
		nameLanguage = style.NameLanguage
	}
	for _, test := range tests {
		name := strings.TrimSpace(test.Name)
		if localized := prescriptionLocalizedName(nameLanguage, test.NameAr, test.NameEn); localized != "" {
			name = strings.TrimSpace(localized)
		}
		if name == "" {
			continue
		}
		if style != nil && style.Marker != "none" {
			field := defaultTestsMarkerField
			for _, f := range l.Fields {
				if f.Key == "tests" {
					field = f
				}
			}
			name, _, _ = placeLineMarker(style.Marker, len(content.Items), name, field)
		}
		showInstructions := style == nil || style.ShowInstructions
		if test.ShowInstructions != nil {
			showInstructions = *test.ShowInstructions
		}
		if showInstructions && strings.TrimSpace(test.Instructions) != "" {
			name += "\n" + strings.TrimSpace(test.Instructions)
		}
		content.Items = append(content.Items, name)
		content.RowLayouts = append(content.RowLayouts, test.RowLayout)
	}
	if len(content.Items) == 0 {
		return content
	}
	if style != nil && style.ShowTitle {
		title := strings.TrimSpace(style.Title)
		if title == "" {
			title = "Requested tests"
			if strings.HasPrefix(strings.ToLower(language), "ar") {
				title = "الفحوصات المطلوبة"
			}
		}
		content.Heading = title
	}
	return content
}

// Structured items keep each test's instructions in its own column. The same
// shaped rows are used by the bounded-field and paginated flow renderers.
func shapeTestRows(field Field, style PrescriptionTestStyle, content prescriptionTestContent, paperHeight float64, budget *flowBudget) ([][][]drawnLine, error) {
	field.Y, field.Height = 0, 1e9
	shape := func(text string, x, width float64) ([]drawnLine, error) {
		f := field
		f.X, f.Width = x, width
		return shapeFlowField(f, text, paperHeight, budget)
	}
	var rows [][][]drawnLine
	if content.Heading != "" {
		lines, err := shape(content.Heading, field.X, field.Width)
		if err != nil {
			return nil, err
		}
		rows = append(rows, [][]drawnLine{lines})
	}
	modes := make([]string, len(content.Items))
	copy(modes, content.RowLayouts)
	groups, err := prescriptionItemRows(modes, style.columns())
	if err != nil {
		return nil, err
	}
	for _, row := range groups {
		width := (field.Width - float64(row.Columns-1)*prescriptionColumnGap) / float64(row.Columns)
		if width <= 1 {
			return nil, fmt.Errorf("invalid tests column width")
		}
		var shaped [][]drawnLine
		for column, i := range row.Items {
			if field.RTL {
				column = row.Columns - 1 - column
			}
			lines, err := shape(content.Items[i], field.X+float64(column)*(width+prescriptionColumnGap), width)
			if err != nil {
				return nil, err
			}
			if len(lines) == 0 {
				return nil, fmt.Errorf("empty test content")
			}
			shaped = append(shaped, lines)
		}
		rows = append(rows, shaped)
	}
	return rows, nil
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
	rows, err := q.QueryContext(ctx, `SELECT id,name,instructions,category FROM test_orders WHERE patient_id=? AND visit_id=? AND status IN ('ordered','resulted') AND restricted=0 ORDER BY created_at,id`, patient, visit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var tests []PrescriptionTest
	var categories []string
	for rows.Next() {
		var category string
		var test PrescriptionTest
		if err := rows.Scan(&test.ID, &test.Name, &test.Instructions, &category); err != nil {
			return nil, err
		}
		if selectedIDs != nil && !selected[test.ID] {
			continue
		}
		tests = append(tests, test)
		categories = append(categories, category)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	if len(tests) == 0 {
		return tests, nil
	}
	var raw string
	if err := q.QueryRowContext(ctx, `SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&raw); err != nil {
		if err == sql.ErrNoRows {
			return tests, nil
		}
		return nil, err
	}
	var catalog struct {
		Investigations []struct {
			NameAr, NameEn, Category string
		}
	}
	if err := json.Unmarshal([]byte(raw), &catalog); err != nil {
		return nil, err
	}
	key := func(value string) string { return strings.ToLower(strings.Join(strings.Fields(value), " ")) }
	for i := range tests {
		var match *PrescriptionTest
		for _, item := range catalog.Investigations {
			category := strings.TrimSpace(item.Category)
			if category == "" {
				category = "other"
			}
			name := key(tests[i].Name)
			if key(category) != key(categories[i]) || (name != key(item.NameAr) && name != key(item.NameEn)) {
				continue
			}
			// A historical free-text name is not a catalog identity. Do not
			// guess a translation when the name/category matches several items.
			if match != nil {
				match = nil
				break
			}
			match = &PrescriptionTest{NameAr: item.NameAr, NameEn: item.NameEn}
		}
		if match != nil {
			tests[i].NameAr, tests[i].NameEn = match.NameAr, match.NameEn
		}
	}
	return tests, nil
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
		if c.TestPrintOverrides == nil {
			var err error
			c.TestPrintOverrides, err = savedPrescriptionTestPrintOverrides(body)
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
	tests, err := visitPrescriptionTests(ctx, s.e.DB, patient, visit, c.SelectedTestOrderIDs)
	if err != nil {
		return nil, err
	}
	applyPrescriptionTestPrintOverrides(tests, c.TestPrintOverrides)
	return tests, nil
}
