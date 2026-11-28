package operations

import "github.com/misktech/praxisrx/internal/core"

// Include disabled types: an existing visit keeps its type after booking is disabled.
// visitType is an internal SQL column expression, never request input.
func visitTypeNamesSQL(visitType string) string {
	return core.VisitTypeNamesSQL(visitType, "visit_type")
}

// visitTypeNamesAsSQL names the columns <alias>_name_ar and <alias>_name_en.
// Both arguments are internal SQL fragments, never request input.
func visitTypeNamesAsSQL(visitType, alias string) string {
	return core.VisitTypeNamesSQL(visitType, alias)
}
