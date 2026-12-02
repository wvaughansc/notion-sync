import { google } from "googleapis";
import fs from "fs";

// GOOGLE_CALENDAR_CREDS: one JSON object, or an array of them for several Google accounts:
// { "client_id": "...", "client_secret": "...", "refresh_token": "..." }
const rawEnv = process.env.GOOGLE_CALENDAR_CREDS;
if (!rawEnv) {
  console.error("GOOGLE_CALENDAR_CREDS is not set");
  process.exit(1);
}
const raw = JSON.parse(rawEnv);
const accounts = Array.isArray(raw) ? raw : [raw];

// Start and end of today in Eastern time (workflow sets TZ)
const dayStart = new Date();
dayStart.setHours(0, 0, 0, 0);
const dayEnd = new Date(dayStart);
dayEnd.setDate(dayEnd.getDate() + 1);

const events = [];
const seen = new Set();
let failures = 0;

for (const creds of accounts) {
  try {
    const auth = new google.auth.OAuth2(creds.client_id, creds.client_secret);
    auth.setCredentials({ refresh_token: creds.refresh_token });
    const calendar = google.calendar({ version: "v3", auth });

    const list = await calendar.calendarList.list();
    for (const cal of list.data.items || []) {
      try {
        const res = await calendar.events.list({
          calendarId: cal.id,
          timeMin: dayStart.toISOString(),
          timeMax: dayEnd.toISOString(),
          singleEvents: true,
          orderBy: "startTime",
        });
        for (const e of res.data.items || []) {
          if (e.status === "cancelled" || !e.start) continue;
          const me = (e.attendees || []).find((a) => a.self);
          if (me && me.responseStatus === "declined") continue;

          const start = e.start.dateTime || e.start.date;
          const key = `${e.summary}|${start}`;
          if (seen.has(key)) continue; // same event visible from two calendars/accounts
          seen.add(key);

          events.push({
            title: e.summary || "Untitled",
            start,
            end: e.end?.dateTime || e.end?.date || null,
            allDay: !e.start.dateTime,
            location: e.location || null,
            calendar: cal.summary || null,
          });
        }
      } catch (err) {
        failures++;
        console.error(`Calendar "${cal.summary}" failed: ${err.message}`);
      }
    }
  } catch (err) {
    failures++;
    console.error(`Account failed: ${err.message}`);
  }
}

// Nothing worked: fail the step so the previous good events.json is not replaced by an empty one
if (failures > 0 && events.length === 0) {
  console.error("All calendar requests failed");
  process.exit(1);
}

events.sort((a, b) => new Date(a.start) - new Date(b.start));

fs.mkdirSync("desk_widget", { recursive: true });
fs.writeFileSync(
  "desk_widget/events.json",
  JSON.stringify({ generatedAt: new Date().toISOString(), events }, null, 2)
);
console.log(`Wrote ${events.length} events`);
