import { Client } from "@notionhq/client";

const notion = new Client({ auth: process.env.NOTION_TOKEN });

// Database IDs from environment
const CALENDAR_DB_ID = process.env.CALENDAR_DB_ID;
const TASKS_DB_ID = process.env.TASKS_DB_ID;
const SERVICES_EVENTS_DB_ID = process.env.SERVICES_EVENTS_DB_ID;
const PROJECTS_DB_ID = process.env.PROJECTS_DB_ID;
const HOUSE_PROJECTS_DB_ID = process.env.HOUSE_PROJECTS_DB_ID;
const BRIEF_PAGE_ID = process.env.BRIEF_PAGE_ID;

// Weather API (Open-Meteo - no API key needed)
const WEATHER_LAT = 34.9004; // Taylors, SC
const WEATHER_LNG = -82.3382;

// Debug: log environment variables
console.log("Environment check:");
console.log("CALENDAR_DB_ID:", CALENDAR_DB_ID ? "✓" : "undefined");
console.log("TASKS_DB_ID:", TASKS_DB_ID ? "✓" : "undefined");
console.log("SERVICES_EVENTS_DB_ID:", SERVICES_EVENTS_DB_ID ? "✓" : "undefined");
console.log("PROJECTS_DB_ID:", PROJECTS_DB_ID ? "✓" : "undefined");
console.log("HOUSE_PROJECTS_DB_ID:", HOUSE_PROJECTS_DB_ID ? "✓" : "undefined");
console.log("BRIEF_PAGE_ID:", BRIEF_PAGE_ID ? "✓" : "undefined");

/**
 * Fetch weather data for the coming week
 */
async function fetchWeather(weekStart, weekEnd) {
  try {
    const startDate = weekStart.toISOString().split("T")[0];
    const endDate = weekEnd.toISOString().split("T")[0];

    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${WEATHER_LAT}&longitude=${WEATHER_LNG}&start_date=${startDate}&end_date=${endDate}&daily=weather_code,temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=America/Chicago`;

    const response = await fetch(url);
    const data = await response.json();

    if (!data.daily) {
      console.warn("No weather data returned");
      return {};
    }

    // Map weather codes to descriptions
    const weatherCodes = {
      0: "Clear",
      1: "Mostly Clear",
      2: "Partly Cloudy",
      3: "Overcast",
      45: "Foggy",
      48: "Foggy",
      51: "Light Drizzle",
      53: "Moderate Drizzle",
      55: "Heavy Drizzle",
      61: "Light Rain",
      63: "Moderate Rain",
      65: "Heavy Rain",
      71: "Light Snow",
      73: "Moderate Snow",
      75: "Heavy Snow",
      80: "Light Showers",
      81: "Moderate Showers",
      82: "Heavy Showers",
      85: "Light Snow Showers",
      86: "Heavy Snow Showers",
      95: "Thunderstorm",
      96: "Thunderstorm w/ Hail",
      99: "Thunderstorm w/ Hail",
    };

    const weatherByDate = {};
    data.daily.time.forEach((date, index) => {
      weatherByDate[date] = {
        high: data.daily.temperature_2m_max[index],
        low: data.daily.temperature_2m_min[index],
        description: weatherCodes[data.daily.weather_code[index]] || "Unknown",
      };
    });

    return weatherByDate;
  } catch (error) {
    console.error("Failed to fetch weather:", error.message);
    return {};
  }
}

/**
 * Get the date range for the coming week (Monday - Sunday)
 * If today is Monday, use today as start. Otherwise, use next Monday.
 */
function getWeekRange() {
  const today = new Date();
  const dayOfWeek = today.getDay();

  let weekStart = new Date(today);
  
  if (dayOfWeek === 0) {
    // Today is Sunday, next Monday
    weekStart.setDate(today.getDate() + 1);
  } else if (dayOfWeek > 1) {
    // Tuesday-Sunday, calculate next Monday
    weekStart.setDate(today.getDate() + (8 - dayOfWeek));
  }
  // If Monday (dayOfWeek === 1), use today as-is

  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 6); // Sunday

  return { weekStart, weekEnd };
}

/**
 * Query a Notion database for items with a date in the given range
 * @param {string} databaseId - The Notion database ID
 * @param {string} dateProperty - The property name to filter by (e.g., "Date", "Due Date")
 * @param {Date} startDate - Start of range
 * @param {Date} endDate - End of range
 * @returns {Promise<Array>} Array of Notion records
 */
async function queryDatabaseByDateRange(
  databaseId,
  dateProperty,
  startDate,
  endDate
) {
  const results = [];
  let hasMore = true;
  let startCursor = undefined;

  while (hasMore) {
    const response = await notion.databases.query({
      database_id: databaseId,
      filter: {
        and: [
          {
            property: dateProperty,
            date: {
              on_or_after: startDate.toISOString().split("T")[0],
            },
          },
          {
            property: dateProperty,
            date: {
              on_or_before: endDate.toISOString().split("T")[0],
            },
          },
        ],
      },
      start_cursor: startCursor,
    });

    console.log(
      `Query returned ${response.results.length} results (has_more: ${response.has_more})`
    );
    results.push(...response.results);
    hasMore = response.has_more;
    startCursor = response.next_cursor;
  }

  return results;
}

/**
 * Extract the date from a Notion date property
 */
function extractDate(dateValue) {
  if (!dateValue || !dateValue.date) return null;
  return new Date(dateValue.date.start);
}

/**
 * Extract time string from a Notion date property (if it has a time component)
 */
function extractTime(dateValue) {
  if (!dateValue || !dateValue.date || !dateValue.date.start) return null;
  
  const start = dateValue.date.start;
  // If it contains 'T', it has a time component
  if (start.includes("T")) {
    const timePart = start.split("T")[1];
    // Extract HH:MM from HH:MM:SS or HH:MM
    return timePart.substring(0, 5);
  }
  return null;
}

/**
 * Convert 24h time to 12h format
 */
function formatTime(timeStr) {
  if (!timeStr) return null;
  const [hours, minutes] = timeStr.split(":").map(Number);
  const period = hours >= 12 ? "PM" : "AM";
  const displayHours = hours % 12 || 12;
  return `${displayHours}:${String(minutes).padStart(2, "0")} ${period}`;
}

/**
 * Get a readable title from a Notion page
 */
function getPageTitle(page) {
  const props = page.properties;

  // Try common title properties in order
  for (const key of ["Name", "Title", "Task", "Tasks"]) {
    if (props[key] && props[key].title && props[key].title.length > 0) {
      return props[key].title.map((t) => t.plain_text).join("");
    }
  }

  // Fallback to first rich_text property found
  for (const key in props) {
    if (
      props[key].type === "rich_text" &&
      props[key].rich_text &&
      props[key].rich_text.length > 0
    ) {
      return props[key].rich_text.map((t) => t.plain_text).join("");
    }
  }

  return "Untitled";
}

/**
 * Check if a task is completed
 */
function isTaskCompleted(page) {
  const props = page.properties;

  // Check for common status properties
  for (const key of ["Status", "Done", "Completed"]) {
    if (props[key]) {
      const prop = props[key];
      if (prop.type === "status") {
        return prop.status?.name === "Done";
      } else if (prop.type === "checkbox") {
        return prop.checkbox === true;
      }
    }
  }

  return false;
}

/**
 * Organize items by day of week, with time for sorting
 */
function organizeByDay(items, dateProperty, filterCompleted = false) {
  const dayMap = {
    0: { name: "Sunday", items: [] },
    1: { name: "Monday", items: [] },
    2: { name: "Tuesday", items: [] },
    3: { name: "Wednesday", items: [] },
    4: { name: "Thursday", items: [] },
    5: { name: "Friday", items: [] },
    6: { name: "Saturday", items: [] },
  };

  items.forEach((item) => {
    // Skip completed tasks if filtering
    if (filterCompleted && isTaskCompleted(item)) {
      return;
    }

    const dateValue = item.properties[dateProperty];
    const date = extractDate(dateValue);
    const time = extractTime(dateValue);

    if (date) {
      const dayIndex = date.getDay();
      dayMap[dayIndex].items.push({
        title: getPageTitle(item),
        date,
        time,
        formattedTime: time ? formatTime(time) : null,
        url: item.url,
      });
    }
  });

  // Sort items within each day by time (nulls go to end)
  Object.values(dayMap).forEach((day) => {
    day.items.sort((a, b) => {
      if (!a.time && !b.time) return 0;
      if (!a.time) return 1;
      if (!b.time) return -1;
      return a.time.localeCompare(b.time);
    });
  });

  return dayMap;
}

/**
 * Build Notion blocks for the weekly brief
 */
function buildBriefBlocks(allItems, weekStart, weekEnd, houseProjectsByDay, projectItems, houseProjectItems, weatherByDate) {
  const blocks = [];

  // Header
  const weekEndDate = new Date(weekStart);
  weekEndDate.setDate(weekStart.getDate() + 6);
  const dateRange = `${weekStart.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })} – ${weekEndDate.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;

  blocks.push({
    object: "block",
    type: "heading_1",
    heading_1: {
      rich_text: [
        {
          type: "text",
          text: {
            content: `Weekly Brief: ${dateRange}`,
          },
        },
      ],
    },
  });

  blocks.push({
    object: "block",
    type: "divider",
    divider: {},
  });

  // Iterate through each day and build sections
  const dayOfWeek = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  const dayIndex = weekStart.getDay();

  for (let i = 0; i < 7; i++) {
    const dayDate = new Date(weekStart);
    dayDate.setDate(weekStart.getDate() + i);
    const dayName = dayOfWeek[(dayIndex + i) % 7];
    const dateKey = dayDate.toISOString().split("T")[0];
    const weather = weatherByDate[dateKey];

    // Collect all items for this day
    const dayItems = [];

    for (const [source, organized] of Object.entries(allItems)) {
      const dateIndex = dayDate.getDay();
      if (organized[dateIndex] && organized[dateIndex].items.length > 0) {
        dayItems.push({
          source,
          items: organized[dateIndex].items,
        });
      }
    }

    // Only add day section if there are items
    if (dayItems.length > 0) {
      // Day heading with date and weather
      let dayHeadingText = `${dayName}, ${dayDate.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      })}`;

      if (weather) {
        dayHeadingText += ` • ${weather.high}°F / ${weather.low}°F • ${weather.description}`;
      }

      blocks.push({
        object: "block",
        type: "heading_2",
        heading_2: {
          rich_text: [
            {
              type: "text",
              text: {
                content: dayHeadingText,
              },
            },
          ],
        },
      });

      // Items for this day, grouped by source
      dayItems.forEach(({ source, items }) => {
        // Source subheading
        blocks.push({
          object: "block",
          type: "heading_3",
          heading_3: {
            rich_text: [
              {
                type: "text",
                text: {
                  content: source,
                },
              },
            ],
          },
        });

        // List items
        items.forEach((item) => {
          let displayText = item.title;
          if (item.formattedTime) {
            displayText += ` • ${item.formattedTime}`;
          }

          blocks.push({
            object: "block",
            type: "bulleted_list_item",
            bulleted_list_item: {
              rich_text: [
                {
                  type: "text",
                  text: {
                    content: displayText,
                    link: item.url ? { url: item.url } : null,
                  },
                },
              ],
            },
          });
        });
      });

      blocks.push({
        object: "block",
        type: "divider",
        divider: {},
      });
    }
  }

  // House Projects section (separate from day-by-day)
  const houseProjectsWithDates = Object.values(houseProjectsByDay)
    .flatMap((day) => day.items)
    .filter((item) => item && item.title);

  if (houseProjectsWithDates.length > 0) {
    blocks.push({
      object: "block",
      type: "divider",
      divider: {},
    });

    blocks.push({
      object: "block",
      type: "heading_2",
      heading_2: {
        rich_text: [
          {
            type: "text",
            text: {
              content: "House Projects",
            },
          },
        ],
      },
    });

    houseProjectsWithDates.forEach((item) => {
      blocks.push({
        object: "block",
        type: "bulleted_list_item",
        bulleted_list_item: {
          rich_text: [
            {
              type: "text",
              text: {
                content: `${item.title} (${item.date.toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })})`,
                link: item.url ? { url: item.url } : null,
              },
            },
          ],
        },
      });
    });
  }

  // Unplanned items section
  const undatedProjects = projectItems.filter(
    (item) => !item.properties["Date"]?.date
  );
  const undatedHouseProjects = houseProjectItems.filter(
    (item) => !item.properties["Planned Date"]?.date
  );

  console.log(`Undated projects: ${undatedProjects.length}`);
  console.log(`Undated house projects: ${undatedHouseProjects.length}`);

  // Planned items (with dates outside the current week)
  const plannedProjects = projectItems.filter(
    (item) => {
      const date = extractDate(item.properties["Date"]);
      const today = new Date();
      const oneMonthOut = new Date(today);
      oneMonthOut.setDate(today.getDate() + 30);
      return date && date >= today && date <= oneMonthOut && (date < weekStart || date > weekEnd);
    }
  );

  const plannedHouseProjects = houseProjectItems.filter(
    (item) => {
      const date = extractDate(item.properties["Planned Date"]);
      const today = new Date();
      const twoWeeksOut = new Date(today);
      twoWeeksOut.setDate(today.getDate() + 14);
      return date && date >= today && date <= twoWeeksOut && (date < weekStart || date > weekEnd);
    }
  );

  // Planned House Projects section
  if (plannedHouseProjects.length > 0) {
    blocks.push({
      object: "block",
      type: "divider",
      divider: {},
    });

    blocks.push({
      object: "block",
      type: "heading_2",
      heading_2: {
        rich_text: [
          {
            type: "text",
            text: {
              content: "Planned House Projects",
            },
          },
        ],
      },
    });

    plannedHouseProjects.forEach((item) => {
      const date = extractDate(item.properties["Planned Date"]);
      blocks.push({
        object: "block",
        type: "bulleted_list_item",
        bulleted_list_item: {
          rich_text: [
            {
              type: "text",
              text: {
                content: `${getPageTitle(item)} (${date.toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })})`,
                link: item.url ? { url: item.url } : null,
              },
            },
          ],
        },
      });
    });
  }

  // Planned Projects section
  if (plannedProjects.length > 0) {
    blocks.push({
      object: "block",
      type: "divider",
      divider: {},
    });

    blocks.push({
      object: "block",
      type: "heading_2",
      heading_2: {
        rich_text: [
          {
            type: "text",
            text: {
              content: "Planned Projects",
            },
          },
        ],
      },
    });

    plannedProjects.forEach((item) => {
      const date = extractDate(item.properties["Date"]);
      blocks.push({
        object: "block",
        type: "bulleted_list_item",
        bulleted_list_item: {
          rich_text: [
            {
              type: "text",
              text: {
                content: `${getPageTitle(item)} (${date.toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })})`,
                link: item.url ? { url: item.url } : null,
              },
            },
          ],
        },
      });
    });
  }

  // Unplanned House Projects section
  if (undatedHouseProjects.length > 0) {
    blocks.push({
      object: "block",
      type: "divider",
      divider: {},
    });

    blocks.push({
      object: "block",
      type: "heading_2",
      heading_2: {
        rich_text: [
          {
            type: "text",
            text: {
              content: "Unplanned House Projects",
            },
          },
        ],
      },
    });

    undatedHouseProjects.forEach((item) => {
      blocks.push({
        object: "block",
        type: "bulleted_list_item",
        bulleted_list_item: {
          rich_text: [
            {
              type: "text",
              text: {
                content: getPageTitle(item),
                link: item.url ? { url: item.url } : null,
              },
            },
          ],
        },
      });
    });
  }

  // Unplanned Projects section
  if (undatedProjects.length > 0) {
    blocks.push({
      object: "block",
      type: "divider",
      divider: {},
    });

    blocks.push({
      object: "block",
      type: "heading_2",
      heading_2: {
        rich_text: [
          {
            type: "text",
            text: {
              content: "Unplanned Projects",
            },
          },
        ],
      },
    });

    undatedProjects.forEach((item) => {
      blocks.push({
        object: "block",
        type: "bulleted_list_item",
        bulleted_list_item: {
          rich_text: [
            {
              type: "text",
              text: {
                content: getPageTitle(item),
                link: item.url ? { url: item.url } : null,
              },
            },
          ],
        },
      });
    });
  }

  return blocks;
}

/**
 * Clear all blocks from a page
 */
async function clearPageBlocks(pageId) {
  // Notion returns at most 100 children per read, so page through them. Without
  // this, a brief of more than 100 blocks would leave its oldest blocks behind.
  let cursor = undefined;
  do {
    const blocks = await notion.blocks.children.list({
      block_id: pageId,
      page_size: 100,
      start_cursor: cursor,
    });

    for (const block of blocks.results) {
      try {
        await notion.blocks.delete({ block_id: block.id });
      } catch (error) {
        console.error(`Failed to delete block ${block.id}:`, error.message);
      }
    }

    cursor = blocks.has_more ? blocks.next_cursor : undefined;
  } while (cursor);
}

/**
 * Append blocks to a page
 */
async function appendBlocksToPage(pageId, blocks) {
  // Notion API has a limit of 100 blocks per request, so batch them
  const batchSize = 100;

  for (let i = 0; i < blocks.length; i += batchSize) {
    const batch = blocks.slice(i, i + batchSize);
    await notion.blocks.children.append({
      block_id: pageId,
      children: batch,
    });
  }
}

/**
 * Main function
 */
async function buildWeeklyBrief() {
  console.log("Starting weekly brief generation...");

    const { weekStart, weekEnd } = getWeekRange();
    console.log(
      `Week range: ${weekStart.toDateString()} - ${weekEnd.toDateString()}`
    );

    // Fetch weather data
    console.log("Fetching weather data...");
    const weatherByDate = await fetchWeather(weekStart, weekEnd);

    // Format for logging
    const formatLocalDate = (date) => {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const day = String(date.getDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    };
    console.log(
      `Querying for dates: ${formatLocalDate(weekStart)} to ${formatLocalDate(weekEnd)}`
    );

    // Calculate extended ranges
    const today = new Date();
    const twoWeeksOut = new Date(today);
    twoWeeksOut.setDate(today.getDate() + 14);
    const oneMonthOut = new Date(today);
    oneMonthOut.setDate(today.getDate() + 30);

    // Declare variables before try block so they're in scope for buildBriefBlocks
    let calendarItems = [];
    let taskItems = [];
    let servicesItems = [];
    let projectItems = [];
    let houseProjectItems = [];

  try {
    // Query all databases
    console.log("Querying databases...");

    // Query Calendar DB
    try {
      calendarItems = await queryDatabaseByDateRange(
        CALENDAR_DB_ID,
        "Date",
        weekStart,
        weekEnd
      );
      console.log(`Found ${calendarItems.length} calendar items`);
    } catch (error) {
      console.error("Failed to query Calendar DB:", error.message);
    }

    // Query Tasks DB
    try {
      taskItems = await queryDatabaseByDateRange(
        TASKS_DB_ID,
        "Due Date",
        weekStart,
        weekEnd
      );
      console.log(`Found ${taskItems.length} task items`);
      // Debug: show first 3 tasks and their dates
      if (taskItems.length > 0) {
        console.log("Sample tasks:");
        taskItems.slice(0, 3).forEach((item) => {
          const title = getPageTitle(item);
          const dueDate = item.properties["Due Date"]?.date?.start || "no date";
          console.log(`  - ${title}: ${dueDate}`);
        });
      }
    } catch (error) {
      console.error("Failed to query Tasks DB:", error.message);
    }

    // Query Services/Events DB
    try {
      servicesItems = await queryDatabaseByDateRange(
        SERVICES_EVENTS_DB_ID,
        "Date",
        weekStart,
        weekEnd
      );
      console.log(`Found ${servicesItems.length} services/events items`);
    } catch (error) {
      console.error("Failed to query Services/Events DB:", error.message);
    }

    // Query House Projects DB (all items, not just with dates)
    try {
      const allHouseProjects = await notion.databases.query({
        database_id: HOUSE_PROJECTS_DB_ID,
      });
      houseProjectItems = allHouseProjects.results;
      console.log(`Found ${houseProjectItems.length} total house project items`);
    } catch (error) {
      console.error("Failed to query House Projects DB:", error.message);
    }

    // Query Projects DB (all items, not just with dates)
    try {
      console.log(`Attempting to query Projects DB: ${PROJECTS_DB_ID}`);
      const allProjects = await notion.databases.query({
        database_id: PROJECTS_DB_ID,
      });
      projectItems = allProjects.results;
      console.log(`Found ${projectItems.length} total project items`);
    } catch (error) {
      console.error("Failed to query Projects DB:", error.message);
      console.error("Projects DB ID:", PROJECTS_DB_ID);
      console.error("Full error:", error);
    }

    // Organize by day (excluding house projects - they get their own section)
    console.log("Organizing by day...");
    
    // Filter projects with dates in the week range for day-by-day view
    const datedProjects = projectItems.filter(
      (item) => {
        const date = extractDate(item.properties["Date"]);
        return date && date >= weekStart && date <= weekEnd;
      }
    );
    
    const datedHouseProjects = houseProjectItems.filter(
      (item) => {
        const date = extractDate(item.properties["Planned Date"]);
        return date && date >= weekStart && date <= weekEnd;
      }
    );
    
    const allItems = {
      Calendar: organizeByDay(calendarItems, "Date", false),
      Tasks: organizeByDay(taskItems, "Due Date", true),
      Services: organizeByDay(servicesItems, "Date", false),
      Projects: organizeByDay(datedProjects, "Date", false),
    };

    // Organize dated house projects separately (by date, with dates only)
    const houseProjectsByDay = organizeByDay(
      datedHouseProjects.filter((item) => item.properties["Planned Date"]?.date),
      "Planned Date",
      false
    );

    // Build blocks
    console.log("Building brief blocks...");
    const blocks = buildBriefBlocks(allItems, weekStart, weekEnd, houseProjectsByDay, projectItems, houseProjectItems, weatherByDate);

    // Update page
    console.log("Clearing existing blocks...");
    await clearPageBlocks(BRIEF_PAGE_ID);

    console.log("Appending new blocks...");
    await appendBlocksToPage(BRIEF_PAGE_ID, blocks);

    console.log("Weekly brief generated successfully!");
  } catch (error) {
    console.error("Error building weekly brief:", error);
    throw error;
  }
}

// Run it
buildWeeklyBrief();
