package store

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
)

// Only upgrade fixtures create the retired storage.
const historicalInventorySchema = `
CREATE TABLE stock_products(id TEXT PRIMARY KEY,name TEXT NOT NULL,unit TEXT NOT NULL,units_per_container INTEGER NOT NULL,low_stock INTEGER DEFAULT 0,open_hours INTEGER DEFAULT 0,created_at TEXT NOT NULL);
CREATE TABLE stock_lots(id TEXT PRIMARY KEY,product_id TEXT REFERENCES stock_products(id),lot_number TEXT,expires_at TEXT,created_at TEXT);
CREATE TABLE stock_containers(id TEXT PRIMARY KEY,lot_id TEXT REFERENCES stock_lots(id),created_at TEXT);
CREATE TABLE stock_movements(id TEXT PRIMARY KEY,product_id TEXT REFERENCES stock_products(id),lot_id TEXT REFERENCES stock_lots(id),container_id TEXT REFERENCES stock_containers(id),kind TEXT,quantity INTEGER,record_id TEXT REFERENCES records(id),actor_id TEXT,created_at TEXT);
CREATE TABLE stock_discrepancies(id TEXT PRIMARY KEY,record_id TEXT REFERENCES records(id),product_id TEXT REFERENCES stock_products(id));`

func assertNoInventoryTables(t *testing.T, db *sql.DB) {
	t.Helper()
	var count int
	if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE name GLOB 'stock_*'`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("inventory schema remains: %d %v", count, err)
	}
}

func TestFreshDatabaseHasNoInventoryStorage(t *testing.T) {
	db, err := Open(t.Context(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	assertNoInventoryTables(t, db)
}

func inventoryUpgradeFixture(t *testing.T) (string, *sql.DB) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	for _, statement := range []string{
		`DELETE FROM data_migrations WHERE key='inventory-feature-retired-v1'`,
		`DROP TABLE IF EXISTS stock_discrepancies; DROP TABLE IF EXISTS stock_movements; DROP TABLE IF EXISTS stock_containers; DROP TABLE IF EXISTS stock_lots; DROP TABLE IF EXISTS stock_products;` + historicalInventorySchema,
		`INSERT INTO patients(id,name,created_at) VALUES('p','Patient','old')`,
		`INSERT INTO stock_products(id,name,unit,units_per_container,created_at) VALUES('product','لقاح قديم','dose',10,'old')`,
		`INSERT INTO stock_lots(id,product_id,lot_number,created_at) VALUES('lot','product','LOT-1','old')`,
		`INSERT INTO records(id,patient_id,kind,body,created_by,created_at) VALUES('r','p','vaccination','{"productId":"product","lotId":"lot","quantity":1,"doseAmount":0.5,"doseUnit":"ml","administeredAt":"2020-01-01T08:00:00Z"}','staff','old'),('named','p','vaccination_history','{"productId":"product","vaccineName":"Clinical name","lotNumber":"Clinical lot"}','staff','old'),('missing','p','vaccination','{"productId":"missing"}','staff','old'),('note','p','note','{"text":"Keep me"}','staff','old')`,
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','["patients.read","stock.manage","vaccinations.administer","applications.products.open","applications.stock.open"]','old')`,
		`INSERT INTO sessions(token_hash,user_id,csrf,expires_at,created_at) VALUES('session','staff','csrf','later','old')`,
		`INSERT INTO settings(key,value,version,updated_at) VALUES('stock','{"nearExpiryDays":30}',2,'old')`,
		`INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('products',1,1,'staff','old')`,
		`INSERT INTO settings(key,value,version,updated_at) VALUES('notifications','{"rules":[{"scope":"category","target":"stock"},{"scope":"category","target":"inventory"},{"scope":"event","target":"vaccine.administer"},{"scope":"category","target":"clinical"}]}',1,'old')`,
		`INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('staff','clinical','record.update','r','hash','{"retained":true}','old')`,
		`INSERT INTO command_applications(actor_id,command_key,applications) VALUES('staff','clinical','["clinical","stock-movements"]')`,
		`INSERT INTO command_permissions(actor_id,command_key,requirements) VALUES('staff','clinical','["clinical.create|vaccinations.administer","stock.manage"]')`,
		`INSERT INTO command_access(actor_id,command_key,levels,resources) VALUES('staff','clinical','{"clinical":2,"products":3}','[{"applicationId":"clinical","resourceId":"r"},{"applicationId":"products","resourceId":"product"}]')`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(statement, err)
		}
	}
	return path, db
}

func TestInventoryUpgradePreservesClinicalDetailsAndRemovesStorage(t *testing.T) {
	path, db := inventoryUpgradeFixture(t)
	db.Close()
	var previous string
	for i := 0; i < 2; i++ {
		var err error
		db, err = Open(context.Background(), path)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { db.Close() })
		assertNoInventoryTables(t, db)
		var body, name, unit, lot string
		if err := db.QueryRow(`SELECT body,json_extract(body,'$.vaccineName'),json_extract(body,'$.legacyUnit'),json_extract(body,'$.lotNumber') FROM records WHERE id='r'`).Scan(&body, &name, &unit, &lot); err != nil {
			t.Fatal(err)
		}
		if name != "لقاح قديم" || unit != "dose" || lot != "LOT-1" {
			t.Fatal(body)
		}
		if i > 0 && body != previous {
			t.Fatal("reopen changed record", body)
		}
		previous = body
		for _, check := range []struct{ query, want string }{
			{`SELECT json_extract(body,'$.vaccineName') FROM records WHERE id='named'`, "Clinical name"},
			{`SELECT json_extract(body,'$.lotNumber') FROM records WHERE id='named'`, "Clinical lot"},
			{`SELECT json_extract(body,'$.administeredAt') FROM records WHERE id='r'`, "2020-01-01T08:00:00Z"},
			{`SELECT body FROM records WHERE id='missing'`, `{"productId":"missing"}`},
			{`SELECT body FROM records WHERE id='note'`, `{"text":"Keep me"}`},
			{`SELECT permissions FROM users WHERE id='staff'`, `["patients.read"]`},
			{`SELECT applications FROM command_applications WHERE command_key='clinical'`, `["clinical"]`},
			{`SELECT requirements FROM command_permissions WHERE command_key='clinical'`, `["clinical.create"]`},
			{`SELECT levels FROM command_access WHERE command_key='clinical'`, `{"clinical":2}`},
			{`SELECT resources FROM command_access WHERE command_key='clinical'`, `[{"applicationId":"clinical","resourceId":"r"}]`},
			{`SELECT response FROM commands WHERE command_key='clinical'`, `{"retained":true}`},
			{`SELECT value FROM settings WHERE key='notifications'`, `{"rules":[{"scope":"category","target":"clinical"}]}`},
			{`SELECT CAST(COUNT(*) AS TEXT) FROM settings WHERE key='stock'`, "0"},
			{`SELECT CAST(COUNT(*) AS TEXT) FROM application_access WHERE application_id='products'`, "0"},
			{`SELECT CAST(COUNT(*) AS TEXT) FROM sessions WHERE user_id='staff'`, "0"},
			{`PRAGMA integrity_check`, "ok"},
		} {
			var got string
			if err := db.QueryRow(check.query).Scan(&got); err != nil || got != check.want {
				t.Fatalf("%s: %q != %q: %v", check.query, got, check.want, err)
			}
		}
		rows, err := db.Query(`PRAGMA foreign_key_check`)
		if err != nil {
			t.Fatal(err)
		}
		if rows.Next() || rows.Err() != nil {
			t.Fatal("foreign keys broken")
		}
		rows.Close()
		db.Close()
	}
}

func TestInventoryUpgradeFailureRollsBack(t *testing.T) {
	path, db := inventoryUpgradeFixture(t)
	if _, err := db.Exec(`CREATE TRIGGER reject_inventory_retirement BEFORE DELETE ON settings WHEN old.key='stock' BEGIN SELECT RAISE(ABORT,'blocked'); END`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if opened, err := Open(t.Context(), path); err == nil {
		opened.Close()
		t.Fatal("expected failed upgrade")
	}
	raw, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer raw.Close()
	var count int
	if err := raw.QueryRow(`SELECT COUNT(*) FROM stock_products`).Scan(&count); err != nil || count != 1 {
		t.Fatal(count, err)
	}
	var body string
	if err := raw.QueryRow(`SELECT body FROM records WHERE id='r'`).Scan(&body); err != nil {
		t.Fatal(err)
	}
	if body != `{"productId":"product","lotId":"lot","quantity":1,"doseAmount":0.5,"doseUnit":"ml","administeredAt":"2020-01-01T08:00:00Z"}` {
		t.Fatal("failed upgrade changed clinical data", body)
	}
}
