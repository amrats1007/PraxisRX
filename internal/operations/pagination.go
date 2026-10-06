package operations

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
)

func pageRows(w http.ResponseWriter, r *http.Request, q queryer, statement string, args ...any) ([]map[string]any, error) {
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		return nil, err
	}
	args = append(args, limit+1, offset)
	out, err := rows(r.Context(), q, statement+" LIMIT ? OFFSET ?", args...)
	if err != nil {
		return nil, err
	}
	more := len(out) > limit
	if more {
		out = out[:limit]
	}
	core.SetPageHeaders(w, limit, offset, more)
	return out, nil
}
