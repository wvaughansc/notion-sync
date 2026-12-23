// Builds desk_widget/schedule.json from scheduler/pco-data.json plus an optional
// Planning Center Monthly Scheduling Prep Report (PDF, CSV, TXT or JSON).
import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { buildOutput, parseAvailabilityInput, parseMonth } from "../desk_widget/scheduler-rules.js";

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

function findAvailabilityFile() {
  const explicit = argValue("--availability", process.env.AVAILABILITY_FILE || "").trim();
  if (explicit) return explicit;
  for (const candidate of [
    "scheduler/availability.pdf",
    "scheduler/availability.csv",
    "scheduler/availability.txt",
    "scheduler/availability.json",
  ]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return "";
}

let availability = { blockouts: [], assignments: [], warnings: [], source: null };
const availFile = findAvailabilityFile();
if (availFile) {
  try {
    if (!fs.existsSync(availFile)) throw new Error(`File not found: ${availFile}`);
    const ext = path.extname(availFile).toLowerCase();
    let parsed;
    if (ext === ".pdf") {
      const run = spawnSync("pdftotext", ["-layout", availFile, "-"], { encoding: "utf8", maxBuffer: 30 * 1024 * 1024 });
      if (run.error || run.status !== 0) {
        const why = run.error ? run.error.message : (run.stderr || "").slice(0, 200);
        parsed = { blockouts: [], assignments: [], warnings: [`Could not read PDF ${availFile}: ${why}. Install poppler-utils (pdftotext).`], source: "prep report (PDF)" };
      } else {
        parsed = parseAvailabilityInput(run.stdout || "", month, "text");
        parsed.source = "prep report (PDF)";
      }
    } else if (ext === ".json") {
      parsed = parseAvailabilityInput(fs.readFileSync(availFile, "utf8"), month, "json");
      parsed.source = "prep report (JSON)";
    } else if (ext === ".csv") {
      parsed = parseAvailabilityInput(fs.readFileSync(availFile, "utf8"), month, "csv");
      parsed.source = "prep report (CSV)";
    } else {
      parsed = parseAvailabilityInput(fs.readFileSync(availFile, "utf8"), month, "text");
      parsed.source = "prep report (text)";
    }
    availability = parsed;
    console.log(`Availability file ${availFile}: ${availability.blockouts.length} blockouts, ${availability.assignments.length} assignments, ${availability.warnings.length} warnings`);
    for (const w of availability.warnings.slice(0, 8)) console.log(`  warning: ${w}`);
  } catch (err) {
    console.warn(`Availability file ${availFile} could not be used: ${err.message}`);
    availability.warnings = [`Availability file ${availFile} could not be used: ${err.message}`];
  }
} else {
  console.log("No prep report file supplied; using Planning Center blockouts and commitments only.");
}

const output = buildOutput(data, availability, { month });
output.sourceFile = availFile || null;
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
