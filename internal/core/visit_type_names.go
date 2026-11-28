package core

// VisitTypeNamesSQL names the columns <alias>_name_ar and <alias>_name_en from
// the configured visit types, including disabled ones: an existing visit keeps
// its type after booking is disabled. Both arguments are internal SQL
// fragments, never request input.
func VisitTypeNamesSQL(visitType, alias string) string {
	name := func(field string) string {
		return `COALESCE((SELECT json_extract(configured_type.value,'$.` + field + `') FROM settings s,json_each(s.value,'$.visitTypes') configured_type WHERE s.key='schedule' AND json_extract(configured_type.value,'$.id')=` + visitType + ` LIMIT 1),'')`
	}
	return name("nameAr") + " AS " + alias + "_name_ar," + name("nameEn") + " AS " + alias + "_name_en"
}
