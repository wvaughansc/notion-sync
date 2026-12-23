# Monthly worship scheduler

Read-only helper for Greer Adult Worship. It reads Planning Center, applies the rules in
`monthly-worship-scheduling.md`, and writes a proposal. It never writes to Planning Center.

- Page: `https://wvaughansc.github.io/notion-sync/schedule.html` (password: `greer-worship`)
- Workflow: `.github/workflows/worship-schedule.yml` (Actions → Worship schedule → Run workflow)
- Data written for the page: `desk_widget/schedule.json`

## Workflow inputs

- `month` — `YYYY-MM`. Leave blank for next month. The scheduled run on the 20th plans next month.

## Data sources (Planning Center Services API, read-only)

1. Greer plans: previous month (actual workload), target month (existing entries and service times),
   and the first Sunday of next month (back-to-back check across the month boundary).
2. Blockouts: `GET /people/{id}/blockouts`. Recurring blockouts are expanded from their `repeat_*`
   fields because the `blockout_dates` endpoint is not readable with this token. API blockouts are
   treated as confirmed unavailability.
3. Other-service assignments: `GET /people/{id}/schedules?filter=future`, with plan times fetched
   to tell an actual time conflict from a same-day non-overlapping commitment. Scott Lundin's
   "Cabin" assignment is ignored.

No prep report is needed; the prep report only repeats data these endpoints already return.
