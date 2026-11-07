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
await call("/staff/auth/login", "POST", { username: "audit.admin", password });
const day = await call("/staff/reception/day?status=waiting&sort=queue&limit=50");
const row = (day.rows || []).find((r) => r.lifecycle !== "closed" && (r.name || r.patientName || "").includes("آدم"));
const id = row.visitId;
const prep = await call(`/staff/reception/visits/${id}/preparation`);
console.log("visit version", prep.visit.version, "status", prep.visit.status);
if (prep.visit.status === "waiting") {
  const res = await call(`/staff/visits/${id}/room-entry`, "POST", { version: prep.visit.version });
  console.log("entered", JSON.stringify(res).slice(0, 400));
}
const after = await call("/staff/reception/day?status=waiting&sort=queue&limit=50");
console.log("after", JSON.stringify(after.counts), "rooms", JSON.stringify((after.rooms || []).map((r) => r.patientName || r.name)));
