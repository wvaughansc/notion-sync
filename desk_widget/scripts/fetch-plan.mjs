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
const MAX_TIMES = 30; // every item in the run sheet, capped so plan.json stays small
const MAX_PLANS = 8; // plans whose times we look at, soonest first
const OUT = "desk_widget";

// Carries the endpoint and status so a failure can be reported without a log
class ApiError extends Error {
  constructor(endpoint, status, detail) {
    super(`GET ${endpoint} -> ${status}${detail ? " " + detail : ""}`);
    this.endpoint = endpoint;
    this.status = status;
  }
}

async function get(path) {
  const res = await fetch(BASE + path, {
    headers: {
      Authorization: AUTH,
      Accept: "application/json",
      "User-Agent": "desk-widget",
    },
  });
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

// Plan times and items are reachable under the plan and under the service type
async function child(serviceTypeId, planId, name) {
  try {
    return await getAll(`/plans/${planId}/${name}`);
  } catch (err) {
    return await getAll(`/service_types/${serviceTypeId}/plans/${planId}/${name}`);
  }
}

async function main() {
  let serviceTypes;
  if (SERVICE_TYPE_ID) {
    // Skip the discovery request: go straight to the service type you already use
    serviceTypes = [{ id: SERVICE_TYPE_ID, attributes: { name: "" } }];
    try {
      const one = await get(`/service_types/${SERVICE_TYPE_ID}`);
      if (one.data) serviceTypes = [one.data];
    } catch (err) {
      console.warn(`Reading service type ${SERVICE_TYPE_ID} failed: ${err.message}`);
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
      for (const plan of await futurePlans(st.id)) {
        plans.push({ plan, serviceTypeId: st.id, serviceTypeName: name });
      }
    } catch (err) {
      failures.push(err);
      console.error(`Plans for ${name}: ${err.message}`);
    }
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

  times.sort((a, b) => a.start - b.start);
  const next = times[0];

  const doc = { generatedAt: new Date().toISOString(), hasPlan: Boolean(next) };

  if (next) {
    const items = await child(next.entry.serviceTypeId, next.entry.plan.id, "items");
    // Items run in plan order and their lengths are seconds, so an item starts at the plan
    // start plus everything before it. One item with no length makes every time after it a
    // guess, so those are left out rather than shown wrong. The set is only the songs; the
    // run sheet is every item with the time it starts, which the widget shows on its own card.
    const ordered = items
      .map((item) => item.attributes || {})
      .sort((a, b) => (a.sequence || 0) - (b.sequence || 0));
    const songs = [];
    const times = [];
    let cursor = next.start;
    let timed = true;
    for (const a of ordered) {
      const startsAt = timed ? new Date(cursor).toISOString() : null;
      if (a.item_type === "song") {
        songs.push({
          title: a.title || "Untitled",
          key: a.key_name || null,
          sequence: a.sequence || 0,
        });
      }
      times.push({ title: a.title || "Untitled", type: a.item_type || "", startsAt });
      const seconds = Number(a.length);
      if (a.length === null || a.length === undefined || a.length === "" || !Number.isFinite(seconds) || seconds < 0) {
        timed = false;
      } else {
        cursor += seconds * 1000;
      }
    }

    // Who is scheduled for this plan. A failure here should not lose the set list,
    // so it is caught and the card reports the team as unavailable.
    let team = [];
    let teamError = null;
    try {
      const members = await getAll(
        `/service_types/${next.entry.serviceTypeId}/plans/${next.entry.plan.id}/team_members`
      );
      team = members
        .map((m) => m.attributes || {})
        .filter((a) => statusWord(a.status) !== "declined")
        .map((a) => ({
          name: a.name || "Unnamed",
          position: a.team_position_name || "",
          status: statusWord(a.status),
        }));
    } catch (err) {
      teamError = err.message;
      console.error(`Team for plan ${next.entry.plan.id}: ${err.message}`);
    }

    Object.assign(doc, {
      title: (next.entry.plan.attributes && next.entry.plan.attributes.title) || next.entry.serviceTypeName,
      serviceType: next.entry.serviceTypeName,
      startsAt: new Date(next.start).toISOString(),
      endsAt: new Date(next.end).toISOString(),
      timeType: next.type,
      songCount: songs.length,
      songs: songs.slice(0, MAX_SONGS),
      timeCount: times.length,
      times: times.slice(0, MAX_TIMES),
      teamCount: team.length,
      unconfirmedCount: team.filter((m) => m.status === "unconfirmed").length,
      team,
      teamError,
    });
    console.log(`${next.type}: ${doc.title} (${doc.serviceType}) at ${doc.startsAt}, ${songs.length} song(s)`);
  } else {
    // Nothing upcoming is a real answer, but every lookup failing is not: report
    // the first failure instead of quietly showing an empty card
    if (plans.length && failures.length) throw failures[0];
    console.log("No upcoming service or rehearsal found");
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
