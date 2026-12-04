package core

// ChargeOutstandingSQL counts root charges with their signed adjustments and
// allocations. UnallocatedCreditSQL subtracts executed refunds and signed
// allocations from recorded payments. Both read the caller's ledger snapshot.
const ChargeOutstandingSQL = `SELECT
 (SELECT COALESCE(SUM(amount_minor),0) FROM charges WHERE original_id IS NULL)
 +(SELECT COALESCE(SUM(x.amount_minor),0) FROM charges x JOIN charges c ON c.id=x.original_id WHERE c.original_id IS NULL)
 -(SELECT COALESCE(SUM(a.amount_minor),0) FROM payment_allocations a JOIN charges c ON c.id=a.charge_id WHERE c.original_id IS NULL)`

const UnallocatedCreditSQL = `SELECT
 (SELECT COALESCE(SUM(amount_minor),0) FROM payments)
 -(SELECT COALESCE(SUM(r.amount_minor),0) FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.status='executed')
 -(SELECT COALESCE(SUM(a.amount_minor),0) FROM payment_allocations a JOIN payments p ON p.id=a.payment_id)`
