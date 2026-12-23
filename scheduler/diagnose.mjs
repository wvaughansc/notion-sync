// Temporary read-only probe used to verify the Planning Center secrets and
// learn the shape of the Services API data. Never writes to Planning Center.
import fs from "fs";

const ID = (process.env.PCO_CLIENT_ID || "").trim();
const SECRET = (process.env.PCO_CLIENT_SECRET || "").trim();
const TYPE_ID = (process.env.PCO_SERVICE_TYPE_ID || "").trim();
const BASE = "https://api.planningcenteronline.com/services/v2";
const AUTH = "Basic " + Buffer.from(`${ID}:${SECRET}`).toString("base64");

const out = { generatedAt: new Date().toISOString(), calls: [] };

async function call(path) {
  const res = await fetch(BASE + path, {
    headers: { Authorization: AUTH, Accept: "application/json", "User-Agent": "worship-scheduler" },
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch (e) {}
  out.calls.push({ path, status: res.status, error: res.ok ? undefined : text.slice(0, 200) });
  return { ok: res.ok, status: res.status, body, text };
}

// People lookup variants
const variants = {
  firstLast: "/people?where[first_name]=Will&where[last_name]=Vaughan&per_page=10",
  searchName: "/people?where[search_name]=Vaughan&per_page=10",
  search: "/people?search=Vaughan&per_page=10",
  plain: "/people?per_page=2",
};
out.lookups = {};
for (const [k, p] of Object.entries(variants)) {
  const r = await call(p);
  out.lookups[k] = r.ok
    ? { total: r.body.meta && r.body.meta.total_count, names: (r.body.data || []).map((x) => `${x.id}:${x.attributes.full_name}`) }
    : r.text.slice(0, 150);
}

// Blockouts for the Will Vaughan who is on a Greer plan
const plan = await call(`/service_types/${TYPE_ID}/plans/92197649/team_members?per_page=100`);
const people = (plan.body && plan.body.data) || [];
out.teamNames = people.map((m) => ({ id: m.attributes.person_id, name: m.attributes.name, pos: m.attributes.team_position_name, status: m.attributes.status }));
const willMember = people.find((m) => m.attributes.name === "Will Vaughan");
if (willMember) {
  const pid = willMember.attributes.person_id;
  out.willId = pid;
  const bo = await call(`/people/${pid}/blockouts?per_page=100`);
  out.willBlockouts = bo.ok
    ? (bo.body.data || [])
        .map((b) => ({
          starts_at: b.attributes.starts_at,
          ends_at: b.attributes.ends_at,
          reason: b.attributes.reason,
          description: b.attributes.description,
          repeat_frequency: b.attributes.repeat_frequency,
          repeat_interval: b.attributes.repeat_interval,
          repeat_period: b.attributes.repeat_period,
          repeat_until: b.attributes.repeat_until,
        }))
        .filter((b) => (b.ends_at || b.starts_at || "") >= "2026-11-01")
    : bo.text.slice(0, 200);
  const sched = await call(`/people/${pid}/schedules?filter=future&per_page=100&order=starts_at`);
  out.willSchedules = sched.ok
    ? (sched.body.data || []).slice(0, 15).map((s) => ({
        status: s.attributes.status,
        date: s.attributes.sort_date,
        type: s.attributes.service_type_name,
        pos: s.attributes.team_position_name,
        team: s.attributes.team_name,
        plan: s.relationships && s.relationships.plan && s.relationships.plan.data && s.relationships.plan.data.id,
      }))
    : sched.text.slice(0, 200);
}

// Feb 2027 plans' existing team
const plans = await call(`/service_types/${TYPE_ID}/plans?filter=after&after=2027-01-25T00:00:00Z&per_page=20`);
out.febPlans = [];
for (const p of (plans.body && plans.body.data) || []) {
  if (!p.attributes.sort_date.startsWith("2027-02")) continue;
  const tm = await call(`/service_types/${TYPE_ID}/plans/${p.id}/team_members?per_page=100`);
  out.febPlans.push({
    id: p.id,
    date: p.attributes.sort_date,
    team: ((tm.body && tm.body.data) || []).map((m) => ({
      name: m.attributes.name,
      pos: m.attributes.team_position_name,
      status: m.attributes.status,
      pid: m.attributes.person_id,
    })),
  });
}

// Blockouts of a few other Greer team members from Nov plan
for (const nm of ["Tyler King", "Tony White", "Brittany Saunders", "Max Borden", "Keegan Davis"]) {
  const m = people.find((x) => x.attributes.name === nm);
  if (!m) { out[`bo_${nm}`] = "not on Nov 22 plan"; continue; }
  const bo = await call(`/people/${m.attributes.person_id}/blockouts?per_page=100`);
  const rows = bo.ok ? bo.body.data || [] : [];
  out[`bo_${nm}`] = rows
    .map((b) => ({
      s: b.attributes.starts_at,
      e: b.attributes.ends_at,
      r: b.attributes.reason,
      d: b.attributes.description,
      f: b.attributes.repeat_frequency,
      i: b.attributes.repeat_interval,
      p: b.attributes.repeat_period,
      u: b.attributes.repeat_until,
    }))
    .filter((b) => (b.e || b.s || "") >= "2026-12-01");
}

fs.mkdirSync("scheduler", { recursive: true });
fs.writeFileSync("scheduler/diagnostics.json", JSON.stringify(out, null, 2));
console.log(`Diagnostics written: ${out.calls.length} calls`);
for (const c of out.calls) if (c.error) console.log(`${c.status} ${c.path} :: ${c.error.slice(0, 100)}`);
