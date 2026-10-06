package core

import (
	"net/http"
	"strconv"
)

// ParsePage keeps interactive reads bounded. Domain aggregation and reservation
// invariants use their complete transactional queries instead.
func ParsePage(r *http.Request) (limit, offset int, err error) {
	limit = 200
	values := r.URL.Query()
	if values.Has("limit") {
		limit, err = strconv.Atoi(values.Get("limit"))
		if err != nil || limit < 1 || limit > 500 {
			return 0, 0, E("invalid_page", 400)
		}
	}
	if values.Has("offset") {
		offset, err = strconv.Atoi(values.Get("offset"))
		if err != nil || offset < 0 || offset > 10_000_000 {
			return 0, 0, E("invalid_page", 400)
		}
	}
	return limit, offset, nil
}

func SetPageHeaders(w http.ResponseWriter, limit, offset int, hasMore bool) {
	w.Header().Set("X-Has-More", strconv.FormatBool(hasMore))
	w.Header().Set("X-Page-Limit", strconv.Itoa(limit))
	w.Header().Set("X-Page-Offset", strconv.Itoa(offset))
}

func ReplyPage[T any](w http.ResponseWriter, limit, offset int, items []T) {
	more := len(items) > limit
	if more {
		items = items[:limit]
	}
	SetPageHeaders(w, limit, offset, more)
	Reply(w, 200, items)
}
