import { addDays, ageDays, daysBetween, type ISODate } from "./dates.js";
import type { Orchard, OrchardEvent, Tree } from "./orchard.js";
import type { Rule, RuleSet, Stage } from "./rules.js";

export type TaskStatus = "overdue" | "due" | "planned";

export interface Task {
  /** Stable id: the same task keeps its id when its date moves. */
  id: string;
  tree: string;
  rule: string;
  kind: string;
  due: ISODate;
  /** Last day that still counts as on time. */
  until: ISODate;
  status: TaskStatus;
  note?: string;
  /** Why this task exists and why it falls on this date. */
  why: string[];
}

export interface Conflict {
  tree: string;
  kind: string;
  first: { label: string; date: ISODate };
  second: { label: string; date: ISODate };
  gap: number;
  spacing: number;
}

export interface Plan {
  from: ISODate;
  to: ISODate;
  tasks: Task[];
  conflicts: Conflict[];
}

export interface PlanOptions {
  /** First day of the plan ("today"). */
  from: ISODate;
  /** How many days ahead to plan. */
  days: number;
}

function formatAge(days: number): string {
  const y = Math.floor(days / 365);
  const m = Math.min(11, Math.floor((days % 365) / 30));
  return y > 0 ? `${y}y ${m}m` : `${m}m ${days % 30}d`;
}

class TreeView {
  readonly events: OrchardEvent[];
  constructor(
    readonly tree: Tree,
    all: OrchardEvent[],
  ) {
    this.events = all
      .filter((e) => e.tree === tree.id)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }

  /** The tree turns generative at its first logged flowering. */
  firstFlowering(): ISODate | undefined {
    return this.events.find((e) => e.type === "flowering")?.date;
  }

  stageAt(date: ISODate): Stage {
    const f = this.firstFlowering();
    return f !== undefined && f <= date ? "generative" : "vegetative";
  }

  doneDates(rule: string): ISODate[] {
    return this.events.filter((e) => e.type === "done" && e.rule === rule).map((e) => e.date);
  }

  eventDates(type: string): ISODate[] {
    if (type === "planted") return [this.tree.planted];
    return this.events.filter((e) => e.type === type).map((e) => e.date);
  }
}

/** Does the rule's condition hold for this tree on this date? */
function holds(rule: Rule, view: TreeView, date: ISODate): boolean {
  if (date < view.tree.planted) return false;
  const age = ageDays(view.tree.planted, date);
  if (rule.age?.min !== undefined && age < rule.age.min) return false;
  if (rule.age?.max !== undefined && age > rule.age.max) return false;
  if (rule.stage && view.stageAt(date) !== rule.stage) return false;
  return true;
}

/** Can the condition still become true on or after this date? */
function canStillHold(rule: Rule, view: TreeView, date: ISODate): boolean {
  const age = ageDays(view.tree.planted, date);
  if (rule.age?.max !== undefined && age > rule.age.max) return false;
  // Vegetative -> generative is one-way.
  if (rule.stage === "vegetative" && view.stageAt(date) === "generative") return false;
  return true;
}

/** First day on or after `date` when the condition holds, within `limit`. */
function nextHolding(rule: Rule, view: TreeView, date: ISODate, limit: ISODate): ISODate | undefined {
  let d = date;
  // Jump straight to the minimum age, then the first flowering, if needed.
  if (d < view.tree.planted) d = view.tree.planted;
  if (rule.age?.min !== undefined) {
    const minDate = addDays(view.tree.planted, rule.age.min);
    if (d < minDate) d = minDate;
  }
  if (rule.stage === "generative") {
    const f = view.firstFlowering();
    if (f === undefined) return undefined;
    if (d < f) d = f;
  }
  if (d > limit) return undefined;
  return holds(rule, view, d) ? d : undefined;
}

function conditionText(rule: Rule, view: TreeView, date: ISODate): string {
  const parts = [`tree age ${formatAge(ageDays(view.tree.planted, date))}`];
  parts.push(`stage ${view.stageAt(date)}`);
  const want: string[] = [];
  if (rule.age) want.push(`age ${rule.age.min !== undefined ? formatAge(rule.age.min) : ""}..${rule.age.max !== undefined ? formatAge(rule.age.max) : ""}`);
  if (rule.stage) want.push(`stage ${rule.stage}`);
  return `on ${date}: ${parts.join(", ")}${want.length ? ` (rule needs ${want.join(", ")})` : ""}`;
}

function statusOf(due: ISODate, until: ISODate, from: ISODate): TaskStatus {
  if (until < from) return "overdue";
  if (due <= from) return "due";
  return "planned";
}

function planEvery(rule: Rule & { trigger: { type: "every" } }, view: TreeView, opt: PlanOptions, to: ISODate): Task[] {
  const tasks: Task[] = [];
  const done = view.doneDates(rule.name);
  const every = rule.trigger.days;
  let index = done.length + 1;
  let due: ISODate | undefined;
  const why: string[] = [`rule "${rule.name}" (line ${rule.line}): every ${every} days`];

  if (done.length) {
    const last = done[done.length - 1];
    due = addDays(last, every);
    why.push(`last done ${last}, so next is ${due}`);
  } else {
    // Never logged: start from today rather than reporting years of missed work.
    const start = view.tree.planted > opt.from ? view.tree.planted : opt.from;
    due = nextHolding(rule, view, start, to);
    if (due) why.push(due === opt.from ? "never logged as done, so it is due now" : `never logged as done; the rule first applies on ${due}`);
  }

  while (due && due <= to) {
    if (!holds(rule, view, due)) {
      if (!canStillHold(rule, view, due)) break;
      const next = nextHolding(rule, view, due, to);
      if (!next) break;
      why.push(`condition not met on ${due}; moved to ${next}`);
      due = next;
      continue;
    }
    const until = addDays(due, rule.window);
    const status = statusOf(due, until, opt.from);
    if (until >= opt.from || status === "overdue") {
      tasks.push({
        id: `${view.tree.id}/${rule.name}/${index}`,
        tree: view.tree.id,
        rule: rule.name,
        kind: rule.kind,
        due,
        until,
        status,
        note: rule.note,
        why: [...why, conditionText(rule, view, due)],
      });
    }
    // After an overdue task, plan the following ones as if it were done today.
    const base = status === "overdue" ? opt.from : due;
    const next = addDays(base, every);
    why.length = 1;
    why.push(status === "overdue" ? `previous one is overdue; counted from today ${opt.from}` : `${every} days after ${due}`);
    due = next;
    index++;
  }
  return tasks;
}

function planAfter(rule: Rule & { trigger: { type: "after" } }, view: TreeView, opt: PlanOptions, to: ISODate): Task[] {
  const tasks: Task[] = [];
  const { event, from, to: toOffset } = rule.trigger;
  const done = view.doneDates(rule.name);
  for (const date of view.eventDates(event)) {
    const due = addDays(date, from);
    const until = addDays(due, rule.window);
    if (due > to) continue;
    // Already carried out for this occurrence?
    if (done.some((d) => d >= date && d <= addDays(until, 30))) continue;
    if (!holds(rule, view, due)) continue;
    const status = statusOf(due, until, opt.from);
    tasks.push({
      id: `${view.tree.id}/${rule.name}/${date}`,
      tree: view.tree.id,
      rule: rule.name,
      kind: rule.kind,
      due,
      until,
      status,
      note: rule.note,
      why: [
        `rule "${rule.name}" (line ${rule.line}): ${from === toOffset ? `${from} days` : `${from}-${toOffset} days`} after ${event}`,
        `${event} logged on ${date}`,
        conditionText(rule, view, due),
      ],
    });
  }
  return tasks;
}

function findConflicts(tasks: Task[], ruleset: RuleSet, views: TreeView[], from: ISODate): Conflict[] {
  const conflicts: Conflict[] = [];
  const kindOfRule = new Map(ruleset.rules.map((r) => [r.name, r.kind]));
  for (const view of views) {
    for (const [kind, spacing] of Object.entries(ruleset.spacing)) {
      const items: { label: string; date: ISODate }[] = [];
      // Recent work already done counts too.
      for (const e of view.events) {
        if (e.type === "done" && kindOfRule.get(e.rule) === kind && e.date >= addDays(from, -spacing))
          items.push({ label: `${e.rule} (done)`, date: e.date });
      }
      for (const t of tasks) if (t.tree === view.tree.id && t.kind === kind) items.push({ label: t.rule, date: t.due });
      items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.label.localeCompare(b.label)));
      for (let i = 1; i < items.length; i++) {
        const gap = daysBetween(items[i - 1].date, items[i].date);
        if (gap < spacing)
          conflicts.push({ tree: view.tree.id, kind, first: items[i - 1], second: items[i], gap, spacing });
      }
    }
  }
  return conflicts;
}

/**
 * Build the care plan: every task due from `from` for `days` days, plus
 * overdue ones, for every tree and rule, with the reasons behind each date.
 * The result depends only on the inputs (no clock, no randomness).
 */
export function plan(orchard: Orchard, ruleset: RuleSet, opt: PlanOptions): Plan {
  const to = addDays(opt.from, opt.days);
  const views = [...orchard.trees]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((t) => new TreeView(t, orchard.events));
  const tasks: Task[] = [];
  for (const view of views) {
    for (const rule of ruleset.rules) {
      if (rule.trigger.type === "every") tasks.push(...planEvery(rule as Rule & { trigger: { type: "every" } }, view, opt, to));
      else tasks.push(...planAfter(rule as Rule & { trigger: { type: "after" } }, view, opt, to));
    }
  }
  tasks.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.id.localeCompare(b.id)));
  return { from: opt.from, to, tasks, conflicts: findConflicts(tasks, ruleset, views, opt.from) };
}

export interface PlanDiff {
  added: Task[];
  removed: Task[];
  moved: { before: Task; after: Task }[];
}

/** Compare two plans by task id, e.g. to update a calendar without duplicates. */
export function diffPlans(before: Plan, after: Plan): PlanDiff {
  const a = new Map(before.tasks.map((t) => [t.id, t]));
  const b = new Map(after.tasks.map((t) => [t.id, t]));
  const diff: PlanDiff = { added: [], removed: [], moved: [] };
  for (const [id, t] of b) {
    const old = a.get(id);
    if (!old) diff.added.push(t);
    else if (old.due !== t.due || old.until !== t.until) diff.moved.push({ before: old, after: t });
  }
  for (const [id, t] of a) if (!b.has(id)) diff.removed.push(t);
  return diff;
}
