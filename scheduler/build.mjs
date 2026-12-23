// Builds desk_widget/schedule.json from scheduler/pco-data.json.
import fs from "fs";
import path from "path";
import { buildOutput, parseMonth } from "../desk_widget/scheduler-rules.js";

function argValue(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const DATA_FILE = argValue("--data", "scheduler/pco-data.json");
const OUT_FILE = argValue("--out", "desk_widget/schedule.json");
const MONTH_OVERRIDE = argValue("--month", "");

const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
const month = MONTH_OVERRIDE || data.month;
parseMonth(month);
data.month = month;

const output = buildOutput(data, { blockouts: [], assignments: [], warnings: [], source: null }, { month });
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(output, null, 2));

console.log(`Wrote ${OUT_FILE} for ${output.monthLabel}`);
console.log(`Summary: ${output.summary.critical} critical, ${output.summary.attention} attention, ${output.summary.notes} notes`);
for (const v of output.violations.filter((x) => x.severity !== "note")) {
  console.log(`  [${v.severity}] ${v.category}: ${v.message}`);
}
const sun = output.sundays;
console.log("Proposed schedule:");
for (const pos of ["Bass Guitar", "Drums", "Electric Guitar", "Keys", "Strings", "Vocals", "Worship Leader", "Host"]) {
  console.log(`  ${pos}: ${sun.map((d) => (output.schedule[d] && output.schedule[d][pos] ? output.schedule[d][pos].join(" & ") : "—")).join(" | ")}`);
}
console.log("Workload:");
for (const w of output.workload) {
  console.log(`  ${w.person}: prev ${w.previous} -> proposed ${w.proposed} (${w.positions})`);
}
