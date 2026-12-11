import { Client } from "@notionhq/client";
import { pathToFileURL } from "node:url";

// Runs from .github/workflows/task-action.yml when the dashboard is tapped.
// The browser never talks to Notion: it only dispatches the workflow.
const notion = new Client({ auth: process.env.NOTION_TOKEN });

const TASKS_DB_ID = process.env.TASKS_DB_ID;
const DONE_PROP = process.env.TASKS_DONE_PROP || "Status";
const DUE_PROP = process.env.TASKS_DUE_PROP || "Due Date";
const DONE_VALUE = process.env.TASKS_DONE_VALUE || "Done";
const OPEN_VALUE = process.env.TASKS_OPEN_VALUE || "Not Done";
// Must match the time zone of the desk widget and the recurring tasks
const TIME_ZONE = process.env.TASKS_TIME_ZONE || "America/New_York";

const ACTION = (process.env.TASK_ACTION || "").trim().toLowerCase();
const PAGE_ID = (process.env.TASK_PAGE_ID || "").trim();
const ACTIONS = ["complete", "reopen", "snooze"];

function fail(message) {
  console.error(message);
  process.exit(1);
}

const sameId = (value) => String(value || "").replace(/-/g, "").toLowerCase();

function dateInZone(date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function offsetInZone(date) {
  const part = new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, timeZoneName: "longOffset" })
    .formatToParts(date)
    .find((p) => p.type === "timeZoneName");
  const name = part ? part.value : "GMT";
  return name === "GMT" ? "+00:00" : name.replace("GMT", "");
}

/** Push a due date one Eastern day later, but never earlier than tomorrow */
export function snoozedStart(start) {
  const today = dateInZone(new Date());
  const day = start && start.slice(0, 10) > today ? start.slice(0, 10) : today;
  const [y, m, d] = day.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  if (!start || start.indexOf("T") === -1) return next; // date-only due dates
  // Recurring tasks store Eastern wall-clock time, so "08:00:00" carries over as-is
  const time = start.slice(11, 19);
  const [ny, nm, nd] = next.split("-").map(Number);
  const offset = offsetInZone(new Date(Date.UTC(ny, nm - 1, nd, 12)));
  return `${next}T${time}${offset}`;
}

async function main() {
  if (!TASKS_DB_ID) fail("TASKS_DB_ID is not set");
  if (ACTIONS.indexOf(ACTION) === -1) fail(`TASK_ACTION must be one of ${ACTIONS.join(", ")}`);
  if (!PAGE_ID) fail("TASK_PAGE_ID is not set");
  // A Notion page id is hex and dashes only. Reject anything else before the read.
  if (!/^[0-9a-fA-F-]{32,36}$/.test(PAGE_ID)) fail("TASK_PAGE_ID is not a Notion page id");

  const page = await notion.pages.retrieve({ page_id: PAGE_ID });

  // Only touch pages in the Tasks database, never an arbitrary Notion page
  if (sameId(page.parent && page.parent.database_id) !== sameId(TASKS_DB_ID)) {
    fail("That page is not in the Tasks database");
  }

  const properties = page.properties || {};
  let update;

  if (ACTION === "snooze") {
    const due = properties[DUE_PROP];
    if (!due || due.type !== "date") fail(`${DUE_PROP} is not a date property`);
    const start = due.date && due.date.start;
    if (!start) fail("That task has no due date to snooze");
    update = { [DUE_PROP]: { date: { start: snoozedStart(start) } } };
  } else {
    const status = properties[DONE_PROP];
    const value = ACTION === "complete" ? DONE_VALUE : OPEN_VALUE;
    if (!status) fail(`${DONE_PROP} is missing from the Tasks database`);
    if (status.type === "status") {
      update = { [DONE_PROP]: { status: { name: value } } };
    } else if (status.type === "select") {
      update = { [DONE_PROP]: { select: { name: value } } };
    } else if (status.type === "checkbox") {
      update = { [DONE_PROP]: { checkbox: ACTION === "complete" } };
    } else {
      fail(`${DONE_PROP} is not a status, select or checkbox property`);
    }
  }

  await notion.pages.update({ page_id: PAGE_ID, properties: update });
  console.log(`${ACTION}: ${PAGE_ID}`);
}

// Tests import snoozedStart above; only a direct `node task-action.mjs` writes.
const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}
