package documents

import (
	"encoding/json"
	"fmt"
	"strings"
)

func validatePrescriptionRowLayout(mode string) error {
	switch mode {
	case "", "with_previous", "alone":
		return nil
	default:
		return fmt.Errorf("invalid prescription item row layout")
	}
}

func validatePrescriptionRowLayoutJSON(data []byte) error {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		return err
	}
	if raw, exists := fields["rowLayout"]; exists && string(raw) == "null" {
		return fmt.Errorf("row layout must be a string")
	}
	return nil
}

type prescriptionItemRow struct {
	Items   []int
	Columns int
	open    bool
}

// Resolve explicit pairs before shaping, because pulling a predecessor out of
// a default pair changes its available width and therefore its wrapping.
func prescriptionItemRows(modes []string, columns int) ([]prescriptionItemRow, error) {
	var rows []prescriptionItemRow
	for i, mode := range modes {
		if err := validatePrescriptionRowLayout(mode); err != nil {
			return nil, err
		}
		if mode == "with_previous" && i > 0 && modes[i-1] != "alone" {
			previous := &rows[len(rows)-1]
			previous.Items = previous.Items[:len(previous.Items)-1]
			previous.open = false
			if len(previous.Items) == 0 {
				rows = rows[:len(rows)-1]
			} else {
				// A superseded explicit pair leaves its first item inheriting
				// the template's width again, including one-column templates.
				previous.Columns = columns
			}
			rows = append(rows, prescriptionItemRow{Items: []int{i - 1, i}, Columns: 2})
		} else if mode == "alone" {
			rows = append(rows, prescriptionItemRow{Items: []int{i}, Columns: 1})
		} else if len(rows) > 0 && rows[len(rows)-1].open && len(rows[len(rows)-1].Items) < columns {
			row := &rows[len(rows)-1]
			row.Items = append(row.Items, i)
		} else {
			rows = append(rows, prescriptionItemRow{Items: []int{i}, Columns: columns, open: true})
		}
	}
	return rows, nil
}

type prescriptionTestPrintOverride struct {
	RowLayout        string `json:"rowLayout,omitempty"`
	ShowInstructions *bool  `json:"showInstructions,omitempty"`
}

func (o *prescriptionTestPrintOverride) UnmarshalJSON(data []byte) error {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		return err
	}
	if fields == nil {
		return fmt.Errorf("test print override must be an object")
	}
	var value prescriptionTestPrintOverride
	for key, raw := range fields {
		switch key {
		case "rowLayout":
			if string(raw) == "null" {
				return fmt.Errorf("row layout must be a string")
			}
			if err := json.Unmarshal(raw, &value.RowLayout); err != nil {
				return err
			}
		case "showInstructions":
			var show bool
			if string(raw) == "null" {
				return fmt.Errorf("show instructions must be boolean")
			}
			if err := json.Unmarshal(raw, &show); err != nil {
				return err
			}
			value.ShowInstructions = &show
		default:
			return fmt.Errorf("invalid test print override field")
		}
	}
	if err := validatePrescriptionRowLayout(value.RowLayout); err != nil {
		return err
	}
	*o = value
	return nil
}

type prescriptionTestPrintOverrides map[string]prescriptionTestPrintOverride

func (o *prescriptionTestPrintOverrides) UnmarshalJSON(data []byte) error {
	type overrides prescriptionTestPrintOverrides
	var value overrides
	if err := json.Unmarshal(data, &value); err != nil {
		return err
	}
	if value == nil {
		return fmt.Errorf("test print overrides must be an object")
	}
	if len(value) > 250 {
		return fmt.Errorf("too many test print overrides")
	}
	for id := range value {
		if strings.TrimSpace(id) == "" {
			return fmt.Errorf("test order ID required")
		}
	}
	*o = prescriptionTestPrintOverrides(value)
	return nil
}

func savedPrescriptionTestPrintOverrides(body string) (prescriptionTestPrintOverrides, error) {
	var saved struct {
		Overrides prescriptionTestPrintOverrides `json:"testPrintOverrides"`
	}
	err := json.Unmarshal([]byte(body), &saved)
	return saved.Overrides, err
}

func applyPrescriptionTestPrintOverrides(tests []PrescriptionTest, overrides prescriptionTestPrintOverrides) {
	for i := range tests {
		if override, ok := overrides[tests[i].ID]; ok {
			tests[i].RowLayout = override.RowLayout
			tests[i].ShowInstructions = override.ShowInstructions
		}
	}
}
