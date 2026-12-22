import { Client } from "@notionhq/client";
import fs from "fs";

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const DB_ID = process.env.TASKS_DB_ID;
const DUE_PROP = process.env.TASKS_DUE_PROP || "Due Date";
const DONE_PROP = process.env.TASKS_DONE_PROP || "Status";
const PRIORITY_PROP = process.env.TASKS_PRIORITY_PROP || "Priority";
const TITLE_PROP = process.env.TASKS_TITLE_PROP || ""; // optional: the title column is auto-detected when unset
const MAX_TASKS = Number(process.env.TASKS_MAX || 14); // how many rows the widget shows

// Today's date in Eastern time, as YYYY-MM-DD
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());

// Anything not listed sorts below low priority
const PRIORITY_RANK = {
  p0: 0, p1: 0, urgent: 0,
  p2: 1, high: 1,
  p3: 2, medium: 2, normal: 2,
  p4: 3, low: 3,
};

const DONE_NAMES = new Set(["done", "complete", "completed"]);

function isDone(page) {
  const p = page.properties[DONE_PROP];
  if (!p) return false;
  if (p.type === "checkbox") return p.checkbox === true;
  if (p.type === "status") return DONE_NAMES.has((p.status?.name || "").trim().toLowerCase());
  if (p.type === "select") return DONE_NAMES.has((p.select?.name || "").trim().toLowerCase());
  return false;
}

function plain(richText) {
  return (richText || []).map((t) => t.plain_text).join("").trim();
}

function titleOf(page) {
  const named = TITLE_PROP ? page.properties[TITLE_PROP] : null;
  const prop = named || Object.values(page.properties).find((p) => p.type === "title");
  return (prop?.title && plain(prop.title)) || "Untitled";
}

function priorityOf(page) {
  const p = page.properties[PRIORITY_PROP];
  if (!p) return null;
  if (p.type === "select") return p.select?.name || null;
  if (p.type === "status") return p.status?.name || null;
  if (p.type === "rich_text") return plain(p.rich_text) || null;
  return null;
}

function dueOf(page) {
  return page.properties[DUE_PROP]?.date?.start?.slice(0, 10) || null;
}

function rank(priority) {
  const key = (priority || "").toLowerCase().trim();
  return key in PRIORITY_RANK ? PRIORITY_RANK[key] : 4;
}

async function fetchAll() {
  const results = [];
  let cursor;
  do {
    const res = await notion.databases.query({
      database_id: DB_ID,
      start_cursor: cursor,
    });
    results.push(...res.results);
    cursor = res.has_more ? res.next_cursor : undefined;
  } while (cursor);
  return results;
}

const pages = await fetchAll();
// Notion compares a date filter in UTC, so a task due later today (say 7 PM Eastern)
// is past the UTC end of today and the filter drops it. Keep today's tasks by matching
// the date part of each due date in Eastern time instead. Tasks with no due date stay out.
const open = pages.filter((p) => {
  if (isDone(p)) return false;
  const due = dueOf(p);
  return Boolean(due && due <= today);
});

// Overdue first, then by priority, then alphabetically — the widget renders this order
const items = open
  .map((p) => {
    const due = dueOf(p);
    return {
      id: p.id, // the widget writes back to this page
      title: titleOf(p),
      priority: priorityOf(p),
      overdue: Boolean(due && due < today),
      due,
    };
  })
  .sort((a, b) => {
    if (a.due !== b.due) {
      if (!a.due) return 1;
      if (!b.due) return -1;
      return a.due < b.due ? -1 : 1;
    }
    if (rank(a.priority) !== rank(b.priority)) return rank(a.priority) - rank(b.priority);
    return a.title.localeCompare(b.title);
  });

const overdue = items.filter((t) => t.overdue).length;
const listed = items.slice(0, MAX_TASKS).map((t) => ({
  id: t.id,
  title: t.title,
  priority: t.priority,
  overdue: t.overdue,
}));

fs.mkdirSync("desk_widget", { recursive: true });
fs.writeFileSync(
  "desk_widget/tasks.json",
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      remaining: items.length,
      overdue,
      tasks: listed,
    },
    null,
    2
  )
);
console.log(`Remaining: ${items.length}, overdue: ${overdue}, listed: ${listed.length}`);
