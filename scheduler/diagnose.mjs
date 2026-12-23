// Temporary read-only probe used to verify the Planning Center secrets and
// learn the shape of the Services API data. Never writes to Planning Center.
import fs from "fs";

const ID = (process.env.PCO_CLIENT_ID || "").trim();
const SECRET = (process.env.PCO_CLIENT_SECRET || "").trim();
const TYPE_ID = (process.env.PCO_SERVICE_TYPE_ID || "").trim();
const BASE = "https://api.planningcenteronline.com/services/v2";
const AUTH = "Basic " + Buffer.from(`${ID}:${SECRET}`).toString("base64");

const out = {
  generatedAt: new Date().toISOString(),
  hasId: !!ID,
  hasSecret: !!SECRET,
  hasTypeId: !!TYPE_ID,
  typeId: TYPE_ID,
  calls: [],
};

async function call(path) {
  const url = BASE + path;
  const res = await fetch(url, {
    headers: { Authorization: AUTH, Accept: "application/json", "User-Agent": "worship-scheduler" },
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch (e) {}
  const rec = { path, status: res.status };
  out.calls.push(rec);
  if (!res.ok) {
    rec.error = text.slice(0, 300);
    return { error: true, status: res.status, body, text };
  }
  return { error: false, status: res.status, body, text };
}

// 1. Service types (name/id lookup)
const types = await call("/service_types?per_page=100");
if (!types.error) {
  out.serviceTypes = (types.body.data || []).map((d) => ({
    id: d.id,
    name: d.attributes && d.attributes.name,
  }));
  out.serviceTypesTotal = types.body.meta && types.body.meta.total_count;
}

// 2. What PCO_SERVICE_TYPE_ID points to
if (TYPE_ID) {
  const one = await call(`/service_types/${TYPE_ID}`);
  if (!one.error) out.targetType = { id: one.body.data.id, name: one.body.data.attributes.name };
  const plans = await call(`/service_types/${TYPE_ID}/plans?per_page=25&order=sort_date`);
  if (!plans.error) {
    out.plansSample = (plans.body.data || []).slice(0, 10).map((p) => ({
      id: p.id,
      title: p.attributes.title,
      sort_date: p.attributes.sort_date,
      dates: p.attributes.dates,
    }));
    out.plansTotal = plans.body.meta && plans.body.meta.total_count;
  }
  // Try a date range query
  const range = await call(`/service_types/${TYPE_ID}/plans?filter=after&after=2026-11-01T00:00:00Z&per_page=5`);
  out.rangeQuery = range.error ? range.text.slice(0, 200) : (range.body.data || []).map((p) => ({ id: p.id, sort_date: p.attributes.sort_date, title: p.attributes.title }));

  // Team members for the latest plan
  const first = out.plansSample && out.plansSample[0];
  if (first) {
    const tm = await call(`/service_types/${TYPE_ID}/plans/${first.id}/team_members?per_page=100`);
    if (!tm.error) {
      out.teamMembersSample = (tm.body.data || []).map((m) => ({
        id: m.id,
        name: m.attributes.name,
        team_position_name: m.attributes.team_position_name,
        status: m.attributes.status,
        person_id: m.attributes.person_id,
        team_id: m.attributes.team_id,
        relationships: m.relationships,
      })).slice(0, 20);
    }
    const times = await call(`/plans/${first.id}/plan_times?per_page=20`);
    if (!times.error) {
      out.planTimesSample = (times.body.data || []).map((t) => ({
        starts_at: t.attributes.starts_at,
        ends_at: t.attributes.ends_at,
        time_type: t.attributes.time_type,
        name: t.attributes.name,
      }));
    } else {
      const times2 = await call(`/service_types/${TYPE_ID}/plans/${first.id}/plan_times?per_page=20`);
      if (!times2.error) out.planTimesSample = (times2.body.data || []).map((t) => t.attributes);
    }
  }
  const positions = await call(`/service_types/${TYPE_ID}/team_positions?per_page=100`);
  if (!positions.error) {
    out.teamPositionsSample = (positions.body.data || []).map((p) => ({ id: p.id, name: p.attributes.name }));
  }
}

// 3. People lookup and blockouts
const will = await call(`/people?where[search_name]=Will%20Vaughan&per_page=10`);
if (!will.error) {
  out.peopleSearchSample = (will.body.data || []).map((p) => ({
    id: p.id,
    full_name: p.attributes.full_name,
    first_name: p.attributes.first_name,
    last_name: p.attributes.last_name,
  }));
  const pid = out.peopleSearchSample[0] && out.peopleSearchSample[0].id;
  if (pid) {
    const bo = await call(`/people/${pid}/blockouts?per_page=25`);
    if (!bo.error) {
      out.blockoutsSample = (bo.body.data || []).map((b) => ({
        id: b.id,
        attributes: b.attributes,
        relationships: b.relationships,
      })).slice(0, 10);
      const bid = out.blockoutsSample[0] && out.blockoutsSample[0].id;
      if (bid) {
        const bd = await call(`/people/${pid}/blockouts/${bid}/blockout_dates?per_page=25`);
        if (!bd.error) out.blockoutDatesSample = (bd.body.data || []).map((d) => ({ id: d.id, attributes: d.attributes }));
      }
    }
    const sched = await call(`/people/${pid}/schedules?filter=future&per_page=10&order=starts_at`);
    if (!sched.error) {
      out.schedulesSample = (sched.body.data || []).map((s) => ({
        id: s.id,
        attributes: s.attributes,
        relationships: s.relationships,
      })).slice(0, 5);
    }
  }
}

fs.mkdirSync("scheduler", { recursive: true });
fs.writeFileSync("scheduler/diagnostics.json", JSON.stringify(out, null, 2));
console.log(`Diagnostics written: ${out.calls.length} calls`);
for (const c of out.calls) console.log(`${c.status} ${c.path}${c.error ? " :: " + c.error.slice(0, 120) : ""}`);
