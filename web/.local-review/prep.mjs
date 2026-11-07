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
console.log("day", JSON.stringify(day.counts), "rows", day.rows?.length);
const visit = (day.rows || []).find((r) => r.lifecycle !== "closed" && (r.name || r.patientName || "").includes("آدم"));
console.log("visit", JSON.stringify(visit));
if (visit) {
  const prep = await call(`/staff/reception/visits/${visit.visitId}/preparation`);
  console.log("prep", JSON.stringify(prep, null, 2).slice(0, 6000));
}
