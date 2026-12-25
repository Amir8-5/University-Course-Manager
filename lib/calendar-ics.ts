import type { Course, StudentTask } from "./types";

const MAX_PARSED_EVENTS = 250;
const MAX_LINE_OCTETS = 75;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const encoder = new TextEncoder();

export type ParsedIcsEvent = {
  uid: string;
  summary: string;
  dueDate: string;
  description: string;
  matchedCourseId: string | null;
  alreadyExists: boolean;
};

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

/** Folds a content line so no UTF-8 chunk exceeds 75 octets (RFC 5545 §3.1). */
function foldIcsLine(line: string): string {
  if (encoder.encode(line).length <= MAX_LINE_OCTETS) return line;
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  let limit = MAX_LINE_OCTETS;

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > limit && current.length > 0) {
      parts.push(current);
      current = ch;
      currentBytes = chBytes;
      limit = MAX_LINE_OCTETS - 1; // account for leading folding space
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) parts.push(current);
  return parts.join("\r\n ");
}

function toCompactDate(isoDate: string): string | null {
  const m = ISO_DATE_RE.exec(isoDate);
  if (!m) return null;
  return `${m[1]}${m[2]}${m[3]}`;
}

function nextCompactDate(isoDate: string): string | null {
  const m = ISO_DATE_RE.exec(isoDate);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${mo}${da}`;
}

function formatUtcStamp(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const mo = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  const h = String(date.getUTCHours()).padStart(2, "0");
  const mi = String(date.getUTCMinutes()).padStart(2, "0");
  const s = String(date.getUTCSeconds()).padStart(2, "0");
  return `${y}${mo}${d}T${h}${mi}${s}Z`;
}

function coursePrefix(course: Course): string {
  const code = course.code.trim();
  if (code) return `[${code}] `;
  const title = course.title.trim();
  return title ? `${title}: ` : "";
}

/** Builds a valid RFC 5545 calendar containing active graded deadlines and dated tasks. */
export function buildIcsCalendar(
  courses: Course[],
  tasks: StudentTask[],
  options?: { calendarName?: string; now?: Date },
): string {
  const calendarName = options?.calendarName?.trim() || "Course Manager Deadlines";
  const dtStamp = formatUtcStamp(options?.now ?? new Date());
  const courseById = new Map(courses.map((c) => [c.id, c]));

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Course Manager//Deadlines//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  const pushEvent = (uid: string, dueDate: string, summary: string, description: string) => {
    const start = toCompactDate(dueDate);
    const end = nextCompactDate(dueDate);
    if (!start || !end) return;
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART;VALUE=DATE:${start}`);
    lines.push(`DTEND;VALUE=DATE:${end}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    if (description) {
      lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
    }
    lines.push("END:VEVENT");
  };

  for (const course of courses) {
    if (course.status !== "in_progress") continue;
    const categoryNames = new Map(course.grading.categories.map((c) => [c.id, c.name]));
    const prefix = coursePrefix(course);

    for (const item of course.items) {
      if (!item.dueDate) continue;
      const name = item.name.trim() || "Untitled item";
      const details: string[] = [];
      const catName = item.categoryId ? categoryNames.get(item.categoryId)?.trim() : null;
      if (catName) {
        details.push(`Category: ${catName}`);
      } else {
        details.push(`Type: ${item.kind}`);
        if (item.weight > 0) details.push(`Weight: ${item.weight}%`);
      }
      details.push(`Status: ${item.workStatus.replace("_", " ")}`);
      if (item.score !== null) {
        details.push(
          item.possible !== null ? `Score: ${item.score}/${item.possible}` : `Score: ${item.score}%`,
        );
      }
      pushEvent(`grade-${item.id}@course-manager`, item.dueDate, `${prefix}${name}`, details.join("\n"));
    }
  }

  for (const task of tasks) {
    if (!task.dueDate) continue;
    const course = task.courseId ? courseById.get(task.courseId) ?? null : null;
    const prefix = course ? coursePrefix(course) : "";
    const details: string[] = [
      `Priority: ${task.priority}`,
      `Status: ${task.status.replace("_", " ")}`,
    ];
    if (task.notes.trim()) details.push(`Notes: ${task.notes.trim()}`);
    pushEvent(
      `task-${task.id}@course-manager`,
      task.dueDate,
      `${prefix}${task.title}`,
      details.join("\n"),
    );
  }

  lines.push("END:VCALENDAR");
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

function isValidIsoDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function parseIcsDateValue(rawValue: string): string | null {
  const value = rawValue.trim();
  const match = /^(\d{4})(\d{2})(\d{2})(?:T\d{6}Z?)?$/i.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!isValidIsoDate(y, m, d)) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function splitIcsProperty(line: string): { name: string; value: string } | null {
  let inQuotes = false;
  let colonIdx = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ":" && !inQuotes) {
      colonIdx = i;
      break;
    }
  }
  if (colonIdx === -1) return null;
  const header = line.slice(0, colonIdx);
  const value = line.slice(colonIdx + 1);
  const semiIdx = header.indexOf(";");
  const name = (semiIdx === -1 ? header : header.slice(0, semiIdx)).trim().toUpperCase();
  return { name, value };
}

function normalizeAlnum(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function normalizeTitle(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function stripCoursePrefix(summary: string, course: Course | null): string {
  const trimmed = summary.trim();
  const bracketStripped = trimmed.replace(/^\[[^\]]{1,40}\]\s*/, "");
  if (bracketStripped !== trimmed && bracketStripped.trim()) return bracketStripped.trim();
  if (course?.title.trim()) {
    const prefix = `${course.title.trim()}: `;
    if (trimmed.toLowerCase().startsWith(prefix.toLowerCase())) {
      return trimmed.slice(prefix.length).trim();
    }
  }
  return trimmed;
}

function matchCourseId(haystack: string, courses: Course[]): string | null {
  const normHaystack = normalizeAlnum(haystack);
  if (!normHaystack) return null;

  const ordered = [
    ...courses.filter((c) => c.status === "in_progress"),
    ...courses.filter((c) => c.status !== "in_progress"),
  ];

  // Prefer exact normalized code match, then base course code (e.g. CSC384H1 -> CSC384), then title.
  for (const course of ordered) {
    const code = normalizeAlnum(course.code);
    if (code.length >= 3 && normHaystack.includes(code)) return course.id;
  }
  for (const course of ordered) {
    const code = normalizeAlnum(course.code);
    const baseMatch = /^([A-Z]{2,6}\d{3,4})/.exec(code);
    if (baseMatch && normHaystack.includes(baseMatch[1])) return course.id;
  }
  for (const course of ordered) {
    const title = normalizeAlnum(course.title);
    if (title.length >= 4 && normHaystack.includes(title)) return course.id;
  }
  return null;
}

/** Parses VEVENT blocks from an .ics string, matching courses and flagging duplicates. */
export function parseIcsEvents(
  icsText: string,
  courses: Course[],
  tasks: StudentTask[] = [],
): ParsedIcsEvent[] {
  const unfolded = icsText.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);
  const courseById = new Map(courses.map((c) => [c.id, c]));

  const existingKeys = new Set<string>();
  const addExistingKey = (courseId: string | null, dueDate: string | null, title: string) => {
    if (!dueDate) return;
    const norm = normalizeTitle(title);
    if (!norm) return;
    existingKeys.add(`${courseId ?? "general"}|${dueDate}|${norm}`);
  };
  for (const course of courses) {
    for (const item of course.items) {
      addExistingKey(course.id, item.dueDate, item.name);
    }
  }
  for (const task of tasks) {
    addExistingKey(task.courseId, task.dueDate, task.title);
  }

  const events: ParsedIcsEvent[] = [];
  let inEvent = false;
  let uid = "";
  let summary = "";
  let description = "";
  let dtStart: string | null = null;
  let due: string | null = null;

  const flushEvent = () => {
    const dueDate = dtStart ?? due;
    const cleanSummary = summary.trim();
    if (!dueDate || !cleanSummary) return;

    const matchedCourseId = matchCourseId(`${cleanSummary} ${description}`, courses);
    const matchedCourse = matchedCourseId ? courseById.get(matchedCourseId) ?? null : null;
    const normRaw = normalizeTitle(cleanSummary);
    const normStripped = normalizeTitle(stripCoursePrefix(cleanSummary, matchedCourse));
    const scope = matchedCourseId ?? "general";

    const alreadyExists =
      existingKeys.has(`${scope}|${dueDate}|${normRaw}`) ||
      existingKeys.has(`${scope}|${dueDate}|${normStripped}`) ||
      existingKeys.has(`general|${dueDate}|${normRaw}`) ||
      existingKeys.has(`general|${dueDate}|${normStripped}`);

    events.push({
      uid: uid.trim() || `ics-${events.length + 1}-${dueDate}`,
      summary: cleanSummary,
      dueDate,
      description: description.trim(),
      matchedCourseId,
      alreadyExists,
    });
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const upper = trimmed.toUpperCase();
    if (upper === "BEGIN:VEVENT") {
      inEvent = true;
      uid = "";
      summary = "";
      description = "";
      dtStart = null;
      due = null;
      continue;
    }
    if (upper === "END:VEVENT") {
      if (inEvent) {
        flushEvent();
        inEvent = false;
        if (events.length >= MAX_PARSED_EVENTS) break;
      }
      continue;
    }
    if (!inEvent) continue;

    const prop = splitIcsProperty(line);
    if (!prop) continue;
    switch (prop.name) {
      case "UID":
        uid = unescapeIcsText(prop.value);
        break;
      case "SUMMARY":
        summary = unescapeIcsText(prop.value);
        break;
      case "DESCRIPTION":
        description = unescapeIcsText(prop.value);
        break;
      case "DTSTART":
        dtStart = parseIcsDateValue(prop.value);
        break;
      case "DUE":
        due = parseIcsDateValue(prop.value);
        break;
    }
  }

  return events;
}

/** True when an IPv4 or IPv6 literal points to a private, loopback, link-local, or reserved range. */
export function isPrivateOrReservedIp(rawAddress: string): boolean {
  const addr = rawAddress.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!addr) return true;

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(addr);
  if (ipv4) {
    const [a, b, c, d] = [Number(ipv4[1]), Number(ipv4[2]), Number(ipv4[3]), Number(ipv4[4])];
    if (a > 255 || b > 255 || c > 255 || d > 255) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }

  if (addr.includes(":")) {
    if (addr === "::" || addr === "::1") return true;
    if (addr.startsWith("fc") || addr.startsWith("fd")) return true;
    if (addr.startsWith("fe80")) return true;
    if (addr.startsWith("::ffff:")) return true;
    return false;
  }

  return false;
}

/** Validates an external LMS .ics/webcal URL and blocks SSRF-prone targets. */
export function validateRemoteIcsUrl(
  rawUrl: string,
): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, error: "Please enter a calendar URL." };

  const normalized = trimmed.replace(/^webcal:\/\//i, "https://");
  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    return { ok: false, error: "Please enter a valid HTTPS or webcal:// URL." };
  }

  if (url.protocol !== "https:") {
    return { ok: false, error: "Only HTTPS and webcal:// calendar URLs are allowed." };
  }
  if (url.username || url.password) {
    return { ok: false, error: "Calendar URLs cannot contain embedded credentials." };
  }
  if (url.port !== "" && url.port !== "443") {
    return { ok: false, error: "Custom ports are not allowed for calendar URLs." };
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    return { ok: false, error: "Private or local calendar URLs are not allowed." };
  }

  const bareHost = hostname.replace(/^\[|\]$/g, "");
  const isIpLiteral = /^(\d{1,3}\.){3}\d{1,3}$/.test(bareHost) || bareHost.includes(":");
  if (isIpLiteral && isPrivateOrReservedIp(bareHost)) {
    return { ok: false, error: "Private or local IP addresses are not allowed." };
  }

  return { ok: true, url };
}
