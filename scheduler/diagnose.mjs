// Temporary read-only probe used to verify the Planning Center secrets and
// learn the shape of the Services API data. Never writes to Planning Center.
import fs from "fs";

const ID = (process.env.PCO_CLIENT_ID || "").trim();
const SECRET = (process.env.PCO_CLIENT_SECRET || "").trim();
const TYPE_ID = (process.env.PCO_SERVICE_TYPE_ID || "").trim();
const BASE = "https://api.planningcenteronline.com/services/v2";
const AUTH = "Basic " + Buffer.from(`${ID}:${SECRET}`).toString("base64");

const out = { generatedAt: new Date().toISOString(), typeId: TYPE_ID, calls: [] };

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

// Plans in Dec 2026 .. Mar 2027
const plans = await call(`/service_types/${TYPE_ID}/plans?filter=after&after=2026-11-20T00:00:00Z&per_page=100`);
const planRows = plans.ok ? plans.body.data || [] : [];
out.plans = planRows
  .filter((p) => {
    const d = (p.attributes.sort_date || "").slice(0, 10);
    return d >= "2026-11-20" && d <= "2027-03-31";
  })
  .map((p) => ({ id: p.id, sort_date: p.attributes.sort_date, dates: p.attributes.dates, title: p.attributes.title }));
out.plansTotalAfter = plans.body && plans.body.meta && plans.body.meta.total_count;

// Team members for every plan that has a date in the range; keep the first non-empty detail
out.planTeams = {};
let shownDetail = false;
for (const p of out.plans) {
  const tm = await call(`/service_types/${TYPE_ID}/plans/${p.id}/team_members?per_page=100`);
  const rows = tm.ok ? tm.body.data || [] : [];
  out.planTeams[p.sort_date.slice(0, 10)] = rows.map((m) => ({
    name: m.attributes.name,
    pos: m.attributes.team_position_name,
    status: m.attributes.status,
    person_id: m.attributes.person_id,
    team_id: m.attributes.team_id,
  }));
  if (rows.length && !shownDetail) {
    out.teamMemberDetail = rows.slice(0, 3);
    shownDetail = true;
  }
  const times = await call(`/plans/${p.id}/plan_times?per_page=20`);
  if (p === out.plans[0] || p === out.plans[out.plans.length - 1]) {
    out[`times_${p.sort_date.slice(0, 10)}`] = times.ok
      ? (times.body.data || []).map((t) => ({ ...t.attributes, id: t.id }))
      : times.text.slice(0, 120);
  }
}

// Team positions
const positions = await call(`/service_types/${TYPE_ID}/team_positions?per_page=100`);
out.teamPositions = positions.ok ? (positions.body.data || []).map((p) => p.attributes.name) : positions.text.slice(0, 200);

// Blockouts for several people
for (const name of ["Will Vaughan", "Tyler King", "Max Borden", "Tony White", "Brittany Saunders"]) {
  const found = await call(`/people?where[search_name]=${encodeURIComponent(name)}&per_page=10`);
  const people = found.ok ? found.body.data || [] : [];
  const match = people.find((p) => (p.attributes.full_name || "").toLowerCase() === name.toLowerCase()) || people[0];
  if (!match) { out[`person_${name}`] = { error: "not found", candidates: people.map((p) => p.attributes.full_name) }; continue; }
  const bo = await call(`/people/${match.id}/blockouts?per_page=100`);
  const rows = bo.ok ? bo.body.data || [] : [];
  out[`person_${name}`] = {
    id: match.id,
    full_name: match.attributes.full_name,
    blockouts: rows
      .filter((b) => {
        const a = b.attributes || {};
        const end = a.ends_at || a.starts_at || "";
        return end >= "2026-11-01";
      })
      .map((b) => ({
        starts_at: b.attributes.starts_at,
        ends_at: b.attributes.ends_at,
        reason: b.attributes.reason,
        description: b.attributes.description,
        repeat_frequency: b.attributes.repeat_frequency,
        repeat_interval: b.attributes.repeat_interval,
        repeat_period: b.attributes.repeat_period,
        repeat_until: b.attributes.repeat_until,
        group_identifier: b.attributes.group_identifier,
      })),
    blockoutCount: rows.length,
  };
}

fs.mkdirSync("scheduler", { recursive: true });
fs.writeFileSync("scheduler/diagnostics.json", JSON.stringify(out, null, 2));
console.log(`Diagnostics written: ${out.calls.length} calls`);
for (const c of out.calls) if (c.error) console.log(`${c.status} ${c.path} :: ${c.error.slice(0, 120)}`);
