package core

// MeasurementErrorDetails contains only field definitions and validation rules.
// Observation values are deliberately excluded from the error response.
type MeasurementErrorDetails struct {
	FieldKey       string `json:"fieldKey"`
	FieldNameAr    string `json:"fieldNameAr,omitempty"`
	FieldNameEn    string `json:"fieldNameEn,omitempty"`
	LinkedFieldKey string `json:"linkedFieldKey,omitempty"`
	LinkedNameAr   string `json:"linkedNameAr,omitempty"`
	LinkedNameEn   string `json:"linkedNameEn,omitempty"`
	Reason         string `json:"reason"`
	ExpectedUnit   string `json:"expectedUnit,omitempty"`
	ActualUnit     string `json:"actualUnit,omitempty"`
}

func measurementErrorMessage(details any, lang int) string {
	d, ok := details.(MeasurementErrorDetails)
	if !ok {
		return ""
	}
	label := d.FieldNameAr
	linked := d.LinkedNameAr
	if lang == 1 {
		label, linked = d.FieldNameEn, d.LinkedNameEn
	}
	if label == "" {
		label = d.FieldKey
	}
	if d.LinkedFieldKey != "" {
		if linked == "" {
			linked = d.LinkedFieldKey
		}
		label += " / " + linked
	}
	corrections := map[string][2]string{
		"number":        {"أدخل رقمًا صالحًا.", "Enter a valid number."},
		"boolean":       {"اختر نعم أو لا.", "Choose Yes or No."},
		"date":          {"أدخل تاريخًا صالحًا.", "Enter a valid date."},
		"select":        {"حدد اختيارًا من الخيارات المتاحة.", "Choose an available option."},
		"text":          {"أدخل نصًا غير فارغ؛ إذا كان النص طويلًا فاختصره.", "Enter nonempty text; shorten it if it is too long."},
		"textarea":      {"أدخل نصًا غير فارغ؛ إذا كان النص طويلًا فاختصره.", "Enter nonempty text; shorten it if it is too long."},
		"unit_length":   {"وحدة القياس طويلة جدًا؛ راجع إعدادات القياس.", "The measurement unit is too long; review its settings."},
		"required":      {"أكمل الحقل المطلوب مع هذا القياس.", "Complete the required field for this measurement."},
		"unknown_field": {"الحقل غير موجود في إعدادات القياسات الحالية؛ حدّث الصفحة وراجع الإعدادات.", "This field is unavailable in the current measurement settings; refresh and review the settings."},
		"value":         {"أدخل قيمة صالحة لهذا الحقل.", "Enter a valid value for this field."},
		"posture":       {"حدد وضع قياس الطول: واقف أو مستلقي.", "Choose the height posture: Standing or Recumbent."},
		"time":          {"أدخل وقت قياس صالحًا لا يتجاوز وقت الخادم الحالي.", "Enter a valid measurement time no later than the current server time."},
		"linked_limit":  {"عدد الحقول المرتبطة يتجاوز الحد المسموح (30).", "The number of linked fields exceeds the limit (30)."},
	}
	var correction string
	if d.Reason == "unit" {
		expected, actual := d.ExpectedUnit, d.ActualUnit
		if lang == 1 {
			if expected == "" {
				expected = "no unit"
			}
			if actual == "" {
				actual = "no unit"
			}
			correction = "Expected unit " + expected + "; received " + actual + "."
		} else {
			if expected == "" {
				expected = "بدون وحدة"
			}
			if actual == "" {
				actual = "بدون وحدة"
			}
			correction = "الوحدة المطلوبة هي " + expected + "؛ الوحدة المرسلة هي " + actual + "."
		}
	} else if rule, exists := corrections[d.Reason]; exists {
		correction = rule[lang]
	} else {
		return ""
	}
	if lang == 1 {
		return "Measurement \"" + label + "\": " + correction
	}
	return "القياس «" + label + "»: " + correction
}
