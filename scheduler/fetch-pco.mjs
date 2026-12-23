// Read-only Planning Center fetch for the monthly worship scheduler.
// Uses the personal access token in PCO_CLIENT_ID / PCO_CLIENT_SECRET and the
// Greer service type in PCO_SERVICE_TYPE_ID. Never writes to Planning Center.
import fs from "fs";
import {
  ALL_PEOPLE,
  ROSTER,
  canonicalName,
  localDate,
  prevMonth,
  nextMonth,
  daysInMonth,
  parseMonth,
  pad2,
  statusWord,
  isDeclined,
  isShadowPosition,
} from "../desk_widget/scheduler-rules.js";

const RAW_ID = process.env.PCO_CLIENT_ID || "";
const RAW_SECRET = process.env.PCO_CLIENT_SECRET || "";
const ID = RAW_ID.trim();
const SECRET = RAW_SECRET.trim();
const TYPE_ID = (process.env.PCO_SERVICE_TYPE_ID || "").trim();
if (!ID || !SECRET) {
  console.error("Set PCO_CLIENT_ID and PCO_CLIENT_SECRET");
  process.exit(1);
}
if (!TYPE_ID) {
  console.error("Set PCO_SERVICE_TYPE_ID");
  process.exit(1);
}

const BASE = "https://api.planningcenteronline.com/services/v2";
const AUTH = "Basic " + Buffer.from(`${ID}:${SECRET}`).toString("base64");

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : "";
}

function defaultNextMonth() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const y = Number(parts.find((p) => p.type === "year").value);
  const m = Number(parts.find((p) => p.type === "month").value);
  return nextMonth(`${y}-${pad2(m)}`);
}

const MONTH = (argValue("--month") || process.env.MONTH || "").trim() || defaultNextMonth();
parseMonth(MONTH);
const PREV = prevMonth(MONTH);
const NEXT = nextMonth(MONTH);
const PREV_START = `${PREV}-01`;
const NEXT_BOUNDARY = `${NEXT}-10`;

const warnings = [];

class ApiError extends Error {
  constructor(endpoint, status, detail) {
    super(`GET ${endpoint} -> ${status}${detail ? " " + detail : ""}`);
    this.endpoint = endpoint;
    this.status = status;
  }
}

let rateCount = 0;
let rateLimit = 100;
let ratePeriod = 20;

async function request(path, attempt) {
  if (rateCount >= rateLimit - 5) {
    console.log(`  rate limit reached (${rateCount}/${rateLimit}), waiting ${ratePeriod}s`);
    await new Promise((done) => setTimeout(done, ratePeriod * 1000));
    rateCount = 0;
  }
  const res = await fetch(BASE + path, {
    headers: { Authorization: AUTH, Accept: "application/json", "User-Agent": "worship-scheduler" },
  });
  const header = (name, fallback) => {
    const v = Number(res.headers && res.headers.get && res.headers.get(name));
    return Number.isFinite(v) && v > 0 ? v : fallback;
  };
  rateLimit = header("X-PCO-API-Request-Rate-Limit", rateLimit);
  ratePeriod = header("X-PCO-API-Request-Rate-Period", ratePeriod);
  rateCount = header("X-PCO-API-Request-Rate-Count", rateCount + 1);
  if (res.status === 429 && attempt < 5) {
    const wait = header("Retry-After", 5);
    console.warn(`  throttled, waiting ${wait}s`);
    await new Promise((done) => setTimeout(done, Math.min(wait, 60) * 1000));
    rateCount = 0;
    return request(path, attempt + 1);
  }
  return res;
}

async function get(path) {
  const res = await request(path, 0);
  if (!res.ok) {
    const body = await res.text();
    throw new ApiError(path.split("?")[0], res.status, body.slice(0, 160));
  }
  return res.json();
}

async function getAll(path, perPage = 100) {
  const out = [];
  for (let offset = 0; offset < 5000; offset += perPage) {
    const sep = path.includes("?") ? "&" : "?";
    const body = await get(`${path}${sep}per_page=${perPage}&offset=${offset}`);
    const rows = body.data || [];
    out.push(...rows);
    if (rows.length < perPage) break;
  }
  return out;
}

function timeRows(rows) {
  return (rows || [])
    .map((t) => t.attributes || t)
    .filter((a) => a.starts_at)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .map((a) => ({
      startsAt: new Date(a.starts_at).toISOString(),
      endsAt: a.ends_at ? new Date(a.ends_at).toISOString() : null,
      timeType: a.time_type || "service",
      name: a.name || "",
    }));
}

async function planTimes(planId) {
  const paths = [`/plans/${planId}/plan_times`, `/service_types/${TYPE_ID}/plans/${planId}/plan_times`];
  for (const path of paths) {
    try {
      return timeRows(await getAll(path, 100));
    } catch (err) {
      // try the next path
    }
  }
  return [];
}

async function main() {
  const out = {
    generatedAt: new Date().toISOString(),
    month: MONTH,
    prevMonth: PREV,
    nextMonth: NEXT,
    serviceType: null,
    plans: [],
    people: {},
    warnings,
  };

  const st = await get(`/service_types/${TYPE_ID}`);
  out.serviceType = { id: String(st.data.id), name: st.data.attributes.name || "" };
  console.log(`Service type ${out.serviceType.id}: ${out.serviceType.name}`);

  // Plans from the previous month through the start of next month
  const planQuery = `/service_types/${TYPE_ID}/plans?filter=after&after=${encodeURIComponent(PREV_START + "T00:00:00Z")}&order=sort_date`;
  const allPlans = await getAll(planQuery, 100);
  const windowPlans = allPlans
    .map((p) => {
      const a = p.attributes || {};
      return {
        id: String(p.id),
        date: localDate(a.sort_date),
        sortDate: a.sort_date || "",
        title: a.title || "",
      };
    })
    .filter((p) => p.date >= PREV_START && p.date <= NEXT_BOUNDARY)
    .sort((a, b) => a.date.localeCompare(b.date));
  console.log(`Plans in window ${PREV_START}..${NEXT_BOUNDARY}: ${windowPlans.length}`);

  for (const plan of windowPlans) {
    const times = await planTimes(plan.id);
    const members = [];
    try {
      const rows = await getAll(`/service_types/${TYPE_ID}/plans/${plan.id}/team_members`, 100);
      for (const m of rows) {
        const a = m.attributes || {};
        const rel = (m.relationships && m.relationships.person && m.relationships.person.data) || null;
        const rawName = a.name || "";
        members.push({
          name: canonicalName(rawName),
          pcoName: rawName,
          personId: rel ? String(rel.id) : a.person_id ? String(a.person_id) : "",
          position: a.team_position_name || "",
          teamId: m.relationships && m.relationships.team && m.relationships.team.data ? String(m.relationships.team.data.id) : "",
          status: statusWord(a.status),
          statusRaw: a.status || "",
        });
      }
    } catch (err) {
      warnings.push(`Team members for plan ${plan.id} (${plan.date}) failed: ${err.message}`);
    }
    out.plans.push({ ...plan, times, members });
  }

  // Full people list so roster names can be matched to Planning Center ids.
  // The /people filters are ignored by the API, so match locally.
  let allPeople = [];
  try {
    allPeople = await getAll("/people", 100);
    console.log(`People in organization: ${allPeople.length}`);
  } catch (err) {
    warnings.push(`People list failed: ${err.message}`);
  }
  const peopleByName = new Map();
  for (const p of allPeople) {
    const name = ((p.attributes && p.attributes.full_name) || "").replace(/\s+/g, " ").trim();
    if (name) peopleByName.set(name.toLowerCase(), { id: String(p.id), fullName: name });
  }
  const idFromPlans = new Map();
  for (const plan of out.plans) {
    for (const m of plan.members || []) {
      if (m.personId && m.name && !idFromPlans.has(m.name)) idFromPlans.set(m.name, m.personId);
    }
  }
  const rosterIdByName = new Map();
  for (const rosterName of ALL_PEOPLE) {
    const lower = rosterName.toLowerCase();
    let found = peopleByName.get(lower) || null;
    if (!found) {
      const [first, ...rest] = lower.split(" ");
      const last = rest.join(" ");
      for (const [key, val] of peopleByName) {
        const parts = key.split(" ");
        const kLast = parts.slice(-1)[0];
        const kFirst = parts.slice(0, -1).join(" ");
        if (kLast !== last) continue;
        if (kFirst === first || (kFirst.startsWith(first) && first.length >= 3) || (first.startsWith(kFirst) && kFirst.length >= 3)) {
          found = val;
          break;
        }
      }
    }
    if (found) rosterIdByName.set(rosterName, found.id);
    else if (idFromPlans.has(rosterName)) rosterIdByName.set(rosterName, idFromPlans.get(rosterName));
    else warnings.push(`No Planning Center person match for roster name: ${rosterName}`);
  }
  console.log(`Roster matched: ${rosterIdByName.size}/${ALL_PEOPLE.length}`);

  const schedRangeStart = PREV_START;
  const schedRangeEnd = NEXT_BOUNDARY;
  const otherPlanTimes = new Map();
  async function commitmentTimes(planId, serviceTypeId) {
    const key = `${serviceTypeId}:${planId}`;
    if (otherPlanTimes.has(key)) return otherPlanTimes.get(key);
    const paths = [`/plans/${planId}/plan_times`, `/service_types/${serviceTypeId}/plans/${planId}/plan_times`];
    let times = [];
    for (const path of paths) {
      try {
        times = timeRows(await getAll(path, 100));
        break;
      } catch (err) {
        // try next
      }
    }
    otherPlanTimes.set(key, times);
    return times;
  }

  for (const person of ALL_PEOPLE) {
    const rec = { id: rosterIdByName.get(person) || null, blockouts: [], commitments: [] };
    out.people[person] = rec;
    if (!rec.id) continue;
    // Blockouts from the Services API
    try {
      const rows = await getAll(`/people/${rec.id}/blockouts`, 100);
      rec.blockouts = rows.map((b) => {
        const a = b.attributes || {};
        return {
          starts_at: a.starts_at,
          ends_at: a.ends_at,
          reason: a.reason || "",
          description: a.description || "",
          repeat_frequency: a.repeat_frequency || "no_repeat",
          repeat_interval: a.repeat_interval || null,
          repeat_period: a.repeat_period || null,
          repeat_until: a.repeat_until || null,
        };
      });
    } catch (err) {
      warnings.push(`Blockouts for ${person} failed: ${err.message}`);
    }
    // Assignments in other service types
    try {
      const schedules = await getAll(`/people/${rec.id}/schedules?filter=future&order=starts_at`, 100);
      for (const row of schedules) {
        const a = row.attributes || {};
        const rel = row.relationships || {};
        const planId = rel.plan && rel.plan.data ? String(rel.plan.data.id) : "";
        const typeRef = rel.service_type && rel.service_type.data ? rel.service_type.data : null;
        const typeId = typeRef ? String(typeRef.id) : "";
        if (!planId) continue;
        if (typeId === String(TYPE_ID)) continue; // Greer plans are read above
        if (isDeclined(a.status)) continue;
        if (isShadowPosition(a.team_position_name)) continue;
        const date = localDate(a.sort_date);
        if (date < schedRangeStart || date > schedRangeEnd) continue;
        const serviceTypeName = a.service_type_name || "";
        const teamName = a.team_name || "";
        const position = a.team_position_name || "";
        if (person === "Scott Lundin" && /cabin/i.test(`${serviceTypeName} ${teamName} ${position}`)) continue;
        const times = await commitmentTimes(planId, typeId);
        rec.commitments.push({
          date,
          sortDate: a.sort_date || "",
          status: statusWord(a.status),
          serviceTypeId: typeId,
          serviceTypeName,
          teamName,
          position,
          planId,
          times,
        });
      }
    } catch (err) {
      warnings.push(`Schedules for ${person} failed: ${err.message}`);
    }
  }

  // A small readable summary in the log (never prints secrets)
  const will = out.people["Will Vaughan"];
  const max = out.people["Max Borden"];
  console.log(`Will Vaughan commitments in range: ${will ? will.commitments.length : 0}`);
  for (const c of (will && will.commitments) || []) console.log(`  ${c.date} ${c.serviceTypeName} ${c.position} (${c.status})`);
  console.log(`Max Borden blockout records: ${max ? max.blockouts.length : 0}`);
  for (const b of (max && max.blockouts) || []) console.log(`  ${b.starts_at} -> ${b.ends_at} ${b.reason} [${b.repeat_frequency}]`);

  fs.mkdirSync("scheduler", { recursive: true });
  fs.writeFileSync("scheduler/pco-data.json", JSON.stringify(out, null, 2));
  console.log(`Wrote scheduler/pco-data.json for ${MONTH}`);
  if (warnings.length) {
    console.log(`Warnings: ${warnings.length}`);
    for (const w of warnings.slice(0, 10)) console.log(`  ${w}`);
  }
}

try {
  await main();
} catch (err) {
  console.error(err.message || err);
  process.exit(1);
}
