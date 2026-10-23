package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"time"
)

func (s *Service) registerStock(mux *http.ServeMux, mw core.Middleware) {
	s.route(mux, mw, "GET", "staff/vaccine-options", "clinical.write|vaccinations.administer|stock.manage", false, s.vaccineOptions)
	s.route(mux, mw, "GET", "staff/stock", "stock.manage", false, s.stock)
	s.route(mux, mw, "GET", "staff/stock/movements", "stock.manage", false, func(w http.ResponseWriter, r *http.Request) {
		where, args := "1=1", []any{}
		for field, column := range map[string]string{"productId": "product_id", "lotId": "lot_id", "containerId": "container_id"} {
			if v := r.URL.Query().Get(field); v != "" {
				where += " AND " + column + "=?"
				args = append(args, v)
			}
		}
		out, err := pageRows(w, r, s.E.DB, "SELECT * FROM stock_movements WHERE "+where+" ORDER BY created_at DESC,id DESC", args...)
		core.Handle(w, r, out, err)
	})
	s.route(mux, mw, "POST", "staff/stock/products", "stock.manage", false, s.product)
	s.route(mux, mw, "POST", "staff/stock/receive", "stock.manage", false, s.receive)
	for _, scope := range []string{"containers", "lots"} {
		scope := scope
		actions := []string{"quarantine", "release"}
		if scope == "containers" {
			actions = append(actions, "open", "waste", "adjust")
		}
		for _, action := range actions {
			action := action
			s.route(mux, mw, "POST", "staff/stock/"+scope+"/{id}/"+action, "stock.manage", false, func(w http.ResponseWriter, r *http.Request) { s.changeStock(w, r, scope, action) })
		}
	}
	s.route(mux, mw, "POST", "staff/vaccinations", "clinical.write", false, s.vaccination)
	s.route(mux, mw, "POST", "staff/stock/discrepancies/{id}/resolve", "stock.manage", false, s.resolveDiscrepancy)
}

// Operational selectors receive only product identity and usable container balances.
// Inventory administration, ledger history and discrepancies remain stock.manage-only.
func (s *Service) vaccineOptions(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	tx, err := s.E.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	products, err := rows(ctx, tx, "SELECT id,name,unit FROM stock_products ORDER BY name,id")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	candidates, err := rows(ctx, tx, "SELECT c.id,l.product_id FROM stock_containers c JOIN stock_lots l ON l.id=c.lot_id WHERE c.quarantined=0 AND l.quarantined=0 ORDER BY l.expires_at,c.created_at,c.id")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	available := []map[string]any{}
	now := s.E.Now()
	for _, candidate := range candidates {
		state, err := container(ctx, tx, candidate["id"].(string))
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		if state.usable(now, 1) == nil {
			available = append(available, map[string]any{"id": candidate["id"], "productId": state.ProductID, "balance": state.Balance})
		}
	}
	if err = tx.Commit(); err != nil {
		core.Fail(w, r, err)
		return
	}
	core.Reply(w, 200, map[string]any{"products": products, "containers": available})
}

type containerState struct {
	ProductID, LotID, ExpiresAt string
	OpenedAt, UsableUntil       sql.NullString
	LotQuarantined, Quarantined bool
	Balance                     int64
	OpenHours                   int64
}

func container(ctx context.Context, q queryer, id string) (containerState, error) {
	var c containerState
	err := q.QueryRowContext(ctx, "SELECT l.product_id,c.lot_id,l.expires_at,c.opened_at,c.usable_until,l.quarantined,c.quarantined,COALESCE((SELECT SUM(quantity) FROM stock_movements m WHERE m.container_id=c.id),0),p.open_hours FROM stock_containers c JOIN stock_lots l ON l.id=c.lot_id JOIN stock_products p ON p.id=l.product_id WHERE c.id=?", id).Scan(&c.ProductID, &c.LotID, &c.ExpiresAt, &c.OpenedAt, &c.UsableUntil, &c.LotQuarantined, &c.Quarantined, &c.Balance, &c.OpenHours)
	if errors.Is(err, sql.ErrNoRows) {
		err = core.E("not_found", 404)
	}
	return c, err
}
func (c containerState) usable(now time.Time, qty int64) error {
	expiry, err := parseTime(c.ExpiresAt)
	if err != nil {
		return err
	}
	if !now.Before(expiry) {
		return core.E("stock_expired", 409)
	}
	if c.UsableUntil.Valid {
		until, err := parseTime(c.UsableUntil.String)
		if err != nil {
			return err
		}
		if !now.Before(until) {
			return core.E("stock_expired", 409)
		}
	}
	if c.Quarantined || c.LotQuarantined {
		return core.E("stock_quarantined", 409)
	}
	if qty <= 0 || c.Balance < qty {
		return core.E("stock_insufficient", 409)
	}
	return nil
}
func nearExpiryDays(ctx context.Context, q queryer) (int, error) {
	var raw string
	err := q.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='stock'").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return 30, nil
	}
	if err != nil {
		return 0, err
	}
	var policy struct {
		NearExpiryDays int `json:"nearExpiryDays"`
	}
	if json.Unmarshal([]byte(raw), &policy) != nil || policy.NearExpiryDays < 1 || policy.NearExpiryDays > 365 {
		return 0, core.E("invalid_stock_policy", 409)
	}
	return policy.NearExpiryDays, nil
}
func (c containerState) nearExpiry(now time.Time, days int) (bool, error) {
	expiry, err := parseTime(c.ExpiresAt)
	if err != nil {
		return false, err
	}
	if c.UsableUntil.Valid {
		until, err := parseTime(c.UsableUntil.String)
		if err != nil {
			return false, err
		}
		if until.Before(expiry) {
			expiry = until
		}
	}
	return c.Balance > 0 && now.Before(expiry) && !expiry.After(now.Add(time.Duration(days)*24*time.Hour)), nil
}
func (s *Service) stock(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	days, err := nearExpiryDays(ctx, s.E.DB)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	products, err := rows(ctx, s.E.DB, "SELECT p.*,COALESCE((SELECT SUM(quantity) FROM stock_movements m WHERE m.product_id=p.id),0) AS total_balance FROM stock_products p ORDER BY name,id")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	lots, err := rows(ctx, s.E.DB, "SELECT l.*,COALESCE((SELECT SUM(quantity) FROM stock_movements m WHERE m.lot_id=l.id),0) AS balance FROM stock_lots l ORDER BY expires_at,id")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	containers, err := rows(ctx, s.E.DB, "SELECT c.*,l.product_id,l.expires_at,l.quarantined AS lot_quarantined,COALESCE((SELECT SUM(quantity) FROM stock_movements m WHERE m.container_id=c.id),0) AS balance FROM stock_containers c JOIN stock_lots l ON l.id=c.lot_id ORDER BY c.created_at,c.id")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	available := map[string]int64{}
	for _, item := range containers {
		c, err := container(ctx, s.E.DB, item["id"].(string))
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		exp, err := parseTime(c.ExpiresAt)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		expired := !s.E.Now().Before(exp)
		if c.UsableUntil.Valid {
			u, err := parseTime(c.UsableUntil.String)
			if err != nil {
				core.Fail(w, r, err)
				return
			}
			expired = expired || !s.E.Now().Before(u)
		}
		item["expired"] = expired
		item["nearExpiry"], err = c.nearExpiry(s.E.Now(), days)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		if !expired && !c.Quarantined && !c.LotQuarantined {
			available[c.ProductID] += c.Balance
		}
	}
	for _, lot := range lots {
		c := containerState{ExpiresAt: lot["expiresAt"].(string), Balance: lot["balance"].(int64)}
		lot["nearExpiry"], err = c.nearExpiry(s.E.Now(), days)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	for _, p := range products {
		balance := available[p["id"].(string)]
		p["balance"] = balance
		p["low"] = balance <= p["lowStock"].(int64)
	}
	disc, err := rows(ctx, s.E.DB, "SELECT * FROM stock_discrepancies ORDER BY created_at,id")
	core.Handle(w, r, projectStockApplications(core.ActorFrom(ctx), map[string]any{"products": products, "lots": lots, "containers": containers, "discrepancies": disc, "nearExpiryDays": days}), err)
}
func (s *Service) product(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name              string `json:"name"`
		Unit              string `json:"unit"`
		UnitsPerContainer int64  `json:"unitsPerContainer"`
		LowStock          int64  `json:"lowStock"`
		OpenHours         int64  `json:"openHours"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "stock.product.create", "products", in, func(tx *sql.Tx) (any, error) {
		if !required(in.Name) || !required(in.Unit) || in.UnitsPerContainer <= 0 || in.UnitsPerContainer > 100000 || in.LowStock < 0 || in.OpenHours < 0 || in.OpenHours > 87600 {
			return nil, core.E("invalid_input", 400)
		}
		id := core.ID()
		_, err := tx.ExecContext(r.Context(), "INSERT INTO stock_products(id,name,unit,units_per_container,low_stock,open_hours,created_at) VALUES(?,?,?,?,?,?,?)", id, in.Name, in.Unit, in.UnitsPerContainer, in.LowStock, in.OpenHours, s.stamp())
		return map[string]any{"id": id}, err
	})
}
func (s *Service) receive(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ProductID  string `json:"productId"`
		LotNumber  string `json:"lotNumber"`
		ExpiresAt  string `json:"expiresAt"`
		Containers int    `json:"containers"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "stock.receive", in.ProductID, in, func(tx *sql.Tx) (any, error) {
		expiry, err := parseTime(in.ExpiresAt)
		if err != nil {
			return nil, err
		}
		if !expiry.After(s.E.Now()) || !required(in.LotNumber) || in.Containers <= 0 || in.Containers > 1000 {
			return nil, core.E("invalid_input", 400)
		}
		var units int64
		if err = tx.QueryRowContext(r.Context(), "SELECT units_per_container FROM stock_products WHERE id=?", in.ProductID).Scan(&units); errors.Is(err, sql.ErrNoRows) {
			return nil, core.E("not_found", 404)
		} else if err != nil {
			return nil, err
		}
		var lot, originalExpiry string
		err = tx.QueryRowContext(r.Context(), "SELECT id,expires_at FROM stock_lots WHERE product_id=? AND lot_number=?", in.ProductID, in.LotNumber).Scan(&lot, &originalExpiry)
		if errors.Is(err, sql.ErrNoRows) {
			lot = core.ID()
			if _, err = tx.ExecContext(r.Context(), "INSERT INTO stock_lots(id,product_id,lot_number,expires_at,created_at) VALUES(?,?,?,?,?)", lot, in.ProductID, in.LotNumber, core.Time(expiry), s.stamp()); err != nil {
				return nil, err
			}
		} else if err != nil {
			return nil, err
		} else {
			original, err := parseTime(originalExpiry)
			if err != nil {
				return nil, err
			}
			if !original.Equal(expiry) {
				return nil, core.E("lot_expiry_conflict", 409)
			}
		}
		ids := []string{}
		for i := 0; i < in.Containers; i++ {
			id := core.ID()
			if _, err = tx.ExecContext(r.Context(), "INSERT INTO stock_containers(id,lot_id,created_at) VALUES(?,?,?)", id, lot, s.stamp()); err != nil {
				return nil, err
			}
			if _, err = tx.ExecContext(r.Context(), "INSERT INTO stock_movements(id,product_id,lot_id,container_id,kind,quantity,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?)", core.ID(), in.ProductID, lot, id, "receipt", units, core.ActorFrom(r.Context()).ID, s.stamp()); err != nil {
				return nil, err
			}
			ids = append(ids, id)
		}
		return map[string]any{"lotId": lot, "containerIds": ids}, nil
	})
}
func (s *Service) changeStock(w http.ResponseWriter, r *http.Request, scope, action string) {
	var in struct {
		Version  int64  `json:"version"`
		Quantity int64  `json:"quantity"`
		Reason   string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "stock."+scope+"."+action, id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		table := "stock_" + scope
		if err := core.Version(tx, ctx, table, id, in.Version); err != nil {
			return nil, err
		}
		if action != "open" && !required(in.Reason) {
			return nil, core.E("reason_required", 400)
		}
		if action == "release" || action == "quarantine" {
			quarantine := action == "quarantine"
			if _, err := tx.ExecContext(ctx, "UPDATE "+table+" SET quarantined=?,version=version+1 WHERE id=?", quarantine, id); err != nil {
				return nil, err
			}
			if scope == "containers" {
				c, err := container(ctx, tx, id)
				if err != nil {
					return nil, err
				}
				if err = s.movement(ctx, tx, c, id, "control", 0, in.Reason, ""); err != nil {
					return nil, err
				}
			} else {
				var product string
				if err := tx.QueryRowContext(ctx, "SELECT product_id FROM stock_lots WHERE id=?", id).Scan(&product); err != nil {
					return nil, err
				}
				if _, err := tx.ExecContext(ctx, "INSERT INTO stock_movements(id,product_id,lot_id,kind,quantity,reason,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?)", core.ID(), product, id, "control", 0, in.Reason, core.ActorFrom(ctx).ID, s.stamp()); err != nil {
					return nil, err
				}
			}
			return map[string]any{"id": id}, nil
		}
		c, err := container(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if action == "open" {
			if c.OpenedAt.Valid {
				return nil, core.E("already_open", 409)
			}
			if err = c.usable(s.E.Now(), 1); err != nil {
				return nil, err
			}
			var until any
			if c.OpenHours > 0 {
				u := s.E.Now().Add(time.Duration(c.OpenHours) * time.Hour)
				expiry, _ := parseTime(c.ExpiresAt)
				if u.After(expiry) {
					u = expiry
				}
				until = core.Time(u)
			}
			if _, err = tx.ExecContext(ctx, "UPDATE stock_containers SET opened_at=?,usable_until=?,version=version+1 WHERE id=?", s.stamp(), until, id); err != nil {
				return nil, err
			}
			if err = s.movement(ctx, tx, c, id, "open", 0, "", ""); err != nil {
				return nil, err
			}
			return map[string]any{"id": id}, nil
		}
		quantity := in.Quantity
		if action == "waste" {
			if quantity <= 0 {
				return nil, core.E("invalid_input", 400)
			}
			quantity = -quantity
		}
		if quantity == 0 || quantity > 100000 || quantity < -100000 || c.Balance+quantity < 0 {
			return nil, core.E("invalid_adjustment", 409)
		}
		if err = s.movement(ctx, tx, c, id, action, quantity, in.Reason, ""); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE stock_containers SET version=version+1 WHERE id=?", id); err != nil {
			return nil, err
		}
		return map[string]any{"id": id, "balance": c.Balance + quantity}, nil
	})
}
func (s *Service) movement(ctx context.Context, tx *sql.Tx, c containerState, id, kind string, quantity int64, reason, record string) error {
	_, err := tx.ExecContext(ctx, "INSERT INTO stock_movements(id,product_id,lot_id,container_id,kind,quantity,reason,record_id,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)", core.ID(), c.ProductID, c.LotID, id, kind, quantity, reason, nullable(record), core.ActorFrom(ctx).ID, s.stamp())
	return err
}

type administrationInput struct {
	PatientID         string          `json:"patientId"`
	VisitID           string          `json:"visitId"`
	ProductID         string          `json:"productId"`
	ContainerID       string          `json:"containerId"`
	Quantity          int64           `json:"quantity"`
	Body              json.RawMessage `json:"body"`
	DiscrepancyReason string          `json:"discrepancyReason"`
}

func (s *Service) vaccination(w http.ResponseWriter, r *http.Request) {
	var in administrationInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "vaccine.administer", in.PatientID, in, func(tx *sql.Tx) (any, error) { return s.administer(r.Context(), tx, core.ActorFrom(r.Context()), in) })
}
func (s *Service) administer(ctx context.Context, tx *sql.Tx, a core.Actor, in administrationInput) (any, error) {
	if in.Quantity <= 0 || in.Quantity > 100000 || !validObject(in.Body) || !required(in.ProductID) {
		return nil, core.E("invalid_input", 400)
	}
	var product string
	if err := tx.QueryRowContext(ctx, "SELECT id FROM stock_products WHERE id=?", in.ProductID).Scan(&product); errors.Is(err, sql.ErrNoRows) {
		return nil, core.E("not_found", 404)
	} else if err != nil {
		return nil, err
	}
	var c containerState
	var stockErr error
	if in.ContainerID != "" {
		if !a.Can("stock.manage") && !a.Can("vaccinations.administer") {
			return nil, core.E("forbidden", 403)
		}
		c, stockErr = container(ctx, tx, in.ContainerID)
		if stockErr == nil && c.ProductID != in.ProductID {
			return nil, core.E("product_mismatch", 400)
		}
		if stockErr == nil {
			stockErr = c.usable(s.E.Now(), in.Quantity)
		}
	} else {
		stockErr = core.E("stock_unselected", 409)
	}
	if stockErr != nil && !required(in.DiscrepancyReason) {
		return nil, stockErr
	}
	var body map[string]any
	json.Unmarshal(in.Body, &body)
	if !positiveField(body, "doseAmount") || !required(textField(body, "doseUnit")) || !required(textField(body, "site")) {
		return nil, core.E("administration_dose_required", 400)
	}
	body["productId"] = in.ProductID
	body["quantity"] = in.Quantity
	body["containerId"] = in.ContainerID
	body["administeredAt"] = s.stamp()
	if c.LotID != "" {
		body["lotId"] = c.LotID
		var number string
		if err := tx.QueryRowContext(ctx, "SELECT lot_number FROM stock_lots WHERE id=?", c.LotID).Scan(&number); err != nil {
			return nil, err
		}
		body["lotNumber"] = number
	}
	record, err := s.insertRecord(ctx, tx, a, recordInput{in.PatientID, in.VisitID, "vaccination", json.RawMessage(core.JSON(body))}, "")
	if err != nil {
		return nil, err
	}
	recordID := record["id"].(string)
	out := map[string]any{"recordId": recordID, "stockDebited": stockErr == nil}
	if stockErr != nil {
		id := core.ID()
		if _, err = tx.ExecContext(ctx, "INSERT INTO stock_discrepancies(id,record_id,product_id,quantity,reason,created_at) VALUES(?,?,?,?,?,?)", id, recordID, in.ProductID, in.Quantity, in.DiscrepancyReason, s.stamp()); err != nil {
			return nil, err
		}
		out["discrepancyId"] = id
	} else {
		if !c.OpenedAt.Valid {
			var until any
			if c.OpenHours > 0 {
				end := s.E.Now().Add(time.Duration(c.OpenHours) * time.Hour)
				expiry, _ := parseTime(c.ExpiresAt)
				if end.After(expiry) {
					end = expiry
				}
				until = core.Time(end)
			}
			if _, err = tx.ExecContext(ctx, "UPDATE stock_containers SET opened_at=?,usable_until=? WHERE id=?", s.stamp(), until, in.ContainerID); err != nil {
				return nil, err
			}
		}
		if err = s.movement(ctx, tx, c, in.ContainerID, "administration", -in.Quantity, "", recordID); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE stock_containers SET version=version+1 WHERE id=?", in.ContainerID); err != nil {
			return nil, err
		}
	}
	return out, nil
}
func (s *Service) resolveDiscrepancy(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ContainerID string `json:"containerId"`
		Reason      string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "stock.discrepancy.resolve", id, in, func(tx *sql.Tx) (any, error) {
		if !required(in.Reason) {
			return nil, core.E("reason_required", 400)
		}
		var record, product, status string
		var quantity int64
		err := tx.QueryRowContext(r.Context(), "SELECT record_id,product_id,quantity,status FROM stock_discrepancies WHERE id=?", id).Scan(&record, &product, &quantity, &status)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, core.E("not_found", 404)
		}
		if err != nil {
			return nil, err
		}
		if status != "unresolved" {
			return nil, core.E("conflict", 409)
		}
		c, err := container(r.Context(), tx, in.ContainerID)
		if err != nil {
			return nil, err
		}
		if c.ProductID != product {
			return nil, core.E("product_mismatch", 400)
		}
		if err = c.usable(s.E.Now(), quantity); err != nil {
			return nil, err
		}
		if err = s.movement(r.Context(), tx, c, in.ContainerID, "reconciliation", -quantity, in.Reason, record); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(r.Context(), "UPDATE stock_containers SET version=version+1 WHERE id=?", in.ContainerID); err != nil {
			return nil, err
		}
		_, err = tx.ExecContext(r.Context(), "UPDATE stock_discrepancies SET status='resolved',resolved_by=?,resolved_at=?,reason=reason||? WHERE id=?", core.ActorFrom(r.Context()).ID, s.stamp(), "\nResolution: "+in.Reason, id)
		return map[string]any{"id": id, "status": "resolved"}, err
	})
}
