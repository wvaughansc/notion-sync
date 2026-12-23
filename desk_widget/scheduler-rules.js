// Shared scheduling rules, proposal builder and rule checker for Grace Church
// Greer Adult Worship. Runs in Node (GitHub Action) and in the browser (schedule.html).
// This file never calls Planning Center; it only works on data handed to it.

export const POSITIONS = [
  'Bass Guitar',
  'Drums',
  'Electric Guitar',
  'Keys',
  'Strings',
  'Vocals',
  'Worship Leader',
  'Host',
];

export const REQUIRED_POSITIONS = ['Worship Leader', 'Host', 'Vocals', 'Drums', 'Bass Guitar', 'Keys'];
export const OPTIONAL_POSITIONS = ['Electric Guitar', 'Strings'];

export const ROSTER = {
  'Bass Guitar': ['Tony White', 'Scott Lundin', 'Garrett DuBose', 'Camden Cunningham'],
  'Drums': ['Chris Davis', 'Brandon Barrieau', 'Tyler King', 'Keegan Davis'],
  'Electric Guitar': ['Garrett DuBose', 'Tyler Poythress'],
  'Keys': ['Laura Lynn King', 'Adam Satterfield', 'Francies Snoap', 'Rachel Asire', 'Max Borden'],
  'Strings': ['Brittany Saunders'],
  'Vocals': ['Catherine Peaden', 'Hannah Williams', 'Heather Nichols', 'Jenn Davis', 'Lindsey Sunde', 'Shelby Rice'],
  'Worship Leader': ['Will Vaughan', 'Max Borden'],
  'Host': ['Todd Singletary'],
};

export const ALL_PEOPLE = (() => {
  const out = [];
  for (const position of POSITIONS) {
    for (const name of ROSTER[position]) {
      if (!out.includes(name)) out.push(name);
    }
  }
  return out;
})();

const CONSECUTIVE_EXEMPT = new Set(['Will Vaughan', 'Todd Singletary']);
const HOST = 'Todd Singletary';
const DEFAULT_LEADER = 'Will Vaughan';
const ALTERNATE_LEADER = 'Max Borden';

// Planning Center spells one name differently from the roster.
const NAME_ALIASES = {
  'fran snoap': 'Francies Snoap',
  'francis snoap': 'Francies Snoap',
  'francies snoap': 'Francies Snoap',
};

export function canonicalName(name) {
  const raw = String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();
  for (const p of ALL_PEOPLE) if (p.toLowerCase() === lower) return p;
  if (NAME_ALIASES[lower]) return NAME_ALIASES[lower];
  const parts = raw.split(' ');
  if (parts.length >= 2) {
    const last = parts[parts.length - 1].toLowerCase();
    const first = parts.slice(0, -1).join(' ').toLowerCase();
    for (const p of ALL_PEOPLE) {
      const pp = p.toLowerCase().split(' ');
      const pLast = pp[pp.length - 1];
      const pFirst = pp.slice(0, -1).join(' ');
      if (pLast !== last) continue;
      if (pFirst === first) return p;
      if ((pFirst.startsWith(first) && first.length >= 3) || (first.startsWith(pFirst) && pFirst.length >= 3)) return p;
    }
  }
  return raw;
}

export function isShadowPosition(position) {
  return /shadow/i.test(String(position || ''));
}

export function isDeclined(status) {
  const s = String(status || '').trim().toUpperCase();
  return s === 'D' || s.startsWith('DECLIN');
}

export function statusWord(status) {
  const s = String(status || '').trim().toUpperCase();
  if (s === 'C' || s.startsWith('CONFIRM')) return 'confirmed';
  if (s === 'U' || s.startsWith('UNCONFIRM') || s.startsWith('PEND')) return 'unconfirmed';
  if (s === 'D' || s.startsWith('DECLIN')) return 'declined';
  return '';
}

// ---------- Dates ----------

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function parseMonth(month) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!m) throw new Error('Month must be in YYYY-MM format');
  let mm = Number(m[2]);
  if (mm < 1 || mm > 12) throw new Error('Month must be in YYYY-MM format');
  return { year: Number(m[1]), month: mm };
}

export function monthLabel(month) {
  const { year, month: mm } = parseMonth(month);
  return new Date(Date.UTC(year, mm - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function sundaysOfMonth(month) {
  const { year, month: mm } = parseMonth(month);
  const out = [];
  const total = daysInMonth(year, mm);
  for (let d = 1; d <= total; d++) {
    if (new Date(Date.UTC(year, mm - 1, d)).getUTCDay() === 0) out.push(`${month}-${pad2(d)}`);
  }
  return out;
}

export function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function diffDays(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

export function prevMonth(month) {
  const { year, month: mm } = parseMonth(month);
  const d = new Date(Date.UTC(year, mm - 2, 1));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
}

export function nextMonth(month) {
  const { year, month: mm } = parseMonth(month);
  const d = new Date(Date.UTC(year, mm, 1));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
}

export function lastSundayOfMonth(month) {
  const list = sundaysOfMonth(month);
  return list.length ? list[list.length - 1] : null;
}

export function firstSundayOfMonth(month) {
  const list = sundaysOfMonth(month);
  return list.length ? list[0] : null;
}

export function shortDate(date) {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const md = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return { weekday: wd + '.', monthDay: md, header: `${wd}. ${md}`, full: `${wd}, ${md}, ${y}` };
}

const TZ = 'America/New_York';

function tzOffsetMinutes(utcMs, timeZone) {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = dtf.formatToParts(new Date(utcMs));
    const name = (parts.find((p) => p.type === 'timeZoneName') || {}).value || 'GMT';
    if (/^GMT$/i.test(name) || /^UTC$/i.test(name)) return 0;
    const m = /(?:GMT|UTC)([+-])(\d{1,2})(?::(\d{2}))?/i.exec(name);
    if (!m) return 0;
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0));
  } catch (e) {
    return timeZone === TZ ? -300 : 0;
  }
}

export function localDate(iso, timeZone = TZ) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return dtf.format(new Date(ms));
}

export function localTime(iso, timeZone = TZ) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleTimeString('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function localMidnightMs(date, timeZone = TZ) {
  const guess = Date.parse(date + 'T00:00:00Z');
  const off = tzOffsetMinutes(guess, timeZone);
  let ms = guess - off * 60000;
  const off2 = tzOffsetMinutes(ms, timeZone);
  ms = guess - off2 * 60000;
  return ms;
}

export function dayWindow(date, timeZone = TZ) {
  const start = localMidnightMs(date, timeZone);
  const end = localMidnightMs(addDays(date, 1), timeZone);
  return { start, end };
}

// ---------- Blockouts ----------

function blockoutList(rawList) {
  return (rawList || []).map((b) => ({
    start: b.start || b.starts_at || b.startsAt,
    end: b.end || b.ends_at || b.endsAt || b.start || b.starts_at || b.startsAt,
    reason: b.reason || b.description || '',
    description: b.description || '',
    repeat_frequency: b.repeat_frequency || b.repeatFrequency || 'no_repeat',
    repeat_interval: b.repeat_interval || b.repeatInterval,
    repeat_period: b.repeat_period || b.repeatPeriod,
    repeat_until: b.repeat_until || b.repeatUntil,
    confirmed: b.confirmed !== false,
  }));
}

// Turn blockout records (including recurring ones) into concrete occurrences in
// a date range. The Planning Center blockout_dates endpoint is not readable with
// the current token, so repeats are expanded from the repeat_* fields instead.
export function expandBlockouts(rawList, rangeStart, rangeEnd) {
  const out = [];
  const rs = Date.parse(rangeStart + 'T00:00:00Z') - 86400000;
  const re = Date.parse(addDays(rangeEnd, 1) + 'T00:00:00Z') + 86400000;
  for (const b of blockoutList(rawList)) {
    const startMs = Date.parse(b.start);
    const endMs = Date.parse(b.end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
    const dur = Math.max(0, endMs - startMs);
    const freq = String(b.repeat_frequency || 'no_repeat').toLowerCase();
    const interval = parseInt(b.repeat_interval, 10);
    const period = String(b.repeat_period || '').toLowerCase();
    const untilMs = b.repeat_until ? Date.parse(b.repeat_until) : NaN;
    const recurring =
      freq && freq !== 'no_repeat' && freq !== 'none' && Number.isFinite(interval) && interval > 0;
    const push = (s, e) => {
      if (e >= rs && s < re) {
        out.push({
          startMs: s,
          endMs: e,
          start: new Date(s).toISOString(),
          end: new Date(e).toISOString(),
          reason: b.reason || '',
          description: b.description || '',
          confirmed: b.confirmed,
        });
      }
    };
    if (!recurring) {
      push(startMs, endMs);
      continue;
    }
    let unit = period;
    if (!unit) {
      if (freq.includes('week')) unit = 'week';
      else if (freq.includes('day')) unit = 'day';
      else if (freq.includes('month')) unit = 'month';
      else if (freq.includes('year')) unit = 'year';
    }
    if (!unit) {
      push(startMs, endMs);
      continue;
    }
    let cur = startMs;
    for (let guard = 0; guard < 1500 && cur < re; guard++) {
      if (Number.isFinite(untilMs) && cur > untilMs) break;
      push(cur, cur + dur);
      const d = new Date(cur);
      if (unit.startsWith('day')) d.setUTCDate(d.getUTCDate() + interval);
      else if (unit.startsWith('week')) d.setUTCDate(d.getUTCDate() + 7 * interval);
      else if (unit.startsWith('month')) d.setUTCMonth(d.getUTCMonth() + interval);
      else if (unit.startsWith('year')) d.setUTCFullYear(d.getUTCFullYear() + interval);
      else break;
      const next = d.getTime();
      if (!(next > cur)) break;
      cur = next;
    }
  }
  return out;
}

function blockoutCoversDate(occ, date) {
  const w = dayWindow(date);
  return occ.startMs < w.end && occ.endMs > w.start;
}

// ---------- Availability prep report (CSV / text / JSON) ----------

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

export function parseDateText(text, monthHint) {
  const s = String(text || '').trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${y}-${pad2(Number(m[1]))}-${pad2(Number(m[2]))}`;
  }
  const iso = Date.parse(s);
  if (Number.isFinite(iso) && /[a-z]/i.test(s)) {
    const d = new Date(iso);
    const mm = d.getUTCMonth() + 1;
    const dd = d.getUTCDate();
    let y = d.getUTCFullYear();
    if (y < 2000) {
      const hint = monthHint ? parseMonth(monthHint) : null;
      y = hint ? hint.year : new Date().getFullYear();
    }
    if (!monthHint || true) return `${y}-${pad2(mm)}-${pad2(dd)}`;
  }
  m = /^(\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (m && monthHint) return `${monthHint.slice(0, 4)}-${pad2(Number(m[1]))}-${pad2(Number(m[2]))}`;
  if (monthHint) {
    // Planning Center reports sometimes write just "Feb 7" or "February 7"
    const withYear = `${s} ${monthHint.slice(0, 4)}`;
    const d = Date.parse(withYear);
    if (Number.isFinite(d)) {
      const dt = new Date(d);
      return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
    }
  }
  return null;
}

function rowKind(text) {
  const t = String(text || '').toLowerCase();
  if (/block\s*out|blocked|unavailable|unavailability|out of town|not available/.test(t)) return 'blockout';
  if (/assignment|assigned|commitment|scheduled|serving|position/.test(t)) return 'assignment';
  return '';
}

function parseStatusText(text) {
  const t = String(text || '').toLowerCase();
  if (/unconfirmed|not confirmed|pending|no response|awaiting/.test(t)) return 'unconfirmed';
  if (/declined/.test(t)) return 'declined';
  if (/confirmed|^c$|yes/.test(t.trim())) return 'confirmed';
  return 'confirmed';
}

function findPersonInText(text, names) {
  const t = String(text || '').toLowerCase();
  let best = null;
  for (const p of ALL_PEOPLE) {
    if (t.includes(p.toLowerCase())) {
      if (!best || p.length > best.length) best = p;
    }
  }
  if (best) return best;
  for (const p of ALL_PEOPLE) {
    const last = p.toLowerCase().split(' ').slice(-1)[0];
    if (t.includes(last) && t.length < 120) {
      const first = p.toLowerCase().split(' ')[0];
      if (t.includes(first) || first.startsWith('fran')) return p;
    }
  }
  return null;
}

const POSITION_MATCHERS = [
  ['Bass Guitar', /\bbass\b/i],
  ['Drums', /\bdrums?\b/i],
  ['Electric Guitar', /\b(?:electric|elec)\b/i],
  ['Keys', /\bkeys?\b/i],
  ['Strings', /\bstrings?\b/i],
  ['Vocals', /\bvocals?\b|\bsinger\b/i],
  ['Worship Leader', /\bworship leader\b|\blead vocal|\bleader\b/i],
  ['Host', /\bhost\b/i],
];

function positionFromText(text) {
  for (const [pos, re] of POSITION_MATCHERS) if (re.test(text)) return pos;
  return '';
}

function parseAvailabilityObject(obj, monthHint) {
  const out = { blockouts: [], assignments: [], warnings: [], source: 'prep report' };
  const pushWarning = (msg) => {
    if (out.warnings.length < 40) out.warnings.push(msg);
  };
  const list = Array.isArray(obj) ? obj : Array.isArray(obj.entries) ? obj.entries : [];
  const src = Array.isArray(obj) ? { entries: obj } : obj;
  const blockouts = Array.isArray(src.blockouts) ? src.blockouts : [];
  const assignments = Array.isArray(src.assignments) ? src.assignments : [];
  for (const b of [...blockouts, ...list.filter((e) => rowKind(e.type || e.kind) === 'blockout')]) {
    const person = canonicalName(b.person || b.name || '');
    const date = parseDateText(b.date || b.start || b.starts_at, monthHint);
    if (!person || !date) continue;
    out.blockouts.push({
      person,
      date,
      status: b.status ? parseStatusText(b.status) : 'confirmed',
      reason: b.reason || b.description || b.note || '',
      start: b.start || b.starts_at || null,
      end: b.end || b.ends_at || null,
      source: 'prep report',
    });
  }
  for (const a of [...assignments, ...list.filter((e) => rowKind(e.type || e.kind) === 'assignment')]) {
    const person = canonicalName(a.person || a.name || '');
    const date = parseDateText(a.date || a.start || a.starts_at, monthHint);
    if (!person || !date) continue;
    out.assignments.push({
      person,
      date,
      status: a.status ? parseStatusText(a.status) : 'confirmed',
      position: a.position || a.role || '',
      serviceType: a.serviceType || a.service_type || a.service || a.team || '',
      reason: a.reason || a.note || '',
      startsAt: a.startsAt || a.starts_at || a.start_time || null,
      endsAt: a.endsAt || a.ends_at || a.end_time || null,
      source: 'prep report',
    });
  }
  return out;
}

function parseAvailabilityCsvText(text, monthHint) {
  const out = { blockouts: [], assignments: [], warnings: [], source: 'prep report (CSV)' };
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return out;
  const warn = (msg) => { if (out.warnings.length < 40) out.warnings.push(msg); };
  let header = null;
  let section = '';
  const headerLike = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const hasHeaderWords = headerLike.some((h) => /name|person|member|date|status|type|position/.test(h)) && headerLike.length > 1;
  if (hasHeaderWords) header = headerLike;
  const idx = (re, fallback) => {
    if (!header) return fallback;
    const i = header.findIndex((h) => re.test(h));
    return i === -1 ? fallback : i;
  };
  const iName = idx(/name|person|member/, 0);
  const iDate = idx(/date|day|when/, 1);
  const iType = idx(/type|kind|category|section|record/, 2);
  const iStatus = idx(/status|confirm/, 3);
  const iPosition = idx(/position|role/, 4);
  const iService = idx(/service|team|ministry/, 5);
  const iReason = idx(/reason|note|description|detail/, 6);
  const startRow = header ? 1 : 0;
  for (let r = startRow; r < lines.length; r++) {
    const cells = splitCsvLine(lines[r]);
    const joined = cells.join(' ');
    const lower = joined.toLowerCase();
    if (/^[\s-]*block\s*outs?[\s:-]*$/i.test(lower) || /^block\s*outs?$/i.test((cells[0] || '').trim())) {
      section = 'blockout';
      continue;
    }
    if (
      /^[\s-]*assignments?[\s:-]*$/i.test(lower) ||
      /^existing commitments?$/i.test((cells[0] || '').trim()) ||
      /^assignments?$/i.test((cells[0] || '').trim())
    ) {
      section = 'assignment';
      continue;
    }
    const rowPerson = findPersonInText(cells[iName] || '', ALL_PEOPLE);
    const date = parseDateText(cells[iDate] || '', monthHint) || parseDateText(joined, monthHint);
    if (!rowPerson || !date) {
      if (!/^[\s-]*$/.test(joined) && !/block\s*out|assignment|name|person/i.test(joined)) warn(`Skipped CSV row ${r + 1}: ${joined.slice(0, 120)}`);
      continue;
    }
    const typeText = `${cells[iType] || ''} ${cells[iReason] || ''} ${joined}`;
    let kind = rowKind(cells[iType] || '') || rowKind(cells[iReason] || '') || section;
    if (!kind) kind = positionFromText(joined) && (cells[iPosition] || iPosition < cells.length) ? 'assignment' : 'blockout';
    const status = parseStatusText(cells[iStatus] || joined);
    const position = cells[iPosition] && positionFromText(cells[iPosition]) ? positionFromText(cells[iPosition]) : positionFromText(joined);
    const serviceTypeCell = cells[iService] || '';
    const reasonCell = cells[iReason] || '';
    if (kind === 'blockout' && !/block\s*out|unavailable|blocked/i.test(typeText) && position && !/block\s*out/i.test(joined)) {
      kind = 'assignment';
    }
    if (kind === 'blockout') {
      out.blockouts.push({
        person: rowPerson,
        date,
        status,
        reason: reasonCell,
        start: cells[idx(/start/, -1)] || null,
        end: cells[idx(/end/, -1)] || null,
        source: 'prep report',
      });
    } else {
      out.assignments.push({
        person: rowPerson,
        date,
        status,
        position,
        serviceType: serviceTypeCell,
        reason: reasonCell,
        startsAt: cells[idx(/start/, -1)] || null,
        endsAt: cells[idx(/end/, -1)] || null,
        source: 'prep report',
      });
    }
  }
  return out;
}

function datesInLine(line, monthHint) {
  const dates = [];
  const reDate = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}(?:,\s*\d{4})?)\b/gi;
  let m;
  while ((m = reDate.exec(line))) {
    const d = parseDateText(m[1], monthHint);
    if (d && !dates.includes(d)) dates.push(d);
  }
  return dates;
}

function parseAvailabilityLines(text, monthHint, sourceLabel) {
  const out = { blockouts: [], assignments: [], warnings: [], source: sourceLabel };
  const warn = (msg) => { if (out.warnings.length < 40) out.warnings.push(msg); };
  const lines = String(text || '').split(/\r?\n/);
  let section = '';
  let sectionStatus = 'confirmed';
  let currentPerson = '';
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    const lower = line.toLowerCase();
    const lineDates = datesInLine(line, monthHint);
    // Section headings, e.g. "Blockouts (confirmed)" or "Assignments"
    if (line.length < 90 && !lineDates.length) {
      if (/block\s*outs?|unavailab/.test(lower)) {
        section = 'blockout';
        sectionStatus = /unconfirmed|not confirmed|pending/i.test(lower) ? 'unconfirmed' : 'confirmed';
        continue;
      }
      if (/assignments?|commitments?|already scheduled|other service/.test(lower)) {
        section = 'assignment';
        sectionStatus = /unconfirmed|not confirmed|pending/i.test(lower) ? 'unconfirmed' : 'confirmed';
        continue;
      }
    }
    const linePerson = findPersonInText(line, ALL_PEOPLE);
    if (linePerson && !lineDates.length) {
      currentPerson = linePerson;
      continue;
    }
    const person = linePerson || currentPerson;
    if (!person) continue;
    if (!lineDates.length) {
      if (section && /[a-z]/i.test(line) && line.length > 3 && !/^[\s-]+$/.test(line)) warn(`No date found on line: ${line.slice(0, 110)}`);
      continue;
    }
    const position = positionFromText(line);
    const explicitKind = rowKind(line);
    const kind = explicitKind || section || (position ? 'assignment' : 'blockout');
    const status = /unconfirmed|not confirmed|pending|no response/i.test(line)
      ? 'unconfirmed'
      : /confirmed/i.test(line)
        ? 'confirmed'
        : sectionStatus;
    for (const date of lineDates) {
      if (kind === 'blockout') {
        out.blockouts.push({ person, date, status, reason: line.slice(0, 160), source: 'prep report' });
      } else {
        out.assignments.push({
          person,
          date,
          status,
          position,
          serviceType: /special events/i.test(line) ? 'Special Events' : '',
          reason: line.slice(0, 160),
          source: 'prep report',
        });
      }
    }
  }
  return out;
}

// Accepts CSV, plain text (for pdftotext output) or a JSON availability object.
export function parseAvailabilityInput(input, monthHint, type) {
  if (input && typeof input === 'object') return parseAvailabilityObject(input, monthHint);
  const text = String(input || '');
  const trimmed = text.trim();
  if (type === 'json' || (!type && trimmed.startsWith('{'))) {
    try {
      return parseAvailabilityObject(JSON.parse(trimmed), monthHint);
    } catch (e) {
      // fall through to text parsing
    }
  }
  if (type === 'csv') return parseAvailabilityCsvText(text, monthHint);
  if (type === 'text') return parseAvailabilityLines(text, monthHint, 'prep report (PDF)');
  if (text.includes(',') && /\n/.test(text) && /name|person|date|status/i.test(text.split(/\r?\n/)[0])) {
    return parseAvailabilityCsvText(text, monthHint);
  }
  return parseAvailabilityLines(text, monthHint, 'prep report (text)');
}

// ---------- Context ----------

function emptyDayInfo() {
  return {
    confirmedBlockouts: [],
    unconfirmedBlockouts: [],
    actualConflicts: [],
    potentialConflicts: [],
    unconfirmedCommitments: [],
    otherCommitments: [],
  };
}

function planTimesOverlap(aTimes, bTimes) {
  for (const a of aTimes) {
    const as = Date.parse(a.startsAt || a.starts_at);
    const ae = Date.parse(a.endsAt || a.ends_at || a.startsAt || a.starts_at);
    if (!Number.isFinite(as) || !Number.isFinite(ae)) continue;
    for (const b of bTimes) {
      const bs = Date.parse(b.startsAt || b.starts_at || b.start || '');
      const be = Date.parse(b.endsAt || b.ends_at || b.end || b.startsAt || b.starts_at || b.start || '');
      if (!Number.isFinite(bs) || !Number.isFinite(be)) continue;
      if (as < be && ae > bs) return true;
    }
  }
  return false;
}

export function buildContext(data, availability) {
  const month = data.month;
  const prev = prevMonth(month);
  const next = nextMonth(month);
  const sundays = sundaysOfMonth(month);
  const plans = Array.isArray(data.plans) ? data.plans : [];
  const prep = availability || { blockouts: [], assignments: [], warnings: [] };

  const prevStart = `${prev}-01`;
  const prevEnd = `${prev}-${pad2(daysInMonth(parseMonth(prev).year, parseMonth(prev).month))}`;
  const targetStart = `${month}-01`;
  const targetEnd = `${month}-${pad2(daysInMonth(parseMonth(month).year, parseMonth(month).month))}`;
  const nextFirstSunday = firstSundayOfMonth(next);

  const planByDate = {};
  for (const p of plans) {
    if (!p || !p.date) continue;
    planByDate[p.date] = p;
  }

  // Previous month workload and last-Sunday boundary
  const prevWorkload = {};
  const prevPositions = {};
  for (const p of ALL_PEOPLE) {
    prevWorkload[p] = 0;
    prevPositions[p] = {};
  }
  const prevLastSunday = lastSundayOfMonth(prev);
  const prevLastSundayPeople = [];
  for (const plan of plans) {
    if (!plan.date || plan.date < prevStart || plan.date > prevEnd) continue;
    for (const m of plan.members || []) {
      if (isDeclined(m.status)) continue;
      if (isShadowPosition(m.position)) continue;
      const person = canonicalName(m.name);
      if (!ALL_PEOPLE.includes(person)) continue;
      prevWorkload[person] = (prevWorkload[person] || 0) + 1;
      const pos = m.position || 'Unknown';
      prevPositions[person][pos] = (prevPositions[person][pos] || 0) + 1;
      if (plan.date === prevLastSunday && !prevLastSundayPeople.includes(person)) prevLastSundayPeople.push(person);
    }
  }

  // Next month first Sunday boundary (already entered in Planning Center)
  const nextFirstSundayPeople = [];
  if (nextFirstSunday && planByDate[nextFirstSunday]) {
    for (const m of planByDate[nextFirstSunday].members || []) {
      if (isDeclined(m.status)) continue;
      if (isShadowPosition(m.position)) continue;
      const person = canonicalName(m.name);
      if (ALL_PEOPLE.includes(person) && !nextFirstSundayPeople.includes(person)) nextFirstSundayPeople.push(person);
    }
  }

  // Existing target-month entries in Planning Center (for reference on the page)
  const existing = {};
  for (const plan of plans) {
    if (!plan.date || plan.date < targetStart || plan.date > targetEnd) continue;
    existing[plan.date] = (plan.members || [])
      .filter((m) => !isDeclined(m.status))
      .map((m) => ({
        name: canonicalName(m.name),
        pcoName: m.pcoName || m.name,
        position: m.position || '',
        status: statusWord(m.status),
        shadow: isShadowPosition(m.position),
      }));
  }

  // Target-month assignments already in Planning Center are kept as-is. The
  // solver fills the open slots around them, so it does not create back-to-back
  // Sundays against people already on the plan.
  const existingSlots = {};
  for (const date of sundays) {
    const slots = {};
    for (const position of POSITIONS) slots[position] = [];
    for (const m of existing[date] || []) {
      if (m.shadow) continue;
      if (!POSITIONS.includes(m.position)) continue;
      if (m.name && !slots[m.position].includes(m.name)) slots[m.position].push(m.name);
    }
    existingSlots[date] = slots;
  }

  // Availability per person per target Sunday
  const availabilityMap = {};
  for (const p of ALL_PEOPLE) availabilityMap[p] = {};
  for (const date of sundays) for (const p of ALL_PEOPLE) availabilityMap[p][date] = emptyDayInfo();

  const boRangeStart = addDays(targetStart, -45);
  const boRangeEnd = addDays(targetEnd, 120);
  const sourceCounts = { planningCenterBlockouts: 0, prepBlockouts: 0, prepAssignments: 0 };
  const notes = [];

  for (const person of ALL_PEOPLE) {
    const pdata = (data.people || {})[person] || {};
    const occs = expandBlockouts(pdata.blockouts || [], boRangeStart, boRangeEnd);
    for (const occ of occs) {
      sourceCounts.planningCenterBlockouts++;
      for (const date of sundays) {
        if (!blockoutCoversDate(occ, date)) continue;
        const info = availabilityMap[person][date];
        const rec = {
          source: 'Planning Center',
          reason: occ.reason || occ.description || '',
          start: occ.start,
          end: occ.end,
        };
        if (occ.confirmed) info.confirmedBlockouts.push(rec);
        else info.unconfirmedBlockouts.push(rec);
      }
    }
  }

  // Prep report blockouts (confirmed/unconfirmed)
  for (const b of prep.blockouts || []) {
    const person = canonicalName(b.person);
    if (!ALL_PEOPLE.includes(person)) continue;
    const date = b.date;
    if (!sundays.includes(date)) continue;
    sourceCounts.prepBlockouts++;
    const info = availabilityMap[person][date];
    const rec = { source: b.source || 'prep report', reason: b.reason || '', start: b.start || null, end: b.end || null };
    if (b.status === 'unconfirmed') info.unconfirmedBlockouts.push(rec);
    else info.confirmedBlockouts.push(rec);
  }

  // Commitments in other service types: from Planning Center person schedules + prep report
  for (const person of ALL_PEOPLE) {
    const pdata = (data.people || {})[person] || {};
    const commitments = [];
    for (const c of pdata.commitments || []) {
      if (isDeclined(c.status)) continue;
      const st = String(c.serviceTypeName || c.service_type_name || '').toLowerCase();
      if (data.serviceType && c.serviceTypeId && String(c.serviceTypeId) === String(data.serviceType.id)) continue;
      if (person === 'Scott Lundin' && /cabin/i.test(`${c.teamName || ''} ${c.position || ''} ${c.serviceTypeName || ''}`)) continue;
      commitments.push({
        date: c.date || localDate(c.sortDate || c.sort_date || ''),
        status: statusWord(c.status),
        serviceTypeName: c.serviceTypeName || c.service_type_name || 'Another service',
        position: c.position || c.team_position_name || '',
        teamName: c.teamName || c.team_name || '',
        times: c.times || [],
        source: 'Planning Center',
      });
    }
    for (const a of prep.assignments || []) {
      if (canonicalName(a.person) !== person) continue;
      if (a.status === 'declined') continue;
      if (person === 'Scott Lundin' && /cabin/i.test(`${a.serviceType || ''} ${a.position || ''}`)) continue;
      if (/greer 9am & 11am/i.test(a.serviceType || '')) continue;
      sourceCounts.prepAssignments++;
      const times = [];
      if (a.startsAt && a.endsAt) times.push({ startsAt: a.startsAt, endsAt: a.endsAt });
      commitments.push({
        date: a.date,
        status: a.status === 'unconfirmed' ? 'unconfirmed' : 'confirmed',
        serviceTypeName: a.serviceType || 'Other commitment (prep report)',
        position: a.position || '',
        teamName: '',
        times,
        source: 'prep report',
      });
    }
    for (const c of commitments) {
      if (!sundays.includes(c.date)) continue;
      const info = availabilityMap[person][c.date];
      const plan = planByDate[c.date];
      const greerTimes = ((plan && plan.times) || []).filter((t) => (t.timeType || t.time_type || 'service') === 'service');
      const useGreerTimes = greerTimes.length ? greerTimes : ((plan && plan.times) || []);
      const hasCommitTimes = c.times && c.times.length && c.times.every((t) => t.startsAt || t.starts_at) && c.times.some((t) => t.endsAt || t.ends_at || t.endsAt === null);
      const concreteCommitTimes = (c.times || []).filter((t) => t.startsAt || t.starts_at);
      const overlaps = concreteCommitTimes.length ? planTimesOverlap(useGreerTimes, concreteCommitTimes) : null;
      const rec = {
        source: c.source,
        status: c.status,
        serviceTypeName: c.serviceTypeName,
        position: c.position,
        teamName: c.teamName,
        times: c.times || [],
      };
      if (overlaps === true) {
        if (c.status === 'unconfirmed') info.unconfirmedCommitments.push({ ...rec, overlaps: true });
        else info.actualConflicts.push(rec);
      } else if (overlaps === false) {
        if (c.status === 'unconfirmed') info.unconfirmedCommitments.push({ ...rec, overlaps: false });
        else info.otherCommitments.push(rec);
      } else {
        if (c.status === 'unconfirmed') info.unconfirmedCommitments.push({ ...rec, overlaps: false, noTimes: true });
        else info.potentialConflicts.push({ ...rec, noTimes: true });
      }
    }
  }

  // Max Borden's return date: the day after the latest blockout that ends in or
  // after the target month (a blockout through Feb 28 means he can lead in March).
  let maxReturnDate = null;
  const maxData = (data.people || {})['Max Borden'] || {};
  const maxOccs = expandBlockouts(maxData.blockouts || [], boRangeStart, boRangeEnd);
  let latestEnd = '';
  for (const occ of maxOccs) {
    const endDate = localDate(occ.end);
    if (endDate >= targetStart && endDate > latestEnd) latestEnd = endDate;
  }
  for (const b of prep.blockouts || []) {
    if (canonicalName(b.person) !== 'Max Borden') continue;
    if (b.status === 'declined') continue;
    if (b.date >= targetStart && b.date > latestEnd) latestEnd = b.date;
  }
  if (latestEnd) maxReturnDate = addDays(latestEnd, 1);

  // Max Borden leads in place of Will once a month, not every Sunday. Pick one
  // available Sunday (first free Sunday by default), or keep an existing Max
  // assignment if Planning Center already has one.
  let maxLeaderDate = null;
  const existingMaxWL = sundays.find((date) => (existingSlots[date]['Worship Leader'] || []).includes(ALTERNATE_LEADER));
  if (existingMaxWL) {
    maxLeaderDate = existingMaxWL;
  } else {
    const fixedMaxDates = [];
    for (const date of sundays) {
      for (const position of POSITIONS) {
        if ((existingSlots[date][position] || []).includes(ALTERNATE_LEADER)) fixedMaxDates.push(date);
      }
    }
    const candidates = [];
    for (const date of sundays) {
      if (maxReturnDate && date < maxReturnDate) continue;
      const info = availabilityMap[ALTERNATE_LEADER][date];
      if (info.confirmedBlockouts.length || info.actualConflicts.length) continue;
      const fixedWL = existingSlots[date]['Worship Leader'] || [];
      if (fixedWL.some((n) => n !== DEFAULT_LEADER)) continue;
      if (POSITIONS.some((p) => p !== 'Worship Leader' && (existingSlots[date][p] || []).includes(ALTERNATE_LEADER))) continue;
      if (date === sundays[0] && prevLastSunday && diffDays(prevLastSunday, date) === 7 && prevLastSundayPeople.includes(ALTERNATE_LEADER)) continue;
      if (date === sundays[sundays.length - 1] && nextFirstSunday && diffDays(date, nextFirstSunday) === 7 && nextFirstSundayPeople.includes(ALTERNATE_LEADER)) continue;
      if (fixedMaxDates.some((d) => Math.abs(diffDays(d, date)) === 7)) continue;
      let score = 0;
      if (info.unconfirmedBlockouts.length) score += 250;
      if ((info.unconfirmedCommitments || []).some((c) => c.overlaps)) score += 250;
      else if ((info.unconfirmedCommitments || []).length) score += 40;
      if ((info.otherCommitments || []).length) score += 60;
      if ((info.potentialConflicts || []).length) score += 120;
      candidates.push({ date, score });
    }
    candidates.sort((a, b) => a.score - b.score || a.date.localeCompare(b.date));
    if (candidates.length) maxLeaderDate = candidates[0].date;
  }

  // Tony White's every-other-week bass rotation. If he played the last Sunday of
  // the previous month, he rests on the first Sunday of this month.
  const tonyPlayedLast = prevLastSundayPeople.includes('Tony White');
  const tonyParity = tonyPlayedLast ? 1 : 0;
  const tonyExpectedDates = sundays.filter((_, i) => i % 2 === tonyParity);

  if (!planByDate[targetStart] && data.serviceType) {
    notes.push(`Planning Center has no plan yet for some Sundays in ${monthLabel(month)}; missing plan times are left blank.`);
  }

  return {
    month,
    monthLabel: monthLabel(month),
    prevMonth: prev,
    nextMonth: next,
    prevMonthLabel: monthLabel(prev),
    nextMonthLabel: monthLabel(next),
    sundays,
    prevWorkload,
    prevPositions,
    prevLastSunday,
    prevLastSundayPeople,
    nextFirstSunday,
    nextFirstSundayPeople,
    availability: availabilityMap,
    existing,
    existingSlots,
    maxReturnDate,
    maxLeaderDate,
    tonyParity,
    tonyExpectedDates,
    tonyPlayedPrevLast: tonyPlayedLast,
    sourceCounts,
    notes,
    prepWarnings: prep.warnings || [],
    prepSource: prep.source || null,
  };
}

// ---------- Solver ----------

function availFor(ctx, person, date) {
  return ((ctx.availability || {})[person] || {})[date] || emptyDayInfo();
}

function isHardBlocked(ctx, person, date) {
  const a = availFor(ctx, person, date);
  return a.confirmedBlockouts.length > 0 || a.actualConflicts.length > 0;
}

function availabilityPenalty(ctx, person, date) {
  const a = availFor(ctx, person, date);
  let pen = 0;
  if (a.confirmedBlockouts.length > 0 || a.actualConflicts.length > 0) pen += 1500;
  if (a.unconfirmedBlockouts.length > 0) pen += 250;
  if ((a.unconfirmedCommitments || []).some((c) => c.overlaps)) pen += 250;
  else if ((a.unconfirmedCommitments || []).length > 0) pen += 40;
  if ((a.otherCommitments || []).length > 0) pen += 60;
  if ((a.potentialConflicts || []).length > 0) pen += 120;
  return pen;
}

function personBasePenalty(ctx, state, date, person, position) {
  let pen = 0;
  const count = state.counts[person] || 0;
  if (count === 0) pen += 4;
  else if (count === 1) pen += 16;
  else if (count === 2) pen += 55;
  else pen += 140;
  pen += (ctx.prevWorkload[person] || 0) * 2.5;
  const exempt = CONSECUTIVE_EXEMPT.has(person);
  if (!exempt) {
    const last = state.lastServed[person];
    if (last && diffDays(last, date) === 7) pen += 100;
    const lastSunday = ctx.sundays[ctx.sundays.length - 1];
    if (
      date === lastSunday &&
      ctx.nextFirstSunday &&
      diffDays(date, ctx.nextFirstSunday) === 7 &&
      (ctx.nextFirstSundayPeople || []).includes(person)
    ) {
      pen += 100;
    }
  }
  if (position === 'Bass Guitar' && person === 'Garrett DuBose') pen += 30;
  if (position === 'Bass Guitar' && person === 'Scott Lundin') pen += 2;
  if (position === 'Drums' && person === 'Scott Lundin') pen += 20;
  if (position === 'Strings' && person === 'Brittany Saunders' && count >= 1) pen += 45;
  if (position === 'Keys' && person === ALTERNATE_LEADER && ctx.maxLeaderDate) pen += 60;
  return pen;
}

function chooseLeader(ctx, date) {
  return ctx.maxLeaderDate === date ? ALTERNATE_LEADER : DEFAULT_LEADER;
}

function candidateList(ctx, state, date, people, position, extraFilter) {
  const free = [];
  const blocked = [];
  for (const p of people) {
    if (extraFilter && !extraFilter(p)) continue;
    const base = personBasePenalty(ctx, state, date, p, position) + availabilityPenalty(ctx, p, date);
    if (isHardBlocked(ctx, p, date)) blocked.push({ name: p, penalty: base + 1500, forced: true });
    else free.push({ name: p, penalty: base, forced: false });
  }
  free.sort((a, b) => a.penalty - b.penalty || a.name.localeCompare(b.name));
  blocked.sort((a, b) => a.penalty - b.penalty || a.name.localeCompare(b.name));
  if (free.length) return free;
  return blocked;
}

function buildSundayOptions(ctx, state, date, index) {
  // Slots already filled in Planning Center for this Sunday are kept fixed.
  const ex = (ctx.existingSlots && ctx.existingSlots[date]) || {};
  const fixed = {};
  for (const position of POSITIONS) fixed[position] = (ex[position] || []).slice();
  // On Max's one leadership Sunday, replace a Will-only Planning Center entry.
  if (ctx.maxLeaderDate === date && fixed['Worship Leader'].length && fixed['Worship Leader'].every((n) => n === DEFAULT_LEADER)) {
    fixed['Worship Leader'] = [];
  }
  const fixedNames = [];
  for (const position of POSITIONS) {
    for (const name of fixed[position]) {
      if (!fixedNames.includes(name)) fixedNames.push(name);
    }
  }
  const isFixed = (p) => fixedNames.includes(p);

  let fixedPenalty = 8;
  const fixedAssignments = [];
  for (const position of POSITIONS) {
    for (const name of fixed[position]) {
      fixedPenalty += personBasePenalty(ctx, state, date, name, position) + availabilityPenalty(ctx, name, date);
      fixedAssignments.push(name);
    }
  }

  // Worship Leader (only when no one is already on the plan in that slot)
  let leaderAdd = { names: [], penalty: 0 };
  if (!fixed['Worship Leader'].length) {
    const leader = chooseLeader(ctx, date);
    leaderAdd = {
      names: [leader],
      penalty: personBasePenalty(ctx, state, date, leader, 'Worship Leader') + availabilityPenalty(ctx, leader, date),
    };
  }

  // Host
  let hostAdd = { names: [], penalty: 0 };
  if (!fixed['Host'].length) {
    hostAdd = {
      names: [HOST],
      penalty: personBasePenalty(ctx, state, date, HOST, 'Host') + availabilityPenalty(ctx, HOST, date),
    };
  }

  // Bass
  let bassOpts;
  if (fixed['Bass Guitar'].length) {
    bassOpts = [{ names: [], penalty: 0 }];
  } else {
    const rotationSunday = index % 2 === ctx.tonyParity;
    const bassSubs = ['Camden Cunningham', 'Scott Lundin', 'Garrett DuBose'].filter((p) => !isFixed(p));
    if (rotationSunday && !isFixed('Tony White') && !isHardBlocked(ctx, 'Tony White', date)) {
      bassOpts = [{ names: ['Tony White'], penalty: personBasePenalty(ctx, state, date, 'Tony White', 'Bass Guitar') + availabilityPenalty(ctx, 'Tony White', date) }];
    } else {
      bassOpts = candidateList(ctx, state, date, bassSubs, 'Bass Guitar').map((c) => ({ names: [c.name], penalty: c.penalty }));
      if (!bassOpts.length) bassOpts = [{ names: [], penalty: 2000 }];
    }
    bassOpts.sort((a, b) => a.penalty - b.penalty || a.names.join().localeCompare(b.names.join()));
    bassOpts = bassOpts.slice(0, 3);
  }

  // Drums (Keegan max once is a hard rule)
  let drumOpts;
  if (fixed['Drums'].length) {
    drumOpts = [{ names: [], penalty: 0 }];
  } else {
    drumOpts = candidateList(ctx, state, date, ROSTER['Drums'], 'Drums', (p) => {
      if (isFixed(p)) return false;
      if (p === 'Keegan Davis' && (state.counts[p] || 0) >= 1) return false;
      return true;
    })
      .slice(0, 4)
      .map((c) => ({ names: [c.name], penalty: c.penalty }));
    if (!drumOpts.length) drumOpts.push({ names: [], penalty: 2000 });
  }

  // Keys
  let keyOpts;
  if (fixed['Keys'].length) {
    keyOpts = [{ names: [], penalty: 0 }];
  } else {
    keyOpts = candidateList(ctx, state, date, ROSTER['Keys'], 'Keys', (p) => !isFixed(p) && !leaderAdd.names.includes(p) && !hostAdd.names.includes(p))
      .slice(0, 4)
      .map((c) => ({ names: [c.name], penalty: c.penalty }));
    if (!keyOpts.length) keyOpts.push({ names: [], penalty: 2000 });
  }

  // Vocals: fill up to two total, counting anyone already on the plan
  const fixedVoc = fixed['Vocals'];
  const vocalOpts = [];
  if (fixedVoc.length >= 2) {
    vocalOpts.push({ names: [], penalty: 0 });
  } else if (fixedVoc.length === 1) {
    const vocalCandidates = candidateList(ctx, state, date, ROSTER['Vocals'], 'Vocals', (p) => !isFixed(p));
    for (const c of vocalCandidates.slice(0, 4)) vocalOpts.push({ names: [c.name], penalty: c.penalty });
    if (!vocalOpts.length) vocalOpts.push({ names: [], penalty: 0 });
  } else {
    const vocalCandidates = candidateList(ctx, state, date, ROSTER['Vocals'], 'Vocals', (p) => !isFixed(p));
    if (vocalCandidates.length >= 2) {
      for (let i = 0; i < vocalCandidates.length; i++) {
        for (let j = i + 1; j < vocalCandidates.length; j++) {
          const a = vocalCandidates[i];
          const b = vocalCandidates[j];
          vocalOpts.push({ names: [a.name, b.name], penalty: a.penalty + b.penalty + 2 });
        }
      }
    } else if (vocalCandidates.length === 1) {
      vocalOpts.push({ names: [vocalCandidates[0].name], penalty: vocalCandidates[0].penalty });
    } else {
      vocalOpts.push({ names: [], penalty: 2000 });
    }
  }
  vocalOpts.sort((a, b) => a.penalty - b.penalty || a.names.join().localeCompare(b.names.join()));
  const topVocals = vocalOpts.slice(0, 6);

  // Optional: electric guitar, strings, or nothing — never both on one Sunday
  const fixedElec = fixed['Electric Guitar'];
  const fixedStr = fixed['Strings'];
  let optOpts;
  if (fixedElec.length || fixedStr.length) {
    optOpts = [{ names: [], penalty: 0, position: null }];
  } else {
    optOpts = [{ names: [], penalty: 0, position: null }];
    for (const c of candidateList(ctx, state, date, ROSTER['Electric Guitar'], 'Electric Guitar', (p) => !isFixed(p)).slice(0, 3)) {
      optOpts.push({ names: [c.name], penalty: c.penalty - 25, position: 'Electric Guitar' });
    }
    for (const c of candidateList(ctx, state, date, ROSTER['Strings'], 'Strings', (p) => !isFixed(p) && (state.counts[p] || 0) < 2).slice(0, 2)) {
      optOpts.push({ names: [c.name], penalty: c.penalty - 25, position: 'Strings' });
    }
    optOpts.sort((a, b) => a.penalty - b.penalty);
    optOpts = optOpts.slice(0, 4);
  }

  const combos = [];
  for (const bass of bassOpts) {
    for (const drums of drumOpts) {
      for (const keys of keyOpts) {
        for (const voc of topVocals) {
          for (const opt of optOpts) {
            const added = [...bass.names, ...drums.names, ...keys.names, ...voc.names, ...opt.names];
            if (new Set(added).size !== added.length) continue;
            const allAdded = [...leaderAdd.names, ...hostAdd.names, ...added];
            if (new Set(allAdded).size !== allAdded.length) continue;
            if (allAdded.some((n) => isFixed(n))) continue;
            const dayNames = [...fixedNames, ...added];
            if (dayNames.includes('Tyler King') && dayNames.includes('Laura Lynn King')) continue; // absolute
            let pen = fixedPenalty + bass.penalty + drums.penalty + keys.penalty + voc.penalty + opt.penalty;
            if (dayNames.includes('Chris Davis') && dayNames.includes('Jenn Davis')) pen += 3000; // strong restriction
            const slots = {
              'Bass Guitar': fixed['Bass Guitar'].length ? fixed['Bass Guitar'] : bass.names,
              'Drums': fixed['Drums'].length ? fixed['Drums'] : drums.names,
              'Electric Guitar': fixedElec.length ? fixedElec : opt.position === 'Electric Guitar' ? opt.names : [],
              'Keys': fixed['Keys'].length ? fixed['Keys'] : keys.names,
              'Strings': fixedStr.length ? fixedStr : opt.position === 'Strings' ? opt.names : [],
              'Vocals': [...fixedVoc, ...voc.names],
              'Worship Leader': fixed['Worship Leader'].length ? fixed['Worship Leader'] : leaderAdd.names,
              'Host': fixed['Host'].length ? fixed['Host'] : hostAdd.names,
            };
            const people = [...fixedAssignments, ...leaderAdd.names, ...hostAdd.names, ...added];
            combos.push({ slots, people, penalty: pen });
          }
        }
      }
    }
  }
  if (!combos.length) {
    // No combination can respect every absolute rule; leave the clashing slots
    // empty and let the checker flag the unfilled required positions.
    combos.push({
      slots: {
        'Bass Guitar': fixed['Bass Guitar'],
        'Drums': fixed['Drums'],
        'Electric Guitar': fixedElec,
        'Keys': fixed['Keys'],
        'Strings': fixedStr,
        'Vocals': fixedVoc,
        'Worship Leader': fixed['Worship Leader'].length ? fixed['Worship Leader'] : leaderAdd.names,
        'Host': fixed['Host'].length ? fixed['Host'] : hostAdd.names,
      },
      people: [...fixedAssignments, ...leaderAdd.names, ...hostAdd.names],
      penalty: 9000,
    });
  }
  combos.sort((a, b) => a.penalty - b.penalty);
  // Keep alternatives for every drummer, not just the cheapest one this week.
  // Otherwise a scarce drummer like Keegan Davis is always spent on the first
  // Sunday and a later consecutive assignment cannot be avoided.
  const chosen = [];
  const seenCombo = new Set();
  const addCombo = (c) => {
    if (seenCombo.has(c)) return;
    seenCombo.add(c);
    chosen.push(c);
  };
  const perDrummer = new Map();
  for (const c of combos) {
    const key = (c.slots.Drums && c.slots.Drums[0]) || 'none';
    const count = perDrummer.get(key) || 0;
    if (count >= 8) continue;
    perDrummer.set(key, count + 1);
    addCombo(c);
  }
  for (const c of combos) {
    if (chosen.length >= 52) break;
    addCombo(c);
  }
  chosen.sort((a, b) => a.penalty - b.penalty);
  return chosen;
}

export function solveSchedule(ctx) {
  const sundays = ctx.sundays || [];
  if (!sundays.length) return { schedule: {}, penalty: 0 };
  const initialLast = {};
  if (ctx.prevLastSunday) {
    for (const p of ctx.prevLastSundayPeople || []) initialLast[p] = ctx.prevLastSunday;
  }
  let states = [{ counts: {}, lastServed: { ...initialLast }, penalty: 0, schedule: {} }];
  for (let i = 0; i < sundays.length; i++) {
    const date = sundays[i];
    const next = [];
    for (const st of states) {
      const options = buildSundayOptions(ctx, st, date, i);
      for (const opt of options) {
        if (!Number.isFinite(opt.penalty)) continue;
        const counts = { ...st.counts };
        const lastServed = { ...st.lastServed };
        for (const p of opt.people) {
          counts[p] = (counts[p] || 0) + 1;
          lastServed[p] = date;
        }
        next.push({
          counts,
          lastServed,
          penalty: st.penalty + opt.penalty,
          schedule: { ...st.schedule, [date]: opt.slots },
        });
      }
    }
    next.sort((a, b) => a.penalty - b.penalty);
    const seen = new Set();
    const kept = [];
    for (const s of next) {
      const sig = JSON.stringify([s.counts, s.lastServed]);
      if (seen.has(sig)) continue;
      seen.add(sig);
      kept.push(s);
      if (kept.length >= 140) break;
    }
    states = kept.length ? kept : states;
  }
  states.sort((a, b) => a.penalty - b.penalty);
  const best = states[0];
  return { schedule: best ? best.schedule : {}, penalty: best ? best.penalty : 0 };
}

// ---------- Checker ----------

function slotNames(slots, position) {
  const list = slots && Array.isArray(slots[position]) ? slots[position] : [];
  return list.map((n) => canonicalName(n)).filter(Boolean);
}

function commitTimeText(c) {
  const times = (c && c.times) || [];
  let start = null;
  let end = null;
  for (const t of times) {
    const s = Date.parse(t.startsAt || t.starts_at || '');
    const e = Date.parse(t.endsAt || t.ends_at || t.startsAt || t.starts_at || '');
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
    if (start === null || s < start) start = s;
    if (end === null || e > end) end = e;
  }
  if (start === null) return '';
  const sText = localTime(new Date(start).toISOString());
  const eText = end !== null ? localTime(new Date(end).toISOString()) : '';
  return ` (${sText}${eText ? '–' + eText : ''})`;
}

export function checkSchedule(schedule, ctx) {
  const sundays = ctx.sundays || [];
  const violations = [];
  const add = (severity, category, message, extra) => {
    violations.push({ severity, category, message, ...(extra || {}) });
  };
  const totals = {};
  const positionsByPerson = {};
  for (const p of ALL_PEOPLE) {
    totals[p] = 0;
    positionsByPerson[p] = {};
  }
  const scheduledDates = {};

  for (const date of sundays) {
    const slots = schedule[date] || {};
    const dayPeople = new Map();
    for (const position of POSITIONS) {
      const names = slotNames(slots, position);
      names.forEach((n, idx) => {
        if (!dayPeople.has(n)) dayPeople.set(n, []);
        dayPeople.get(n).push(position);
        if (ALL_PEOPLE.includes(n)) {
          // Count each slot separately so two vocal slots for one person count twice.
          totals[n]++;
          positionsByPerson[n][position] = (positionsByPerson[n][position] || 0) + 1;
          if (!scheduledDates[n]) scheduledDates[n] = [];
          if (!scheduledDates[n].includes(date)) scheduledDates[n].push(date);
        }
      });
      if (REQUIRED_POSITIONS.includes(position) && names.length < 1) {
        add('critical', 'Required position unfilled', `${date}: ${position} is unfilled.`, { date, position });
      }
    }
    const dailySet = new Set(dayPeople.keys());
    // Double-booked same Sunday
    for (const [person, positions] of dayPeople) {
      if (positions.length > 1) {
        add(
          'critical',
          'Assigned twice on the same Sunday',
          `${person} is assigned ${positions.length} times on ${date} (${positions.join(', ')}). Nobody should be assigned twice on the same Sunday.`,
          { date, person }
        );
      }
    }
    // Absolute King restriction
    if (dailySet.has('Tyler King') && dailySet.has('Laura Lynn King')) {
      add(
        'critical',
        'Tyler King / Laura Lynn King restriction',
        `Tyler King and Laura Lynn King are both scheduled on ${date}. This is an absolute restriction and must be fixed.`,
        { date, person: 'Tyler King' }
      );
    }
    // Chris / Jenn
    if (dailySet.has('Chris Davis') && dailySet.has('Jenn Davis')) {
      add(
        'attention',
        'Chris Davis / Jenn Davis restriction',
        `Chris Davis and Jenn Davis are both scheduled on ${date}. This restriction should only be broken when no other available drummer or vocalist can fill the required position. Discuss with them before entering the schedule.`,
        { date, person: 'Chris Davis' }
      );
    }
    // Electric and strings never on the same Sunday
    if (slotNames(slots, 'Electric Guitar').length && slotNames(slots, 'Strings').length) {
      add(
        'critical',
        'Electric Guitar and Strings overlap',
        `${date}: Electric Guitar and Strings are both scheduled. They must never be on the same Sunday.`,
        { date }
      );
    }
    // Availability checks for everyone scheduled that day
    for (const [person, positions] of dayPeople) {
      if (!ALL_PEOPLE.includes(person)) continue;
      const a = availFor(ctx, person, date);
      const posText = positions.join(', ');
      for (const b of a.confirmedBlockouts || []) {
        add(
          'attention',
          'Confirmed blockout',
          `${person} is scheduled on ${date} (${posText}) during a confirmed blockout${b.reason ? `: ${b.reason}` : ''}. Use only if no alternative exists.`,
          { date, person, position: posText }
        );
      }
      for (const b of a.unconfirmedBlockouts || []) {
        add(
          'attention',
          'Unconfirmed blockout',
          `${person} is scheduled on ${date} (${posText}) and has an unconfirmed blockout${b.reason ? `: ${b.reason}` : ''}. Confirm before entering the schedule.`,
          { date, person, position: posText }
        );
      }
      for (const c of a.actualConflicts || []) {
        add(
          'attention',
          'Existing commitment conflict',
          `${person} is scheduled on ${date} (${posText}) and has a confirmed ${c.serviceTypeName} commitment${c.position ? ` (${c.position})` : ''} at the same time. No other available combination could fill the required position.`,
          { date, person, position: posText }
        );
      }
      for (const c of a.unconfirmedCommitments || []) {
        if (c.overlaps) {
          add(
            'attention',
            'Unconfirmed commitment conflict',
            `${person} is scheduled on ${date} (${posText}) and has an unconfirmed ${c.serviceTypeName} commitment${c.position ? ` (${c.position})` : ''} at the same time. Confirm before entering the schedule.`,
            { date, person, position: posText }
          );
        } else {
          add(
            'attention',
            'Unconfirmed commitment',
            `${person} is scheduled on ${date} (${posText}) and has an unconfirmed ${c.serviceTypeName} commitment${c.position ? ` (${c.position})` : ''}. Confirm their availability before entering the schedule.`,
            { date, person, position: posText }
          );
        }
      }
      for (const c of a.otherCommitments || []) {
        add(
          'attention',
          'Same-day commitment (review)',
          `${person} is scheduled on ${date} (${posText}) and also has ${c.serviceTypeName}${c.position ? ` (${c.position})` : ''} that day${commitTimeText(c)}. It does not overlap the Greer morning service times, but it is a potential conflict to review before entering the schedule.`,
          { date, person, position: posText }
        );
      }
      for (const c of a.potentialConflicts || []) {
        add(
          'attention',
          'Possible commitment conflict',
          `${person} is scheduled on ${date} (${posText}) and has a ${c.serviceTypeName} commitment${c.position ? ` (${c.position})` : ''} on the same day with no service times in the report. Review before entering the schedule.`,
          { date, person, position: posText }
        );
      }
    }
  }

  // Monthly totals: Keegan, Brittany, more than two
  for (const person of ALL_PEOPLE) {
    const total = totals[person] || 0;
    if (person === 'Keegan Davis' && total > 1) {
      add(
        'critical',
        'Keegan Davis maximum once',
        `Keegan Davis is scheduled ${total} times in ${ctx.monthLabel}. He may be scheduled a maximum of ONCE per month.`,
        { person }
      );
    }
    if (person === 'Brittany Saunders' && total > 2) {
      add(
        'critical',
        'Brittany Saunders maximum twice',
        `Brittany Saunders is scheduled ${total} times in ${ctx.monthLabel}. She should serve no more than twice per month.`,
        { person }
      );
    }
    if (person === 'Brittany Saunders' && total === 2) {
      add('note', 'Strings workload note', 'Brittany Saunders is scheduled twice this month. Once is preferable when workload allows.', { person });
    }
    if (total >= 3) {
      if (CONSECUTIVE_EXEMPT.has(person)) {
        add(
          'note',
          'Weekly role',
          `${person} has ${total} assignments in ${ctx.monthLabel}; this is expected for the ${person === 'Todd Singletary' ? 'Host' : 'default Worship Leader'} role.`,
          { person }
        );
      } else {
        add(
          'attention',
          'More than two assignments',
          `${person} has ${total} assignments in ${ctx.monthLabel}. Three or more should be avoided unless necessary.`,
          { person }
        );
      }
    }
  }

  // Consecutive Sundays, including month boundaries
  const consecutivePairs = [];
  const flagConsecutive = (person, d1, d2, boundaryNote) => {
    if (CONSECUTIVE_EXEMPT.has(person)) return;
    const key = `${person}|${d1}|${d2}`;
    if (consecutivePairs.includes(key)) return;
    consecutivePairs.push(key);
    add(
      'attention',
      'Consecutive Sundays',
      `${person} is scheduled on consecutive Sundays: ${d1} and ${d2}${boundaryNote ? ` (${boundaryNote})` : ''}.`,
      { person, date: d2 }
    );
  };
  for (let i = 0; i < sundays.length - 1; i++) {
    const d1 = sundays[i];
    const d2 = sundays[i + 1];
    for (const person of ALL_PEOPLE) {
      if ((scheduledDates[person] || []).includes(d1) && (scheduledDates[person] || []).includes(d2)) flagConsecutive(person, d1, d2, '');
    }
  }
  if (sundays.length && ctx.prevLastSunday && ctx.prevLastSundayPeople) {
    const first = sundays[0];
    for (const person of ctx.prevLastSundayPeople) {
      if (diffDays(ctx.prevLastSunday, first) === 7 && (scheduledDates[person] || []).includes(first)) {
        flagConsecutive(person, ctx.prevLastSunday, first, `across the ${ctx.prevMonthLabel} boundary`);
      }
    }
  }
  if (sundays.length && ctx.nextFirstSunday && (ctx.nextFirstSundayPeople || []).length) {
    const last = sundays[sundays.length - 1];
    for (const person of ctx.nextFirstSundayPeople) {
      if (diffDays(last, ctx.nextFirstSunday) === 7 && (scheduledDates[person] || []).includes(last)) {
        flagConsecutive(person, last, ctx.nextFirstSunday, `across the ${ctx.nextMonthLabel} boundary; the next date is already in Planning Center`);
      }
    }
  }

  // Tony White every-other-week rotation
  const tonyDates = (scheduledDates['Tony White'] || []).slice().sort();
  const expected = ctx.tonyExpectedDates || [];
  for (const d of expected) {
    if (!tonyDates.includes(d)) {
      add(
        'attention',
        "Tony White rotation",
        `${d}: Tony White is not on his every-other-week rotation.${isHardBlocked(ctx, 'Tony White', d) ? ' He is blocked or has a conflict that Sunday.' : ''}`,
        { person: 'Tony White', date: d }
      );
    }
  }
  for (const d of tonyDates) {
    if (!expected.includes(d)) {
      add('attention', "Tony White rotation", `${d}: Tony White is scheduled outside his every-other-week rotation.`, { person: 'Tony White', date: d });
    }
  }
  if (expected.length && tonyDates.length === 0) {
    add('attention', "Tony White rotation", `Tony White is not scheduled in ${ctx.monthLabel}; his every-other-week rotation was not honored.`, { person: 'Tony White' });
  }

  // Position preferences
  for (const date of sundays) {
    const slots = schedule[date] || {};
    if (slotNames(slots, 'Drums').includes('Scott Lundin')) {
      add('attention', 'Position preference', `${date}: Scott Lundin is on Drums. Bass Guitar is preferred; use drums only when necessary.`, { date, person: 'Scott Lundin', position: 'Drums' });
    }
    if (slotNames(slots, 'Bass Guitar').includes('Garrett DuBose')) {
      add('attention', 'Position preference', `${date}: Garrett DuBose is on Bass Guitar. He is primarily an Electric Guitar player and should only be used on bass when absolutely necessary.`, { date, person: 'Garrett DuBose', position: 'Bass Guitar' });
    }
  }

  // Max Borden: keys player OR worship leader, usually replaces Will once a month
  const maxWL = [];
  const maxKeys = [];
  for (const date of sundays) {
    const slots = schedule[date] || {};
    if (slotNames(slots, 'Worship Leader').includes('Max Borden')) maxWL.push(date);
    if (slotNames(slots, 'Keys').includes('Max Borden')) maxKeys.push(date);
  }
  if (maxWL.length > 1) {
    add(
      'attention',
      'Max Borden leadership',
      `Max Borden is scheduled as Worship Leader ${maxWL.length} times in ${ctx.monthLabel} (${maxWL.join(', ')}). He usually replaces Will Vaughan once a month.`,
      { person: 'Max Borden' }
    );
  }
  if (maxWL.length && maxKeys.length) {
    add(
      'attention',
      'Max Borden role',
      `Max Borden is scheduled as Worship Leader (${maxWL.join(', ')}) and Keys (${maxKeys.join(', ')}) in ${ctx.monthLabel}. He is a keys player or a worship leader; use him in one role when possible.`,
      { person: 'Max Borden' }
    );
  }
  const maxEligibleDates = sundays.filter((date) => {
    if (ctx.maxReturnDate && date < ctx.maxReturnDate) return false;
    const a = availFor(ctx, 'Max Borden', date);
    if (a.confirmedBlockouts.length || a.actualConflicts.length) return false;
    const ex = ((ctx.existingSlots || {})[date]) || {};
    if (POSITIONS.some((p) => p !== 'Worship Leader' && (ex[p] || []).includes('Max Borden'))) return false;
    if (date === sundays[0] && ctx.prevLastSunday && ctx.prevLastSundayPeople && diffDays(ctx.prevLastSunday, date) === 7 && ctx.prevLastSundayPeople.includes('Max Borden')) return false;
    if (date === sundays[sundays.length - 1] && ctx.nextFirstSunday && (ctx.nextFirstSundayPeople || []).includes('Max Borden') && diffDays(date, ctx.nextFirstSunday) === 7) return false;
    return true;
  });
  if (!maxWL.length && maxEligibleDates.length) {
    add(
      'attention',
      'Max Borden leadership',
      `Max Borden is available this month but is not scheduled as Worship Leader. He usually replaces Will Vaughan once a month (for example on ${maxEligibleDates[0]}).`,
      { person: 'Max Borden', date: maxEligibleDates[0], position: 'Worship Leader' }
    );
  }
  if (!maxWL.length && !maxEligibleDates.length) {
    add('note', 'Max Borden availability', `Max Borden has no available Sunday to lead ${ctx.monthLabel}.`, { person: 'Max Borden' });
  } else if (ctx.maxReturnDate && ctx.maxLeaderDate && ctx.maxLeaderDate >= ctx.maxReturnDate) {
    add('note', 'Max Borden availability', `Max Borden returns from his blockout on ${ctx.maxReturnDate} and is scheduled to lead on ${ctx.maxLeaderDate}.`, { person: 'Max Borden' });
  }

  // Notes about other non-overlapping commitments on a scheduled day (kept for
  // backwards compatibility with older schedule.json files; the checker above now
  // flags same-day commitments as review items instead).

  // Workload table in roster order
  const workload = ALL_PEOPLE.map((person) => {
    const posMap = positionsByPerson[person] || {};
    const posParts = [];
    const posOrder = [...POSITIONS, ...Object.keys(posMap).filter((p) => !POSITIONS.includes(p))];
    for (const p of posOrder) {
      if (posMap[p]) posParts.push(posMap[p] > 1 ? `${p} ×${posMap[p]}` : p);
    }
    return {
      person,
      previous: ctx.prevWorkload[person] || 0,
      proposed: totals[person] || 0,
      positions: posParts.join(', ') || '—',
      positionsMap: posMap,
      previousPositions: (ctx.prevPositions && ctx.prevPositions[person]) || {},
    };
  });

  // Recommendation
  const heavy = workload.filter((w) => w.proposed >= 3 && !CONSECUTIVE_EXEMPT.has(w.person));
  const zero = workload.filter((w) => w.proposed === 0);
  const once = workload.filter((w) => w.proposed === 1);
  const nonWeekly = workload.filter((w) => !CONSECUTIVE_EXEMPT.has(w.person) && w.proposed > 0);
  const maxNonWeekly = nonWeekly.reduce((m, w) => Math.max(m, w.proposed), 0);
  const critical = violations.filter((v) => v.severity === 'critical');
  const attention = violations.filter((v) => v.severity === 'attention');
  const points = [];
  if (!heavy.length) {
    points.push(
      `The schedule is reasonably balanced. Nobody outside Will Vaughan and Todd Singletary is above ${Math.max(1, maxNonWeekly)} assignment${maxNonWeekly > 1 ? 's' : ''}, and everyone on the team is used at most twice.`
    );
  } else {
    points.push(
      `Workload needs attention: ${heavy.map((w) => `${w.person} (${w.proposed})`).join(', ')} ${heavy.length === 1 ? 'has' : 'have'} three or more assignments this month.`
    );
  }
  const willRow = workload.find((w) => w.person === 'Will Vaughan');
  const toddRow = workload.find((w) => w.person === 'Todd Singletary');
  if (willRow || toddRow) {
    points.push(
      `Serving too frequently: ${willRow ? `Will Vaughan leads ${willRow.proposed} Sunday${willRow.proposed === 1 ? '' : 's'}` : ''}${willRow && toddRow ? ' and ' : ''}${toddRow ? `Todd Singletary hosts ${toddRow.proposed} Sunday${toddRow.proposed === 1 ? '' : 's'}` : ''}; both are expected weekly roles.`
    );
  }
  const room = [...zero, ...once].filter((w) => w.person !== 'Max Borden').map((w) => w.person);
  if (room.length) points.push(`Room to serve more: ${room.join(', ')} ${room.length === 1 ? 'has' : 'have'} 0–1 assignment${room.length === 1 ? '' : 's'} this month.`);
  if (zero.some((w) => w.person === 'Max Borden')) points.push('Max Borden has 0 assignments this month.');
  const availIssues = attention.filter((v) =>
    ['Confirmed blockout', 'Unconfirmed blockout', 'Existing commitment conflict', 'Unconfirmed commitment', 'Unconfirmed commitment conflict', 'Possible commitment conflict', 'Same-day commitment (review)'].includes(v.category)
  );
  if (availIssues.length) {
    points.push(`Availability compromises: ${availIssues.length} flagged item${availIssues.length === 1 ? ' involves' : 's involve'} blockouts or other commitments. Review the exceptions above.`);
  } else {
    points.push('No availability compromises: no confirmed blockout or actual commitment conflict is being ignored.');
  }
  let keptCount = 0;
  let keptUnconfirmed = 0;
  for (const date of ctx.sundays || []) {
    const slots = schedule[date] || {};
    const ex = (ctx.existingSlots || {})[date] || {};
    for (const position of POSITIONS) {
      const exNames = ex[position] || [];
      for (const name of slotNames(slots, position)) {
        if (!exNames.includes(name)) continue;
        keptCount++;
        const entry = ((ctx.existing || {})[date] || []).find((m) => m.name === name && m.position === position && !m.shadow);
        if (entry && entry.status === 'unconfirmed') keptUnconfirmed++;
      }
    }
  }
  if (keptCount) {
    points.push(`Kept ${keptCount} assignment${keptCount === 1 ? '' : 's'} already in Planning Center and filled the open slots around ${keptCount === 1 ? 'it' : 'them'}.`);
    if (keptUnconfirmed) {
      points.push(`${keptUnconfirmed} of the kept Planning Center assignment${keptUnconfirmed === 1 ? ' is' : 's are'} still unconfirmed. Confirm with ${keptUnconfirmed === 1 ? 'that person' : 'those people'} as usual.`);
    }
  }
  if (critical.length || attention.length) {
    points.push(
      `Before entering the schedule, review the ${critical.length + attention.length} flagged item${critical.length + attention.length === 1 ? '' : 's'} above.${critical.length ? ' Critical items must be fixed first.' : ''}`
    );
  } else {
    points.push('No changes are recommended before entering the schedule in Planning Center.');
  }
  points.push('Enter the final schedule in Planning Center by hand. This tool is read-only and never writes to Planning Center.');

  const order = { critical: 0, attention: 1, note: 2 };
  violations.sort((a, b) => order[a.severity] - order[b.severity] || String(a.date || '').localeCompare(String(b.date || '')) || String(a.person || '').localeCompare(String(b.person || '')));

  return {
    violations,
    workload,
    recommendation: {
      balanced: !heavy.length && !critical.length,
      points,
    },
    summary: {
      critical: critical.length,
      attention: attention.length,
      notes: violations.filter((v) => v.severity === 'note').length,
    },
  };
}

// ---------- Full result for the page ----------

export function buildOutput(data, availability, opts) {
  const month = (opts && opts.month) || data.month;
  const ctx = buildContext({ ...data, month }, availability || { blockouts: [], assignments: [], warnings: [] });
  const solved = solveSchedule(ctx);
  const checked = checkSchedule(solved.schedule, ctx);
  return {
    generatedAt: new Date().toISOString(),
    church: 'Greer Adult Worship',
    month,
    monthLabel: ctx.monthLabel,
    prevMonth: ctx.prevMonth,
    prevMonthLabel: ctx.prevMonthLabel,
    nextMonth: ctx.nextMonth,
    nextMonthLabel: ctx.nextMonthLabel,
    serviceType: data.serviceType || null,
    sundays: ctx.sundays,
    schedule: solved.schedule,
    workload: checked.workload,
    violations: checked.violations,
    recommendation: checked.recommendation,
    summary: checked.summary,
    solverPenalty: solved.penalty,
    context: {
      prevWorkload: ctx.prevWorkload,
      prevPositions: ctx.prevPositions,
      prevLastSunday: ctx.prevLastSunday,
      prevLastSundayPeople: ctx.prevLastSundayPeople,
      nextFirstSunday: ctx.nextFirstSunday,
      nextFirstSundayPeople: ctx.nextFirstSundayPeople,
      availability: ctx.availability,
      existing: ctx.existing,
      existingSlots: ctx.existingSlots,
      maxReturnDate: ctx.maxReturnDate,
      maxLeaderDate: ctx.maxLeaderDate,
      tonyParity: ctx.tonyParity,
      tonyExpectedDates: ctx.tonyExpectedDates,
      tonyPlayedPrevLast: ctx.tonyPlayedPrevLast,
      sourceCounts: ctx.sourceCounts,
      notes: ctx.notes,
      prepWarnings: ctx.prepWarnings,
      prepSource: ctx.prepSource,
    },
  };
}

// Make the same functions available as a global when loaded by a classic script.
if (typeof window !== 'undefined') {
  window.ScheduleRules = {
    POSITIONS,
    REQUIRED_POSITIONS,
    OPTIONAL_POSITIONS,
    ROSTER,
    ALL_PEOPLE,
    canonicalName,
    monthLabel,
    sundaysOfMonth,
    shortDate,
    solveSchedule,
    checkSchedule,
    buildContext,
    buildOutput,
    parseAvailabilityInput,
    parseAvailabilityCsv: (text, monthHint) => parseAvailabilityCsvText(text, monthHint),
    localTime,
    emptyDayInfo,
  };
}
