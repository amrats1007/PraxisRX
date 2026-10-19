package operations

import (
	"context"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/measurements"
)

// validateConfiguredMeasurements validates changed values against their field
// definitions. Unchanged historical observations survive definition retirement
// and type changes without being rewritten under a different interpretation.
func (s *Service) validateConfiguredMeasurements(ctx context.Context, q queryer, values, previous map[string]Measurement) error {
	if len(values) == 0 {
		return nil
	}
	fields, err := intakeFields(ctx, q)
	if err != nil {
		return err
	}
	definitions := map[string]intakeField{}
	for _, field := range fields {
		definitions[field.Key] = field
	}
	for key, value := range values {
		before, existed := previous[key]
		if existed && core.JSON(before) == core.JSON(value) {
			continue
		}
		field, configured := definitions[key]
		if !configured {
			// Older clients may capture a built-in clinical measurement independently
			// of the reception layout. Its numeric meaning and canonical unit remain fixed.
			if unit, known := measurements.Units[key]; known && unit == value.Unit && len(value.LinkedValues) == 0 {
				if _, ok := measurements.Number(value.Value); ok {
					continue
				}
			}
			return core.E("invalid_observations", 400)
		}
		linked := map[string]any{}
		for linkedKey, linkedValue := range value.LinkedValues {
			linked[linkedKey] = linkedValue
		}
		known := map[string]bool{}
		for _, link := range field.LinkedFields {
			known[link.Key] = true
		}
		// Preserve removed linked definitions only when their historical value has
		// not changed. A caller cannot introduce arbitrary unregistered fields.
		for linkedKey, linkedValue := range linked {
			if !known[linkedKey] && existed {
				if oldValue, present := before.LinkedValues[linkedKey]; present && core.JSON(oldValue) == core.JSON(linkedValue) {
					delete(linked, linkedKey)
				}
			}
		}
		if value.Unit != field.Unit || measurements.ValidateValue(field, value.Value, linked) != nil {
			return core.E("invalid_observations", 400)
		}
	}
	return nil
}
