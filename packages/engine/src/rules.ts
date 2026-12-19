/**
 * The care-rule language.
 *
 * Growers write their own rules in a small line-based format. Example:
 *
 *   spacing fertilize 14d
 *
 *   rule "NPK 16-16-16"
 *     task fertilize
 *     when stage vegetative
 *     when age ..3y
 *     every 30d
 *     window 7d
 *     note "Amount: write your own"
 *
 *   rule "Harvest"
 *     task harvest
 *     after flowering +100d..+120d
 *
 * Durations: 10d (days), 2w (weeks), 3m (30-day months), 1y (365 days).
 * Lines starting with # are comments.
 */

export type Stage = "vegetative" | "generative";

export type Trigger =
  | { type: "every"; days: number }
  | { type: "after"; event: string; from: number; to: number };

export interface Rule {
  name: string;
  line: number;
  kind: string;
  stage?: Stage;
  age?: { min?: number; max?: number };
  trigger: Trigger;
  /** Days after the due date that still count as on time. */
  window: number;
  note?: string;
}

export interface RuleSet {
  rules: Rule[];
  /** Minimum days between two tasks of the same kind on the same tree. */
  spacing: Record<string, number>;
}

export class RuleError extends Error {
  constructor(
    message: string,
    public readonly line: number,
  ) {
    super(`line ${line}: ${message}`);
  }
}

export function parseDuration(text: string, line: number): number {
  const m = /^(\d+)([dwmy])$/.exec(text);
  if (!m) throw new RuleError(`invalid duration "${text}" (use e.g. 10d, 2w, 3m, 1y)`, line);
  const n = Number(m[1]);
  const unit = { d: 1, w: 7, m: 30, y: 365 }[m[2] as "d" | "w" | "m" | "y"];
  return n * unit;
}

/** Split a line into words, keeping "quoted strings" together. */
function words(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] ?? m[2]);
  return out;
}

const KNOWN_EVENTS = new Set(["planted", "flowering", "fruit-set", "harvest"]);

export function parseRules(source: string): RuleSet {
  const rules: Rule[] = [];
  const spacing: Record<string, number> = {};
  let current: (Partial<Rule> & { name: string; line: number }) | null = null;

  const finish = () => {
    if (!current) return;
    const c = current;
    if (!c.kind) throw new RuleError(`rule "${c.name}" has no task line`, c.line);
    if (!c.trigger) throw new RuleError(`rule "${c.name}" needs "every" or "after"`, c.line);
    if (rules.some((r) => r.name === c.name)) throw new RuleError(`duplicate rule name "${c.name}"`, c.line);
    const window = c.window ?? (c.trigger.type === "after" ? c.trigger.to - c.trigger.from : 0);
    rules.push({ ...c, kind: c.kind, trigger: c.trigger, window } as Rule);
    current = null;
  };

  source.split(/\r?\n/).forEach((raw, idx) => {
    const lineNo = idx + 1;
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) return;
    const w = words(line);
    const head = w[0];

    if (head === "rule") {
      finish();
      if (!w[1]) throw new RuleError("rule needs a name", lineNo);
      current = { name: w[1], line: lineNo };
      return;
    }
    if (head === "spacing") {
      finish();
      if (w.length !== 3) throw new RuleError('expected "spacing <task kind> <duration>"', lineNo);
      spacing[w[1]] = parseDuration(w[2], lineNo);
      return;
    }
    if (!current) throw new RuleError(`"${head}" outside a rule`, lineNo);
    const r = current as Partial<Rule> & { name: string; line: number };

    switch (head) {
      case "task":
        if (!w[1]) throw new RuleError("task needs a kind, e.g. fertilize", lineNo);
        r.kind = w[1];
        break;
      case "when":
        if (w[1] === "stage") {
          if (w[2] !== "vegetative" && w[2] !== "generative")
            throw new RuleError('stage must be "vegetative" or "generative"', lineNo);
          r.stage = w[2];
        } else if (w[1] === "age") {
          const m = /^([^.]*)\.\.([^.]*)$/.exec(w[2] ?? "");
          if (!m) throw new RuleError('expected "when age <min>..<max>", e.g. 1y..3y or ..3y', lineNo);
          r.age = {
            min: m[1] ? parseDuration(m[1], lineNo) : undefined,
            max: m[2] ? parseDuration(m[2], lineNo) : undefined,
          };
          if (r.age.min !== undefined && r.age.max !== undefined && r.age.min > r.age.max)
            throw new RuleError("age range is empty", lineNo);
        } else {
          throw new RuleError('expected "when stage ..." or "when age ..."', lineNo);
        }
        break;
      case "every":
        if (r.trigger) throw new RuleError("a rule has one trigger: every or after", lineNo);
        r.trigger = { type: "every", days: parseDuration(w[1] ?? "", lineNo) };
        if (r.trigger.days === 0) throw new RuleError("every needs a positive duration", lineNo);
        break;
      case "after": {
        if (r.trigger) throw new RuleError("a rule has one trigger: every or after", lineNo);
        const event = w[1];
        if (!event || !KNOWN_EVENTS.has(event))
          throw new RuleError(`after needs an event: ${[...KNOWN_EVENTS].join(", ")}`, lineNo);
        const m = /^\+([^.]+)(?:\.\.\+(.+))?$/.exec(w[2] ?? "");
        if (!m) throw new RuleError('expected "after <event> +<duration>" or "+<from>..+<to>"', lineNo);
        const from = parseDuration(m[1], lineNo);
        const to = m[2] ? parseDuration(m[2], lineNo) : from;
        if (to < from) throw new RuleError("offset range is empty", lineNo);
        r.trigger = { type: "after", event, from, to };
        break;
      }
      case "window":
        r.window = parseDuration(w[1] ?? "", lineNo);
        break;
      case "note":
        r.note = w.slice(1).join(" ");
        break;
      default:
        throw new RuleError(`unknown keyword "${head}"`, lineNo);
    }
  });
  finish();
  return { rules, spacing };
}
