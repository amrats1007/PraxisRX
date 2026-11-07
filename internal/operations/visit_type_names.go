package operations

// Include disabled types: an existing visit keeps its type after booking is disabled.
// visitType is an internal SQL column expression, never request input.
func visitTypeNamesSQL(visitType string) string {
	name := func(field string) string {
		return `COALESCE((SELECT json_extract(configured_type.value,'$.` + field + `') FROM settings s,json_each(s.value,'$.visitTypes') configured_type WHERE s.key='schedule' AND json_extract(configured_type.value,'$.id')=` + visitType + ` LIMIT 1),'')`
	}
	return name("nameAr") + " AS visit_type_name_ar," + name("nameEn") + " AS visit_type_name_en"
}
