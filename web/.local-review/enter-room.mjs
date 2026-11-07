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
if (!row) throw new Error("visit row not found");
const id = row.visitId;
const prep = await call(`/staff/reception/visits/${id}/preparation`);
const now = new Date().toISOString();
const observations = {
  weight: { value: 18.5, unit: "kg", measuredAt: now },
  height: { value: 108, unit: "cm", measuredAt: now, posture: "standing" },
  headCircumference: { value: 51, unit: "cm", measuredAt: now },
};
const saved = await call(`/staff/visits/${id}/observations`, "POST", {
  version: prep.intake.version,
  chiefComplaint: "متابعة دورية اصطناعية للمراجعة",
  reason: "Synthetic audit intake",
  observations,
});
console.log("saved", JSON.stringify(saved).slice(0, 1000));
await call(`/staff/visits/${id}/room-entry`, "POST", { version: row.version });
console.log("room entered");
const after = await call("/staff/reception/day?status=waiting&sort=queue&limit=50");
console.log("after", JSON.stringify(after.counts), "rooms", JSON.stringify(after.rooms));
