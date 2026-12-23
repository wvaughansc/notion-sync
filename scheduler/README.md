# Monthly worship scheduler

Read-only helper for Greer Adult Worship. It reads Planning Center, applies the rules in
`monthly-worship-scheduling.md`, and writes a proposal. It never writes to Planning Center.

- Page: `https://wvaughansc.github.io/notion-sync/schedule.html` (password: `greer-worship`)
- Workflow: `.github/workflows/worship-schedule.yml` (Actions → Worship schedule → Run workflow)
- Data written for the page: `desk_widget/schedule.json`

## Workflow inputs

- `month` — `YYYY-MM`. Leave blank for next month. The scheduled run on the 20th plans next month.
- `availability_file` — optional path in the repo to a Planning Center Monthly Scheduling Prep
  Report (PDF, CSV, TXT or JSON). Leave blank to use `scheduler/availability.pdf` /
  `.csv` / `.txt` / `.json` if one is committed.

## Availability sources

1. Planning Center Services API blockouts: `GET /people/{id}/blockouts`. Recurring blockouts are
   expanded from their `repeat_*` fields because the `blockout_dates` endpoint is not readable with
   this token. Unavailable is treated as confirmed.
2. Other-service assignments: `GET /people/{id}/schedules?filter=future`, with plan times fetched
   to tell an actual time conflict from a same-day non-overlapping commitment. Scott Lundin's
   "Cabin" assignment is ignored.
3. Optional prep report (PDF/CSV/TXT/JSON) for confirmed/unconfirmed blockouts and assignments.
   The page can also upload a CSV or JSON file and re-check or rebuild the proposal live.

## Prep report CSV format (tolerant)

The parser looks for name, date, type/kind, status, position, service/team and reason/note
columns. Sections named `BLOCKOUTS` and `ASSIGNMENTS` are recognized. Example:

```csv
name,type,date,status,position,service_type,reason
Max Borden,blockout,2027-02-14,confirmed,,,,new baby
Jenn Davis,assignment,2027-02-07,unconfirmed,Vocals,Special Events,evening event
```

Dates may be `YYYY-MM-DD`, `M/D/YYYY`, or `Mon D, YYYY`. A JSON file can use:

```json
{
  "blockouts": [{"person": "Max Borden", "date": "2027-02-14", "status": "confirmed", "reason": "new baby"}],
  "assignments": [{"person": "Jenn Davis", "date": "2027-02-07", "status": "unconfirmed", "position": "Vocals", "serviceType": "Special Events"}]
}
```
