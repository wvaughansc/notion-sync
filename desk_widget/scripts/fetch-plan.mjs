import fs from "fs";

// Planning Center Personal Access Token. Both are required: the API uses HTTP
// basic auth, with the client id as the username and the secret as the password.
// This has to run in Actions rather than the browser — PCO does not allow personal
// access tokens from client-side requests, and the API has no CORS support.
const CLIENT_ID = process.env.PCO_CLIENT_ID;
const CLIENT_SECRET = process.env.PCO_CLIENT_SECRET;
if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error("PCO_CLIENT_ID and PCO_CLIENT_SECRET are both required");
  process.exit(1);
}

const BASE = "https://api.planningcenteronline.com/services/v2";
const AUTH = "Basic " + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64");
const MAX_SONGS = 12; // the widget shows 8 and adds "+N more"
const MAX_PLANS = 8; // plans whose times we look at, soonest first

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
    // Safe to log: this is the error body, never the request credentials
    throw new Error(`GET ${path} -> ${res.status} ${body.slice(0, 200)}`);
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

// Plan times are reachable under the plan and under the service type; try both
async function planTimes(serviceTypeId, planId) {
  try {
    return await getAll(`/plans/${planId}/plan_times`);
  } catch (err) {
    return await getAll(`/service_types/${serviceTypeId}/plans/${planId}/plan_times`);
  }
}

async function planItems(serviceTypeId, planId) {
  try {
    return await getAll(`/plans/${planId}/items`);
  } catch (err) {
    return await getAll(`/service_types/${serviceTypeId}/plans/${planId}/items`);
  }
}

const serviceTypes = await getAll("/service_types");
console.log(`Service types: ${serviceTypes.length}`);

const plans = [];
for (const st of serviceTypes) {
  const name = (st.attributes && st.attributes.name) || st.id;
  try {
    for (const plan of await futurePlans(st.id)) {
      plans.push({ plan, serviceTypeId: st.id, serviceTypeName: name });
    }
  } catch (err) {
    console.error(`Plans for ${name}: ${err.message}`);
  }
}

plans.sort((a, b) => {
  const x = (a.plan.attributes && a.plan.attributes.sort_date) || "";
  const y = (b.plan.attributes && b.plan.attributes.sort_date) || "";
  return String(x).localeCompare(String(y));
});
console.log(`Future plans: ${plans.length}`);

// A plan's sort_date is its first service time, so the soonest plans are the only
// ones that can hold the next service or rehearsal
const now = Date.now();
const times = [];
for (const entry of plans.slice(0, MAX_PLANS)) {
  try {
    for (const time of await planTimes(entry.serviceTypeId, entry.plan.id)) {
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
    console.error(`Times for plan ${entry.plan.id}: ${err.message}`);
  }
}

times.sort((a, b) => a.start - b.start);
const next = times[0];

const doc = { generatedAt: new Date().toISOString(), hasPlan: Boolean(next) };

if (next) {
  const items = await planItems(next.entry.serviceTypeId, next.entry.plan.id);
  const songs = items
    .map((item) => item.attributes || {})
    .filter((a) => a.item_type === "song")
    .sort((a, b) => (a.sequence || 0) - (b.sequence || 0))
    .map((a) => ({
      title: a.title || "Untitled",
      key: a.key_name || null,
      sequence: a.sequence || 0,
    }));

  Object.assign(doc, {
    title: (next.entry.plan.attributes && next.entry.plan.attributes.title) || next.entry.serviceTypeName,
    serviceType: next.entry.serviceTypeName,
    startsAt: new Date(next.start).toISOString(),
    endsAt: new Date(next.end).toISOString(),
    timeType: next.type,
    songCount: songs.length,
    songs: songs.slice(0, MAX_SONGS),
  });
  console.log(
    `${next.type}: ${doc.title} (${doc.serviceType}) at ${doc.startsAt}, ${songs.length} song(s)`
  );
} else {
  console.log("No upcoming service or rehearsal found");
}

fs.mkdirSync("desk_widget", { recursive: true });
fs.writeFileSync("desk_widget/plan.json", JSON.stringify(doc, null, 2));
