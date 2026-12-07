import fs from "fs";

// Planning Center Personal Access Token. Both are required: the API uses HTTP
// basic auth, with the client id as the username and the secret as the password.
// This has to run in Actions rather than the browser — PCO does not allow personal
// access tokens from client-side requests, and the API has no CORS support.
// A value pasted into a secret box can pick up a trailing newline or space, which
// makes the Basic header invalid and gets a 401 that a hardcoded script never sees
const RAW_ID = process.env.PCO_CLIENT_ID || "";
const RAW_SECRET = process.env.PCO_CLIENT_SECRET || "";
const CLIENT_ID = RAW_ID.trim();
const CLIENT_SECRET = RAW_SECRET.trim();
const ACCESS_TOKEN = (process.env.PCO_ACCESS_TOKEN || "").trim();
const TRIMMED = RAW_ID !== CLIENT_ID || RAW_SECRET !== CLIENT_SECRET;
// Optional. When set, skip listing every service type and go straight to this one.
const SERVICE_TYPE_ID = process.env.PCO_SERVICE_TYPE_ID;
if (!ACCESS_TOKEN && (!CLIENT_ID || !CLIENT_SECRET)) {
  console.error("Set PCO_CLIENT_ID and PCO_CLIENT_SECRET, or PCO_ACCESS_TOKEN");
  process.exit(1);
}

const BASE = "https://api.planningcenteronline.com/services/v2";
const AUTH = ACCESS_TOKEN
  ? `Bearer ${ACCESS_TOKEN}`
  : "Basic " + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64");
const MAX_SONGS = 12; // the widget shows 8 and adds "+N more"
const MAX_TIMES = 30; // a plan has only a few times; the cap just keeps plan.json small
const MAX_PLANS = 12; // plans whose times we look at, soonest first
const MAX_CHOICES = 6; // upcoming plans the page offers as bubbles
const OUT = "desk_widget";

// Carries the endpoint and status so a failure can be reported without a log
class ApiError extends Error {
  constructor(endpoint, status, detail) {
    super(`GET ${endpoint} -> ${status}${detail ? " " + detail : ""}`);
    this.endpoint = endpoint;
    this.status = status;
  }
}

// Planning Center allows 100 requests per 20 seconds and says to pace by its headers
// rather than a fixed number, so the window is read from every response. A 429 also
// carries Retry-After; waiting for it is the documented way back in.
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
    headers: {
      Authorization: AUTH,
      Accept: "application/json",
      "User-Agent": "desk-widget",
    },
  });
  const header = function (name, fallback) {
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

// Plans support filter=future, but fall back to filtering locally if a service
// type doesn't accept it
async function futurePlans(serviceTypeId) {
  try {
    const body = await get(`/service_types/${serviceTypeId}/plans?per_page=25&filter=future`);
    return body.data || [];
  } catch (err) {
    console.warn(`  filter=future rejected, sorting locally: ${err.message}`);
    const body = await get(`/service_types/${serviceTypeId}/plans?per_page=25`);
    const cutoff = Date.now() - 24 * 60 * 60 * 1000; // keep anything from yesterday on
    return (body.data || []).filter((p) => {
      const date = p.attributes && p.attributes.sort_date;
      return date ? new Date(date).getTime() >= cutoff : true;
    });
  }
}

// PlanPerson status comes back as C/U/D (or the words); the widget only needs to
// know whether someone has confirmed yet
function statusWord(status) {
  const v = String(status || "").toUpperCase();
  if (v.startsWith("C")) return "confirmed";
  if (v.startsWith("U")) return "unconfirmed";
  if (v.startsWith("D")) return "declined";
  return "";
}

// Items plus the arrangements they point at, which carry the arrangement name and BPM.
// The include is optional: if the API rejects it, the items still come back without it.
async function planItems(serviceTypeId, planId) {
  const paths = [
    `/plans/${planId}/items`,
    `/service_types/${serviceTypeId}/plans/${planId}/items`,
  ];
  let lastError = null;
  for (const path of paths) {
    for (const include of ["&include=arrangement", ""]) {
      try {
        const out = { data: [], included: [] };
        for (let offset = 0; offset < 5000; offset += 100) {
          const body = await get(`${path}?per_page=100&offset=${offset}${include}`);
          out.data.push(...(body.data || []));
          out.included.push(...(body.included || []));
          if ((body.data || []).length < 100) break;
        }
        return out;
      } catch (err) {
        lastError = err;
      }
    }
  }
  throw lastError;
}

// Who Planning Center assigns to an item, which is where a song's leader lives. An
// assignment points at a person or a team position, so both are looked up by name.
async function itemAssignments(serviceTypeId, planId, itemId) {
  const base = `/service_types/${serviceTypeId}/plans/${planId}/items/${itemId}/item_assignments`;
  for (const query of ["?include=assignable&per_page=100", "?per_page=100"]) {
    try {
      const body = await get(base + query);
      return { rows: body.data || [], included: body.included || [] };
    } catch (err) {
      // try again without the include; a missing leader is not worth failing the set
    }
  }
  return null;
}

function assignmentName(found, peopleById) {
  if (!found) return "";
  const includedNames = new Map();
  for (const inc of found.included) {
    const name = (inc.attributes && inc.attributes.name) || "";
    if (name) includedNames.set(String(inc.id), name);
  }
  for (const row of found.rows) {
    const data = row.relationships && row.relationships.assignable && row.relationships.assignable.data;
    if (!data) continue;
    const name = includedNames.get(String(data.id)) || peopleById.get(String(data.id));
    if (name) return name;
  }
  return "";
}

// Plan times and items are reachable under the plan and under the service type
async function child(serviceTypeId, planId, name) {
  try {
    return await getAll(`/plans/${planId}/${name}`);
  } catch (err) {
    return await getAll(`/service_types/${serviceTypeId}/plans/${planId}/${name}`);
  }
}

// Who is serving on a plan. Cached: the same lookup says which person this widget
// belongs to, and fills the serving card, so it is read once per plan.
const teamCache = new Map();
async function planTeam(entry) {
  const planId = entry.plan.id;
  if (teamCache.has(planId)) return teamCache.get(planId);
  const found = { team: [], teamError: null, peopleById: new Map() };
  try {
    const members = await getAll(
      `/service_types/${entry.serviceTypeId}/plans/${planId}/team_members`
    );
    for (const m of members) {
      const a = m.attributes || {};
      const person = m.relationships && m.relationships.person && m.relationships.person.data;
      const id = a.person_id || (person && person.id);
      if (id && a.name) found.peopleById.set(String(id), a.name);
    }
    found.team = members
      .map((m) => m.attributes || {})
      .filter((a) => statusWord(a.status) !== "declined")
      .map((a) => ({
        name: a.name || "Unnamed",
        position: a.team_position_name || "",
        status: statusWord(a.status),
      }));
  } catch (err) {
    found.teamError = err.message;
    console.error(`Team for plan ${planId}: ${err.message}`);
  }
  teamCache.set(planId, found);
  return found;
}

// The person this widget belongs to: whoever is on the most of the plans in hand.
// Serving the same service most weeks is enough to find them, and nothing about the
// widget is per-person yet, so a wrong guess only widens the list.
async function selfPersonId(entries) {
  const set = (process.env.PCO_PERSON_ID || "").trim();
  if (set) return set;
  const counts = new Map();
  for (const entry of entries) {
    const found = await planTeam(entry);
    for (const personId of found.peopleById.keys()) {
      counts.set(personId, (counts.get(personId) || 0) + 1);
    }
  }
  let best = null;
  let bestCount = 0;
  for (const [personId, count] of counts) {
    // A band serves together, so several people are on every plan. The log says
    // which id was taken and how many plans it was on, so the order is visible.
    console.log(`  ${personId} is on ${count} of these plans`);
    if (count > bestCount) {
      best = personId;
      bestCount = count;
    }
  }
  return bestCount > 1 ? best : null;
}

// Every plan this person is scheduled for, from any service type — the API behind the
// Plans app's own "your schedule" list. Returns entries shaped like the ones above,
// so a special event or a student service can become a bubble like any other plan.
async function personPlans(personId) {
  const rows = [];
  try {
    for (let offset = 0; offset < 500; offset += 100) {
      const body = await get(
        `/people/${personId}/schedules?filter=future&per_page=100&offset=${offset}&order=starts_at`
      );
      rows.push(...(body.data || []));
      if ((body.data || []).length < 100) break;
    }
  } catch (err) {
    // No schedule endpoint means no extra plans, not no plan at all
    console.warn(`Schedule for person ${personId} failed: ${err.message}`);
    return [];
  }
  if (!rows.length) return [];
  console.log(`  schedule names ${rows[0].attributes && rows[0].attributes.person_name}`);

  // A schedule row carries its own date and the service type's name, but not the
  // plan's title, and /schedules only includes plan_times. The plan is one small
  // read, so each is fetched for its title and date.
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    const a = row.attributes || {};
    const planRef = row.relationships && row.relationships.plan && row.relationships.plan.data;
    if (!planRef || seen.has(String(planRef.id))) continue;
    seen.add(String(planRef.id));
    if (String(a.status || "").toUpperCase().startsWith("D")) continue; // declined

    const typeRef =
      row.relationships && row.relationships.service_type && row.relationships.service_type.data;
    const typeId = typeRef ? String(typeRef.id) : "";

    let plan = { sort_date: a.sort_date || "" };
    for (const path of [`/plans/${planRef.id}`, `/service_types/${typeId}/plans/${planRef.id}`]) {
      try {
        const one = await get(path);
        if (one.data && one.data.attributes) {
          plan = one.data.attributes;
          break;
        }
      } catch (err) {
        // the plan still sorts by the schedule row's own date
      }
    }

    out.push({
      plan: { id: String(planRef.id), attributes: plan },
      serviceTypeId: typeId,
      serviceTypeName: a.service_type_name || "",
    });
    if (out.length >= MAX_PLANS) break;
  }
  return out;
}

async function main() {
  // The service types to read, in order: the Sunday one this widget was built around,
  // then any others added beside it. Reading every type in a large organization is
  // hundreds of calls, so the list is explicit rather than open ended.
  const ids = (process.env.PCO_SERVICE_TYPE_IDS || SERVICE_TYPE_ID || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  let serviceTypes;
  if (ids.length) {
    serviceTypes = [];
    for (const id of ids) {
      try {
        const one = await get(`/service_types/${id}`);
        if (one.data) serviceTypes.push(one.data);
        else serviceTypes.push({ id, attributes: { name: "" } });
      } catch (err) {
        console.warn(`Reading service type ${id} failed: ${err.message}`);
        serviceTypes.push({ id, attributes: { name: "" } });
      }
    }
  } else {
    serviceTypes = await getAll("/service_types");
  }
  console.log(`Service types: ${serviceTypes.length}`);

  const plans = [];
  const failures = [];
  for (const st of serviceTypes) {
    const name = (st.attributes && st.attributes.name) || st.id;
    try {
      const upcoming = await futurePlans(st.id);
      for (const plan of upcoming) {
        plans.push({ plan, serviceTypeId: st.id, serviceTypeName: name });
      }
      console.log(`  ${name}: ${upcoming.length} upcoming`);
    } catch (err) {
      failures.push(err);
      console.error(`Plans for ${name}: ${err.message}`);
    }
  }

  // The service type this widget was built around, plus every other plan this person
  // is scheduled for. Reading all 170 service types instead would be hundreds of calls
  // and would put other campuses' services on the cards.
  const selfId = await selfPersonId(plans.slice(0, MAX_CHOICES));
  if (selfId) {
    const mine = await personPlans(selfId);
    const have = new Set(plans.map((entry) => entry.plan.id));
    let added = 0;
    for (const entry of mine) {
      if (have.has(entry.plan.id)) continue;
      plans.push(entry);
      have.add(entry.plan.id);
      added++;
    }
    console.log(`Person ${selfId}: ${mine.length} upcoming, ${added} outside the listed types`);
  } else {
    console.warn("No person found on these plans; reading only the listed service types");
  }

  plans.sort((a, b) => {
    const x = (a.plan.attributes && a.plan.attributes.sort_date) || "";
    const y = (b.plan.attributes && b.plan.attributes.sort_date) || "";
    return String(x).localeCompare(String(y));
  });
  console.log(`Future plans: ${plans.length}`);

  // A plan's sort_date is its first service time, so the soonest plans are the
  // only ones that can hold the next service or rehearsal
  const now = Date.now();
  const times = [];
  for (const entry of plans.slice(0, MAX_PLANS)) {
    try {
      for (const time of await child(entry.serviceTypeId, entry.plan.id, "plan_times")) {
        const a = time.attributes || {};
        const type = a.time_type || "service";
        // Only services and rehearsals, not "other" times like team arrival
        if (type !== "service" && type !== "rehearsal") continue;
        if (!a.starts_at) continue;
        const start = new Date(a.starts_at).getTime();
        const end = a.ends_at ? new Date(a.ends_at).getTime() : start + 60 * 60 * 1000;
        if (end <= now) continue; // already over
        times.push({ start, end, type, entry });
      }
    } catch (err) {
      failures.push(err);
      console.error(`Times for plan ${entry.plan.id}: ${err.message}`);
    }
  }

  // A plan can be scheduled with only "other" times (a special event, a run-through),
  // or have its times recorded after its date. Those plans are still coming up, so the
  // plan's own sort_date stands in for them; otherwise they would never become a bubble.
  const timed = new Set(times.map((t) => t.entry.plan.id));
  for (const entry of plans.slice(0, MAX_PLANS)) {
    if (timed.has(entry.plan.id)) continue;
    const at = entry.plan.attributes && entry.plan.attributes.sort_date;
    if (!at) continue;
    const start = new Date(at).getTime();
    if (!Number.isFinite(start) || start + 60 * 60 * 1000 <= now) continue;
    times.push({ start, end: start + 60 * 60 * 1000, type: "other", entry });
    console.log(`  ${entry.serviceTypeName}: ${(entry.plan.attributes || {}).title} has no service time, using its date`);
  }

  times.sort((a, b) => a.start - b.start);
  // Everything the page shows for one plan: its set, its own times, and who is serving
  const payloadFor = async function (next) {
    const items = await planItems(next.entry.serviceTypeId, next.entry.plan.id);
    const arrangements = new Map();
    for (const inc of items.included) {
      if (inc.type === "Arrangement") arrangements.set(String(inc.id), inc.attributes || {});
    }
    const songs = items.data
      .filter((item) => (item.attributes && item.attributes.item_type) === "song")
      .sort((a, b) => ((a.attributes && a.attributes.sequence) || 0) - ((b.attributes && b.attributes.sequence) || 0))
      .map((item) => {
        const a = item.attributes || {};
        const rel = item.relationships && item.relationships.arrangement && item.relationships.arrangement.data;
        const arrangement = (rel && arrangements.get(String(rel.id))) || {};
        const bpm = Number(arrangement.bpm);
        return {
          itemId: item.id, // not written out: only used to read this item's assignments
          title: a.title || "Untitled",
          key: a.key_name || null,
          sequence: a.sequence || 0,
          arrangement: arrangement.name || "",
          bpm: Number.isFinite(bpm) && bpm > 0 ? Math.round(bpm) : null,
          leader: "",
        };
      });

    // The plan's own times: its rehearsals, services and anything else scheduled for it.
    // These are the times the service runs at, not the times of the items within it.
    let planTimes = [];
    try {
      const rows = await child(next.entry.serviceTypeId, next.entry.plan.id, "plan_times");
      planTimes = rows
        .map((t) => t.attributes || {})
        .filter((a) => a.starts_at)
        .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))
        .map((a) => ({
          startsAt: new Date(a.starts_at).toISOString(),
          endsAt: a.ends_at ? new Date(a.ends_at).toISOString() : null,
          timeType: a.time_type || "service",
          name: a.name || "",
        }));
    } catch (err) {
      failures.push(err);
      console.error(`Times for plan ${next.entry.plan.id}: ${err.message}`);
    }

    // Who is scheduled for this plan, with their person ids so an item assignment can be
    // turned into a name without another lookup. A failure here should not lose the set
    // list, so it is caught and the card reports the team as unavailable.
    const found = await planTeam(next.entry);
    const team = found.team;
    const teamError = found.teamError;
    const peopleById = found.peopleById;

    // A song's leader is a per-item assignment in Planning Center. A failure here leaves
    // the leader off that song rather than losing the set.
    for (const song of songs) {
      const found = await itemAssignments(next.entry.serviceTypeId, next.entry.plan.id, song.itemId);
      song.leader = assignmentName(found, peopleById);
    }

    return {
      hasPlan: true, // each entry of plans is a real plan; only the top-level copy varies
      id: next.entry.plan.id,
      title: (next.entry.plan.attributes && next.entry.plan.attributes.title) || next.entry.serviceTypeName,
      serviceType: next.entry.serviceTypeName,
      // The date a bubble shows: the plan's first service time, not a rehearsal
      labelAt: (planTimes.find((t) => t.timeType === "service") || planTimes[0] || { startsAt: new Date(next.start).toISOString() }).startsAt,
      startsAt: new Date(next.start).toISOString(),
      endsAt: new Date(next.end).toISOString(),
      timeType: next.type,
      songCount: songs.length,
      songs: songs.slice(0, MAX_SONGS).map((s) => ({
        title: s.title,
        key: s.key,
        sequence: s.sequence,
        arrangement: s.arrangement,
        bpm: s.bpm,
        leader: s.leader,
      })),
      timeCount: planTimes.length,
      times: planTimes.slice(0, MAX_TIMES),
      teamCount: team.length,
      unconfirmedCount: team.filter((m) => m.status === "unconfirmed").length,
      team,
      teamError,
    };
  };

  // One entry per plan, at the earliest time it still has upcoming, soonest first, so the
  // bubbles under the page can offer the next few services and not just the next one
  const soonest = new Map();
  for (const t of times) {
    const seen = soonest.get(t.entry.plan.id);
    if (!seen || t.start < seen.start) soonest.set(t.entry.plan.id, t);
  }
  const choices = Array.from(soonest.values())
    .sort((a, b) => a.start - b.start)
    .slice(0, MAX_CHOICES);

  const doc = { generatedAt: new Date().toISOString(), hasPlan: choices.length > 0 };

  if (choices.length === 0) {
    // Nothing upcoming is a real answer, but every lookup failing is not: report
    // the first failure instead of quietly showing an empty card
    if (plans.length && failures.length) throw failures[0];
    console.log("No upcoming service or rehearsal found");
  } else {
    doc.plans = [];
    for (const choice of choices) doc.plans.push(await payloadFor(choice));
    // The next plan also stays at the top level, so a page cached from before the
    // bubbles existed still shows a plan
    Object.assign(doc, doc.plans[0]);
    console.log(doc.plans.map((p) => `${p.timeType}: ${p.title} at ${p.startsAt} (${p.songCount} songs)`).join(" | "));
  }

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(`${OUT}/plan.json`, JSON.stringify(doc, null, 2));
  try { fs.unlinkSync(`${OUT}/plan-error.json`); } catch (err) {} // stale failure gone
}

try {
  await main();
} catch (err) {
  // Leave the last good plan.json alone and record why it failed, so the card can
  // say so and the cause is readable without the Actions log
  const endpoint = err.endpoint || "";
  const status = err.status || 0;
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    `${OUT}/plan-error.json`,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        endpoint,
        status,
        // Neither of these is a secret: they say how the request was made
        auth: ACCESS_TOKEN ? "bearer" : "basic",
        trimmed: TRIMMED,
      },
      null,
      2
    )
  );
  console.error(err.message);
  process.exit(1);
}
