import { google } from "googleapis";
import fs from "fs";

const raw = JSON.parse(process.env.GOOGLE_CALENDAR_CREDS);
const accounts = Array.isArray(raw) ? raw : [raw];

// Start and end of today in Eastern time (workflow sets TZ)
const dayStart = new Date();
dayStart.setHours(0, 0, 0, 0);
const dayEnd = new Date(dayStart);
dayEnd.setDate(dayEnd.getDate() + 1);

const events = [];

for (const creds of accounts) {
  const auth = new google.auth.OAuth2(
    creds.client_id,
    creds.client_secret,
    creds.redirect_uris?.[0] || "urn:ietf:wg:oauth:2.0:oob"
  );
  auth.setCredentials({ refresh_token: creds.refresh_token });
  const calendar = google.calendar({ version: "v3", auth });

  const list = await calendar.calendarList.list();
  for (const cal of list.data.items || []) {
    const res = await calendar.events.list({
      calendarId: cal.id,
      timeMin: dayStart.toISOString(),
      timeMax: dayEnd.toISOString(),
      singleEvents: true,
      orderBy: "startTime",
    });
    for (const e of res.data.items || []) {
      if (e.status === "cancelled") continue;
      const allDay = !e.start.dateTime;
      events.push({
        title: e.summary || "Untitled",
        start: e.start.dateTime || e.start.date,
        end: e.end?.dateTime || e.end?.date || null,
        allDay,
        location: e.location || null,
        calendar: cal.summary || null,
      });
    }
  }
}

events.sort((a, b) => new Date(a.start) - new Date(b.start));

fs.mkdirSync("desk_widget", { recursive: true });
fs.writeFileSync(
  "desk_widget/events.json",
  JSON.stringify({ generatedAt: new Date().toISOString(), events }, null, 2)
);
console.log(`Wrote ${events.length} events`);
