import ical from "node-ical";
import fs from "fs";

// ICAL_URLS: one or more "secret address in iCal format" URLs from Google Calendar,
// separated by new lines, spaces or commas. Keep it in a GitHub secret, not in this file.
const urls = (process.env.ICAL_URLS || "")
  .split(/[\s,]+/)
  .map((u) => u.trim().replace(/^webcal:/i, "https:"))
  .filter(Boolean);

if (urls.length === 0) {
  console.error("ICAL_URLS is not set");
  process.exit(1);
}

// Start and end of today in Eastern time (workflow sets TZ)
const dayStart = new Date();
dayStart.setHours(0, 0, 0, 0);
const dayEnd = new Date(dayStart);
dayEnd.setDate(dayEnd.getDate() + 1);

const toDateOnly = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const events = [];
const seen = new Set();
let failures = 0;

function add(title, start, end, allDay, location) {
  const s = allDay ? toDateOnly(start) : start.toISOString();
  const key = `${title}|${s}`;
  if (seen.has(key)) return; // same event on two calendars
  seen.add(key);
  events.push({
    title: title || "Untitled",
    start: s,
    end: end ? (allDay ? toDateOnly(end) : end.toISOString()) : null,
    allDay,
    location: location || null,
  });
}

for (const url of urls) {
  try {
    const data = await ical.async.fromURL(url);
    for (const item of Object.values(data)) {
      if (item.type !== "VEVENT" || !item.start) continue;
      if (item.status === "CANCELLED") continue;

      const allDay = item.datetype === "date";
      const title = typeof item.summary === "object" ? item.summary?.val : item.summary;
      const location = typeof item.location === "object" ? item.location?.val : item.location;

      // expandRecurringEvent returns one entry per occurrence (or the single event) overlapping the range
      const instances = ical.expandRecurringEvent(item, {
        from: dayStart,
        to: dayEnd,
        includeOverrides: true,
        excludeExdates: true,
        expandOngoing: true,
      });

      for (const inst of instances) {
        const s = inst.start;
        const e = inst.end || item.end;
        if (!s) continue;
        // All-day events: DTEND is exclusive, so compare against the day boundaries directly
        if (allDay) {
          if (s >= dayEnd || (e && e <= dayStart)) continue;
        } else if (s >= dayEnd || (e ? e <= dayStart : s < dayStart)) {
          continue;
        }
        add(title, s, e, allDay, location);
      }
    }
  } catch (err) {
    failures++;
    // Do not print the URL: it is a secret
    console.error(`A calendar URL failed: ${err.message}`);
  }
}

// Nothing worked: fail the step so the previous good events.json is not replaced by an empty one
if (failures === urls.length) {
  console.error("All calendar URLs failed");
  process.exit(1);
}

events.sort((a, b) => new Date(a.start) - new Date(b.start));

fs.mkdirSync("desk_widget", { recursive: true });
fs.writeFileSync(
  "desk_widget/events.json",
  JSON.stringify({ generatedAt: new Date().toISOString(), events }, null, 2)
);
console.log(`Wrote ${events.length} events from ${urls.length - failures} of ${urls.length} calendars`);
