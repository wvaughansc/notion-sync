import { Client } from "@notionhq/client";
import { pathToFileURL } from "node:url";

const notion = new Client({
  auth: process.env.NOTION_TOKEN,
});

const TASKS_DB_ID = process.env.TASKS_DB_ID;

// Everything here is scheduled in Eastern time: GitHub's cron runs in UTC,
// but the dates and times must be the ones on the dashboard.
const TIME_ZONE = process.env.TASKS_TIME_ZONE || "America/New_York";

/** YYYY-MM-DD for an instant, in the dashboard's time zone */
export function dateInZone(date, timeZone = TIME_ZONE) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** 0=Sunday .. 6=Saturday for an instant, in the dashboard's time zone */
export function dayInZone(date, timeZone = TIME_ZONE) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(date);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name);
}

/** Day of the month for an instant, in the dashboard's time zone */
export function dayOfMonthInZone(date, timeZone = TIME_ZONE) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone, day: "numeric" }).format(date));
}

/** Month number for an instant, in the dashboard's time zone */
export function monthInZone(date, timeZone = TIME_ZONE) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone, month: "numeric" }).format(date));
}

/** UTC offset in effect for an instant ("-05:00"), so EST and EDT are both right */
export function offsetInZone(date, timeZone = TIME_ZONE) {
  const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(date)
    .find((p) => p.type === "timeZoneName");
  const name = part ? part.value : "GMT";
  return name === "GMT" ? "+00:00" : name.replace("GMT", "");
}

/** "2026-12-06T08:00:00-05:00", or a date-only "2026-12-06", for a local time */
export function dueAt(etDate, time, timeZone = TIME_ZONE) {
  if (!time) return etDate;
  const [y, m, d] = etDate.split("-").map(Number);
  // Noon UTC is safely inside the same local day, so it gives that day's offset
  const offset = offsetInZone(new Date(Date.UTC(y, m - 1, d, 12)), timeZone);
  return `${etDate}T${time}:00${offset}`;
}

const now = new Date();
const todayDate = dateInZone(now);
const dayOfWeek = dayInZone(now); // 0=Sun, 1=Mon, 2=Tue...
const dayOfMonth = dayOfMonthInZone(now);

const tasksToCreate = [];

/**

* Add a task to today's queue
  */
  function addTask({
  taskName,
  area,
  priority,
  status = "Not Done",
  time = null,
  icon = "📌",
  }) {
  const dueDate = dueAt(todayDate, time);

tasksToCreate.push({
taskName,
area,
priority,
status,
dueDate,
icon,
});
}

/*                                                                         |
| -------------------------------------------------------------------------- |
| DAILY TASKS                                                                |
| -------------------------------------------------------------------------- |
| */                                                                         

addTask({
taskName: "Feed Dogs",
area: "Personal",
priority: "High",
time: "08:00",
icon: "🐕",
});

/*                                                                         |
| -------------------------------------------------------------------------- |
| WEEKDAY TASKS                                                              |
| -------------------------------------------------------------------------- |
| */                                                                         
/*
if (dayOfWeek >= 1 && dayOfWeek <= 5) {
addTask({
taskName: "Water Grass",
area: "Personal",
priority: "Medium",
time: "08:00",
icon: "💦",
});
}
*/

/*                                                                         |
| -------------------------------------------------------------------------- |
| MONDAY TASKS                                                               |
| -------------------------------------------------------------------------- |
| */                                                                         

if (dayOfWeek === 1) {
addTask({
taskName: "Timesheet",
area: "QA",
priority: "High",
time: "09:00",
icon: "🕑",
});

addTask({
taskName: "Trash Pickup",
area: "Personal",
priority: "Medium",
time: "21:00",
icon: "🗑️",
});
}

/*                                                                         |
| -------------------------------------------------------------------------- |
| THURSDAY TASKS                                                             |
| -------------------------------------------------------------------------- |
| */                                                                         

if (dayOfWeek === 4) {
addTask({
taskName: "Split Songs",
area: "Grace",
priority: "High",
time: "14:00",
icon: "🎤",
});
}

/*                                                                         |
| -------------------------------------------------------------------------- |
| FRIDAY TASKS                                                               |
| -------------------------------------------------------------------------- |
| */                                                                         

if (dayOfWeek === 5) {
addTask({
taskName: "Update PCO Notes",
area: "Grace",
priority: "Medium",
time: "14:00",
icon: "📝",
});
}

/*                                                                         |
| -------------------------------------------------------------------------- |
| MONTHLY TASKS                                                              |
| -------------------------------------------------------------------------- |
| */                                                                         

if (dayOfMonth === 15) {
addTask({
taskName: "Send Blockout Email",
area: "Grace",
priority: "High",
icon: "📨",
});
}

if (dayOfMonth === 16) {
addTask({
taskName: "Greer Schedule",
area: "Grace",
priority: "High",
icon: "🗓️",
});
}

/*                                                                         |
| -------------------------------------------------------------------------- |
| QUARTERLY TASKS                                                            |
| -------------------------------------------------------------------------- |
|                                                                            |
| January 1                                                                  |
| April 1                                                                    |
| July 1                                                                     |
| October 1                                                                  |
|                                                                            |
| */                                                                         

if (
dayOfMonth === 1 &&
[1, 4, 7, 10].includes(monthInZone(now))
) {
addTask({
taskName: "Change Air Filters",
area: "Personal",
priority: "Medium",
icon: '',
});
}

/*                                                                         |
| -------------------------------------------------------------------------- |
| CREATE TASKS                                                               |
| -------------------------------------------------------------------------- |
| */                                                                         

function titleOf(page) {
  const prop = Object.values(page.properties || {}).find((p) => p.type === "title");
  return prop ? prop.title.map((t) => t.plain_text).join("").trim() : "";
}

// The same task can already exist when the second (repair) run of the day fires,
// or when an earlier run created it. Never create a duplicate.
async function taskExists(taskName, dueDate) {
  try {
    const day = dueDate.slice(0, 10);
    const res = await notion.databases.query({
      database_id: TASKS_DB_ID,
      filter: {
        and: [
          { property: "Due Date", date: { on_or_after: day } },
          { property: "Due Date", date: { on_or_before: day } },
        ],
      },
    });
    const wanted = taskName.trim().toLowerCase();
    return res.results.some((page) => titleOf(page).toLowerCase() === wanted);
  } catch (error) {
    // A bad property or filter should not stop the other tasks
    console.error(`Could not check for an existing ${taskName}:`, error.message);
    return false;
  }
}

export async function createTask(task) {
  console.log(`Attempting to create task with data:`, JSON.stringify(task, null, 2));
  try {
    if (await taskExists(task.taskName, task.dueDate)) {
      console.log(`↷ Already there: ${task.taskName}`);
      return false;
    }
    const properties = {
      Tasks: {
        title: [
          {
            text: {
              content: task.taskName,
            },
          },
        ],
      },
      Status: {
        status: {
          name: task.status,
        },
      },
      Priority: {
        select: {
          name: task.priority,
        },
      },
      Area: {
        select: {
          name: task.area,
        },
      },
      "Due Date": {
        date: {
          start: task.dueDate,
        },
      },
    };

    const page = {
      parent: {
        database_id: TASKS_DB_ID,
      },
      properties: properties,
    };
    // Notion rejects an empty emoji, so only send an icon when there is one
    if (task.icon) page.icon = { type: "emoji", emoji: task.icon };

    await notion.pages.create(page);
    console.log(`✅ Created: ${task.taskName}`);
    await new Promise(resolve => setTimeout(resolve, 2000));
    return true;
  } catch (error) {
    console.error(`❌ Failed to create ${task.taskName}:`, error.message);
    return false;
  }
}

async function run() {
  console.log(`Creating ${tasksToCreate.length} recurring task(s) for ${todayDate}...`);

  let created = 0;
  let skipped = 0;

  for (const task of tasksToCreate) {
    if (await createTask(task)) {
      created++;
    } else {
      skipped++;
    }
  }

  console.log(`Done: ${created} created, ${skipped} skipped.`);
}

// Tests import the helpers above; only a direct `node recurring-tasks.js` syncs.
const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  run().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
