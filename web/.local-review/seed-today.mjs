const origin = "http://127.0.0.1:18087";
const password = "Synthetic-UI-Audit-2026!";
let cookie = "";
let csrf = "";
async function call(path, method = "GET", body) {
  const response = await fetch(origin + "/api/v1" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      "X-CSRF-Token": csrf,
      "Idempotency-Key": crypto.randomUUID(),
      "Accept-Language": "en",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const cookies = response.headers.getSetCookie?.();
  if (cookies?.length) cookie = cookies.map((v) => v.split(";")[0]).join("; ");
  const json = await response.json();
  if (!response.ok)
    throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(json)}`);
  if (json.data?.csrf) csrf = json.data.csrf;
  return json.data;
}
await call("/staff/auth/login", "POST", {
  username: "audit.admin",
  password,
});
const patients = await call("/staff/patients?limit=50");
const list = patients.patients || patients.rows || patients.items || patients;
const adam = list.find((p) => p.name.includes("آدم"));
if (!adam) throw new Error("Adam not found: " + JSON.stringify(list).slice(0, 500));
const day = await call("/staff/reception/day?status=waiting&sort=queue&limit=50");
console.log("existing day counts", JSON.stringify(day.counts));
let visitId;
const existing = (day.rows || []).find((r) => r.patientId === adam.id && r.lifecycle !== "closed");
if (existing) {
  visitId = existing.id;
} else {
  const visit = await call("/staff/visits", "POST", {
    patientId: adam.id,
    visitType: "audit-exam",
    priority: "normal",
    slotAt: new Date().toISOString(),
    chiefComplaint: "متابعة دورية اصطناعية للمراجعة",
  });
  visitId = visit.id;
  console.log("created visit", visit.id, "version", visit.version);
  await call(`/staff/visits/${visit.id}/room-entry`, "POST", { version: visit.version });
  console.log("entered room");
}
const after = await call("/staff/reception/day?status=waiting&sort=queue&limit=50");
console.log("after counts", JSON.stringify(after.counts));
console.log("rooms", JSON.stringify(after.rooms));
console.log("visitId", visitId);
