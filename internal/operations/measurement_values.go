package operations

import (
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/measurements"
)

func measurementDetails(field intakeField, reason string) core.MeasurementErrorDetails {
	// Legacy settings may omit labels for built-in measurements.
	canonicalFields := append(measurements.DefaultSettings().Fields, intakeField{Key: "temperature", NameAr: "درجة الحرارة", NameEn: "Temperature"})
	for _, canonical := range canonicalFields {
		if canonical.Key == field.Key {
			if field.NameAr == "" {
				field.NameAr = canonical.NameAr
			}
			if field.NameEn == "" {
				field.NameEn = canonical.NameEn
			}
		}
	}
	return core.MeasurementErrorDetails{FieldKey: field.Key, FieldNameAr: field.NameAr, FieldNameEn: field.NameEn, Reason: reason}
}

func measurementUnitError(code, key, expected, actual string) error {
	details := measurementDetails(intakeField{Key: key}, "unit")
	details.ExpectedUnit, details.ActualUnit = expected, actual
	return core.WithDetails(core.E(code, 400), details)
}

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
			return core.WithDetails(core.E("invalid_observations", 400), measurementDetails(intakeField{Key: key}, "unknown_field"))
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
		if value.Unit != field.Unit {
			details := measurementDetails(field, "unit")
			details.ExpectedUnit, details.ActualUnit = field.Unit, value.Unit
			return core.WithDetails(core.E("invalid_observations", 400), details)
		}
		if err := measurements.ValidateValue(field, value.Value, linked); err != nil {
			details := measurementDetails(field, "value")
			var invalid *measurements.ValueError
			if errors.As(err, &invalid) {
				details.Reason, details.LinkedFieldKey = invalid.Reason, invalid.LinkedKey
				for _, link := range field.LinkedFields {
					if link.Key == invalid.LinkedKey {
						details.LinkedNameAr, details.LinkedNameEn = link.NameAr, link.NameEn
					}
				}
			}
			return core.WithDetails(core.E("invalid_observations", 400), details)
		}
	}
	return nil
}
