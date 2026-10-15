package operations

import (
	"net/http"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func (s *Service) receptionSlots(w http.ResponseWriter, r *http.Request) {
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	current := r.Clone(r.Context())
	query := current.URL.Query()
	query.Set("day", s.e.Now().In(loc).Format("2006-01-02"))
	current.URL.RawQuery = query.Encode()
	s.slots(w, current)
}
