package clinic

import (
	"context"
	"database/sql"
	"github.com/misktech/praxisrx/internal/core"
)

type ReportExportTable struct {
	Title   string
	Headers []string
	Rows    [][]string
}

func reportDetailTable(ctx context.Context, tx *sql.Tx, kind, from, to, start, end string) (*ReportExportTable, error) {
	table := &ReportExportTable{}
	var query string
	args := []any{start, end}
	bounds := func(column string) string {
		return "substr(" + column + ",1,19)>=substr(?,1,19) AND substr(" + column + ",1,19)<substr(?,1,19)"
	}
	switch kind {
	case "appointments", "no-shows", "noShows":
		table.Title = "المواعيد / Appointments"
		table.Headers = []string{"المريض / Patient", "التاريخ أو الموعد / Date or start", "النوع / Type", "الحالة / Status", "جنيه / EGP", "دور الحجز / Booking position"}
		filter := ""
		if kind != "appointments" {
			table.Title = "التغيب / No-shows"
			filter = " AND a.status IN ('no_show','noshow')"
		}
		query = "SELECT p.name,CASE WHEN bp.appointment_id IS NOT NULL THEN bp.booking_day ELSE a.start_at END,a.visit_type,a.status,printf('%.2f',a.price_minor/100.0),COALESCE(CAST(bp.booking_order AS TEXT),'') FROM appointments a JOIN patients p ON p.id=a.patient_id LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id WHERE " + periodAppointments + filter + " ORDER BY COALESCE(bp.booking_day,a.start_at),bp.booking_order,a.id"
		args = []any{from, to, start, end}
	case "visits":
		table.Title = "الزيارات / Visits"
		table.Headers = []string{"المريض / Patient", "الحضور / Arrival", "النوع / Type", "الحالة / Status"}
		query = "SELECT p.name,v.arrived_at,v.visit_type,v.status FROM visits v JOIN patients p ON p.id=v.patient_id WHERE " + bounds("v.arrived_at") + " ORDER BY v.arrived_at,v.id"
	case "payments":
		table.Title = "المدفوعات / Payments"
		table.Headers = []string{"المريض / Patient", "التاريخ / Date", "الطريقة / Method", "جنيه / EGP"}
		query = "SELECT p.name,a.created_at,a.method,printf('%.2f',a.amount_minor/100.0) FROM payments a JOIN patients p ON p.id=a.patient_id WHERE " + bounds("a.created_at") + " ORDER BY a.created_at,a.id"
	case "charges":
		table.Title = "المستحقات / Charges"
		table.Headers = []string{"المريض / Patient", "التاريخ / Date", "الوصف / Description", "جنيه / EGP"}
		query = "SELECT p.name,a.created_at,a.description,printf('%.2f',a.amount_minor/100.0) FROM charges a JOIN patients p ON p.id=a.patient_id WHERE " + bounds("a.created_at") + " ORDER BY a.created_at,a.id"
	case "refunds":
		table.Title = "المبالغ المستردة المنفذة / Executed refunds"
		table.Headers = []string{"المريض / Patient", "التنفيذ / Executed", "جنيه / EGP", "السبب / Reason", "المرجع / Reference"}
		query = "SELECT p.name,r.executed_at,printf('%.2f',r.amount_minor/100.0),r.reason,r.reference FROM refunds r JOIN payments pay ON pay.id=r.payment_id JOIN patients p ON p.id=pay.patient_id WHERE r.status='executed' AND " + bounds("r.executed_at") + " ORDER BY r.executed_at,r.id"
	case "outstanding":
		table.Title = "المتبقي الحالي لكل المستحقات / Current outstanding for all charges"
		table.Headers = []string{"المريض / Patient", "الاستحقاق / Charge date", "الوصف / Description", "جنيه متبقي / Outstanding EGP"}
		// Current balances in the summary include preperiod charges. The export must
		// retain exactly that scope, including signed balances if imported data has them.
		query = "SELECT p.name,c.created_at,c.description,printf('%.2f',(c.amount_minor+COALESCE((SELECT SUM(x.amount_minor) FROM charges x WHERE x.original_id=c.id),0)-COALESCE((SELECT SUM(a.amount_minor) FROM payment_allocations a WHERE a.charge_id=c.id),0))/100.0) FROM charges c JOIN patients p ON p.id=c.patient_id WHERE c.original_id IS NULL AND c.amount_minor+COALESCE((SELECT SUM(x.amount_minor) FROM charges x WHERE x.original_id=c.id),0)-COALESCE((SELECT SUM(a.amount_minor) FROM payment_allocations a WHERE a.charge_id=c.id),0)<>0 ORDER BY c.created_at,c.id"
		args = nil
	case "allocations", "payment-allocations":
		table.Title = "تخصيصات المدفوعات / Payment allocations"
		table.Headers = []string{"المريض / Patient", "التاريخ / Date", "دفعة / Payment", "استحقاق / Charge", "جنيه / EGP", "السبب / Reason"}
		query = "SELECT p.name,a.created_at,a.payment_id,a.charge_id,printf('%.2f',a.amount_minor/100.0),a.reason FROM payment_allocations a JOIN payments pay ON pay.id=a.payment_id JOIN patients p ON p.id=pay.patient_id WHERE " + bounds("a.created_at") + " ORDER BY a.created_at,a.id"
	default:
		return nil, nil
	}
	rows, err := tx.QueryContext(ctx, query+" LIMIT 10001", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	table.Rows = [][]string{}
	for rows.Next() {
		row := make([]string, len(table.Headers))
		ptr := make([]any, len(row))
		for i := range row {
			ptr[i] = &row[i]
		}
		if err := rows.Scan(ptr...); err != nil {
			return nil, err
		}
		table.Rows = append(table.Rows, row)
		if len(table.Rows) > 10000 {
			return nil, core.E("report_too_large_narrow_dates", 422)
		}
	}
	return table, rows.Err()
}
