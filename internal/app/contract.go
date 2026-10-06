package app

import (
	_ "embed"
	"net/http"
)

//go:embed openapi-v1.json
var apiContract []byte

func (a *App) contract(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "public, max-age=3600")
	w.Write(apiContract)
}
