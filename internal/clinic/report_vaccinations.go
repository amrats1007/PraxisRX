package clinic

import (
	"context"
	"database/sql"
	"sort"

	"github.com/misktech/praxisrx/internal/core"
)

func reportVaccinationRegistrations(ctx context.Context, tx *sql.Tx, from, to string) (map[string]any, error) {
	// Keep the registration in its original period while showing the latest
	// saved details, including revisions created after that period.
	// Retired product rows supply read-only labels for legacy vaccination records.
	registrations, err := rows(ctx, tx, `WITH RECURSIVE lineage(root_id,id,patient_id,visit_id,kind,body,status) AS (
 SELECT id,id,patient_id,visit_id,kind,body,status FROM records WHERE source_id IS NULL AND kind IN ('vaccination','vaccination_administration','vaccination_history') AND `+periodCreated+`
 UNION ALL SELECT parent.root_id,c.id,c.patient_id,c.visit_id,c.kind,c.body,c.status FROM records c JOIN lineage parent ON c.source_id=parent.id AND c.patient_id=parent.patient_id AND c.kind=parent.kind AND COALESCE(c.visit_id,'')=COALESCE(parent.visit_id,''))
 SELECT r.*,p.name AS legacy_product_name,p.unit AS legacy_unit FROM lineage r LEFT JOIN stock_products p ON p.id=json_extract(r.body,'$.productId') WHERE r.status='saved' AND NOT EXISTS(SELECT 1 FROM records child WHERE child.source_id=r.id AND child.status='saved' AND child.patient_id=r.patient_id AND child.kind=r.kind AND COALESCE(child.visit_id,'')=COALESCE(r.visit_id,'')) ORDER BY r.root_id,r.id`, from, to)
	if err != nil {
		return nil, err
	}
	clinicCount, historyCount, outsideCount := 0, 0, 0
	groups := map[string]map[string]any{}
	for _, record := range registrations {
		body, _ := record["body"].(map[string]any)
		if record["kind"] == "vaccination_history" {
			historyCount++
			if textField(body, "administrationLocation") == "outside" {
				outsideCount++
			}
			continue
		}
		clinicCount++
		name := textField(body, "vaccineName")
		if name == "" {
			name, _ = record["legacyProductName"].(string)
		}
		brand, unit := textField(body, "vaccineType"), textField(body, "doseUnit")
		amount := body["doseAmount"]
		legacyUnit, _ := record["legacyUnit"].(string)
		key := core.JSON([]any{record["kind"], name, brand, amount, unit, legacyUnit})
		group := groups[key]
		if group == nil {
			group = map[string]any{"productId": body["productId"], "productName": name, "vaccineName": name, "vaccineType": brand, "administrations": 0, "doseAmount": amount, "doseUnit": unit, "units": nil, "legacyUnit": legacyUnit}
			groups[key] = group
		}
		group["administrations"] = group["administrations"].(int) + 1
		if record["kind"] == "vaccination" {
			if quantity, ok := body["quantity"].(float64); ok {
				previous, _ := group["units"].(float64)
				group["units"] = previous + quantity
			}
		}
	}
	keys := make([]string, 0, len(groups))
	for key := range groups {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	byProduct := []map[string]any{}
	for _, key := range keys {
		byProduct = append(byProduct, groups[key])
	}
	return map[string]any{"clinicAdministrations": clinicCount, "historyEntries": historyCount, "outsideEntries": outsideCount, "byProduct": byProduct}, nil
}
