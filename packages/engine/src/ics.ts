import { addDays } from "./dates.js";
import type { Plan, Task } from "./plan.js";

/** Escape text for an iCalendar TEXT value (RFC 5545 §3.3.11). */
function escapeText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Fold a content line to at most 75 octets per line (RFC 5545 §3.1). */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with a space
    if (size + n > limit) {
      out.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += n;
  }
  out.push(current);
  return out.join("\r\n ");
}

const compact = (d: string) => d.replace(/-/g, "");

function eventFor(task: Task, stamp: string, domain: string): string[] {
  const summary = `${task.tree}: ${task.rule}`;
  const description = [task.note, ...task.why].filter(Boolean).join("\n");
  return [
    "BEGIN:VEVENT",
    // Stable UID: a moved task updates the same calendar event.
    `UID:${encodeURIComponent(task.id)}@${domain}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(task.due)}`,
    // All-day events end on the day after the last day.
    `DTEND;VALUE=DATE:${compact(addDays(task.until, 1))}`,
    `SUMMARY:${escapeText(summary)}`,
    `DESCRIPTION:${escapeText(description)}`,
    `CATEGORIES:${escapeText(task.kind)}`,
    "END:VEVENT",
  ];
}

/**
 * Export a plan as an iCalendar file that phone and desktop calendars can
 * import. Output is deterministic: DTSTAMP is the plan's start date.
 */
export function toICS(plan: Plan, opts: { name?: string; domain?: string } = {}): string {
  const domain = opts.domain ?? "durian-care-planner";
  const stamp = `${compact(plan.from)}T000000Z`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//durian-care-planner//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${escapeText(opts.name ?? "Durian care plan")}`,
    ...plan.tasks.flatMap((t) => eventFor(t, stamp, domain)),
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}
