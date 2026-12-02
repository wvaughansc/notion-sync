import { Client } from "@notionhq/client";
import fs from "fs";

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const DB_ID = process.env.TASKS_DB_ID;
const DUE_PROP = process.env.TASKS_DUE_PROP || "Due Date";
const DONE_PROP = process.env.TASKS_DONE_PROP || "Status";

// Today's date in Eastern time, as YYYY-MM-DD
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());

function isDone(page) {
  const p = page.properties[DONE_PROP];
  if (!p) return false;
  if (p.type === "checkbox") return p.checkbox === true;
  if (p.type === "status") return p.status?.name === "Done";
  if (p.type === "select") return p.select?.name === "Done";
  return false;
}

async function fetchAll() {
  const results = [];
  let cursor;
  do {
    const res = await notion.databases.query({
      database_id: DB_ID,
      start_cursor: cursor,
      filter: { property: DUE_PROP, date: { on_or_before: today } },
    });
    results.push(...res.results);
    cursor = res.has_more ? res.next_cursor : undefined;
  } while (cursor);
  return results;
}

const pages = await fetchAll();
const open = pages.filter((p) => !isDone(p));

const overdue = open.filter((p) => {
  const due = p.properties[DUE_PROP]?.date?.start;
  return due && due.slice(0, 10) < today;
}).length;

fs.mkdirSync("desk_widget", { recursive: true });
fs.writeFileSync(
  "desk_widget/tasks.json",
  JSON.stringify({ generatedAt: new Date().toISOString(), remaining: open.length, overdue }, null, 2)
);
console.log(`Remaining: ${open.length}, overdue: ${overdue}`);

