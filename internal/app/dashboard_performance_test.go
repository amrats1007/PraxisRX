package app

import "testing"

func TestDashboardWorkdayViewAvoidsLifetimeTotals(t *testing.T) {
	a := testApp(t)
	actor := fileActor(t, a, "dashboard-reader", "staff", []string{"*"})
	full := fileData(t, fileJSON(t, a, actor, "GET", "/api/v1/staff/dashboard", "", ""))
	workdayResponse := fileJSON(t, a, actor, "GET", "/api/v1/staff/dashboard?view=workday", "", "")
	fileStatus(t, workdayResponse, 200)
	workday := fileData(t, workdayResponse)
	for _, key := range []string{"patients", "outstandingMinor", "chargeOutstandingMinor", "unallocatedCreditMinor"} {
		if _, ok := full[key]; !ok {
			t.Errorf("full dashboard lost %s", key)
		}
		if _, ok := workday[key]; ok {
			t.Errorf("daily workspace still calculates lifetime total %s", key)
		}
	}
	for _, key := range []string{"waiting", "inRoom", "completedToday", "appointmentsToday", "day", "nextDayAt"} {
		if workday[key] != full[key] {
			t.Errorf("workday %s changed: %v vs %v", key, workday[key], full[key])
		}
	}
	fileStatus(t, fileJSON(t, a, actor, "GET", "/api/v1/staff/dashboard?view=unknown", "", ""), 400)
}
