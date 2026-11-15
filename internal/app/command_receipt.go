package app

import (
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

func (a *App) registerCommandReceipts() {
	a.mux.Handle("GET /api/v1/staff/command-receipts/{key}", a.Auth.Middleware("", a.readCommandReceipt))
}

func (a *App) readCommandReceipt(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	receipt, err := a.Engine.ReadCommandReceipt(r.Context(), core.ActorFrom(r.Context()), r.PathValue("key"))
	core.Handle(w, r, receipt, err)
}
