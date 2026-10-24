package operations

// Aggregate each ledger once, preserving canonical-family net balances.
const dashboardOutstandingSQL = `WITH RECURSIVE family(root_id,id) AS (
 SELECT id,id FROM patients WHERE canonical_id IS NULL
 UNION SELECT f.root_id,p.id FROM patients p JOIN family f ON p.canonical_id=f.id
), amounts(patient_id,amount) AS (
 SELECT patient_id,SUM(amount_minor) FROM charges GROUP BY patient_id
 UNION ALL SELECT patient_id,-SUM(amount_minor) FROM payments GROUP BY patient_id
 UNION ALL SELECT p.patient_id,SUM(r.amount_minor) FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.status='executed' GROUP BY p.patient_id
), balances AS (
 SELECT f.root_id,SUM(a.amount) AS balance FROM family f JOIN amounts a ON a.patient_id=f.id GROUP BY f.root_id
) SELECT COALESCE(SUM(MAX(balance,0)),0) FROM balances`

const dashboardChargeOutstandingSQL = `SELECT
 (SELECT COALESCE(SUM(amount_minor),0) FROM charges WHERE original_id IS NULL)
 +(SELECT COALESCE(SUM(x.amount_minor),0) FROM charges x JOIN charges c ON c.id=x.original_id WHERE c.original_id IS NULL)
 -(SELECT COALESCE(SUM(a.amount_minor),0) FROM payment_allocations a JOIN charges c ON c.id=a.charge_id WHERE c.original_id IS NULL)`

const dashboardUnallocatedCreditSQL = `SELECT
 (SELECT COALESCE(SUM(amount_minor),0) FROM payments)
 -(SELECT COALESCE(SUM(r.amount_minor),0) FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.status='executed')
 -(SELECT COALESCE(SUM(a.amount_minor),0) FROM payment_allocations a JOIN payments p ON p.id=a.payment_id)`
