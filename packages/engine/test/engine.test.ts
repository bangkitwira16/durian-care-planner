import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addDays, diffPlans, parseRules, plan, RuleError, toICS, validateOrchard, type Orchard } from "../src/index.js";

const RULES = `
spacing fertilize 14d

rule "NPK"
  task fertilize
  when stage vegetative
  when age ..3y
  every 30d
  window 7d

rule "Kalium"
  task fertilize
  when stage generative
  after flowering +30d
  window 7d

rule "Harvest"
  task harvest
  after flowering +100d..+120d
`;

const rules = parseRules(RULES);
const FROM = "2026-12-19";

function orchard(events: Orchard["events"] = [], planted = "2025-06-10"): Orchard {
  return { name: "test", trees: [{ id: "T1", planted }], events };
}

// ---- rule language ----

test("parses rules, triggers, windows and spacing", () => {
  assert.equal(rules.rules.length, 3);
  assert.deepEqual(rules.spacing, { fertilize: 14 });
  const npk = rules.rules[0];
  assert.deepEqual(npk.trigger, { type: "every", days: 30 });
  assert.deepEqual(npk.age, { min: undefined, max: 3 * 365 });
  assert.equal(npk.window, 7);
  const harvest = rules.rules[2];
  assert.deepEqual(harvest.trigger, { type: "after", event: "flowering", from: 100, to: 120 });
  assert.equal(harvest.window, 20, "an offset range becomes the window");
});

test("the sample rules file parses", () => {
  const sample = parseRules(readFileSync(new URL("../../../../sample/durian.rules", import.meta.url), "utf8"));
  assert.ok(sample.rules.length >= 4);
});

test("rule errors carry line numbers", () => {
  assert.throws(() => parseRules('rule "x"\n  task fertilize\n  every 3q'), (e: unknown) => e instanceof RuleError && e.line === 3);
  assert.throws(() => parseRules('rule "x"\n  task fertilize'), /needs "every" or "after"/);
  assert.throws(() => parseRules('rule "x"\n  task t\n  every 1d\nrule "x"\n  task t\n  every 1d'), /duplicate/);
  assert.throws(() => parseRules('rule "x"\n  task t\n  after rain +1d'), /after needs an event/);
});

// ---- scheduling ----

test("a recurring task follows the last time it was done", () => {
  const p = plan(orchard([{ tree: "T1", date: "2026-12-01", type: "done", rule: "NPK" }]), rules, { from: FROM, days: 60 });
  const npk = p.tasks.filter((t) => t.rule === "NPK").map((t) => t.due);
  assert.deepEqual(npk, ["2026-12-31", "2027-01-30"]);
});

test("a rule never logged as done is due today, not years ago", () => {
  const p = plan(orchard(), rules, { from: FROM, days: 10 });
  const first = p.tasks.find((t) => t.rule === "NPK")!;
  assert.equal(first.due, FROM);
  assert.equal(first.status, "due");
});

test("an overdue task is reported once and the next ones count from today", () => {
  const p = plan(orchard([{ tree: "T1", date: "2026-10-01", type: "done", rule: "NPK" }]), rules, { from: FROM, days: 40 });
  const npk = p.tasks.filter((t) => t.rule === "NPK");
  assert.equal(npk[0].status, "overdue");
  assert.equal(npk[0].due, "2026-10-31");
  assert.equal(npk[1].due, addDays(FROM, 30));
});

test("age limits stop a rule", () => {
  // Planted so the tree turns 3 years old during the plan.
  const planted = addDays(FROM, -3 * 365 + 20);
  const p = plan(orchard([], planted), rules, { from: FROM, days: 120 });
  const npk = p.tasks.filter((t) => t.rule === "NPK");
  assert.deepEqual(npk.map((t) => t.due), [FROM]);
});

test("flowering ends vegetative rules and starts generative ones", () => {
  const p = plan(orchard([{ tree: "T1", date: "2026-12-25", type: "flowering" }]), rules, { from: FROM, days: 150 });
  const npk = p.tasks.filter((t) => t.rule === "NPK");
  assert.ok(npk.every((t) => t.due < "2026-12-25"), "no vegetative NPK after flowering");
  const kalium = p.tasks.find((t) => t.rule === "Kalium")!;
  assert.equal(kalium.due, "2027-01-24");
  const harvest = p.tasks.find((t) => t.rule === "Harvest")!;
  assert.equal(harvest.due, "2027-04-04");
  assert.equal(harvest.until, "2027-04-24");
});

test("an event-based task disappears once it is done", () => {
  const events: Orchard["events"] = [
    { tree: "T1", date: "2026-11-01", type: "flowering" },
    { tree: "T1", date: "2026-12-02", type: "done", rule: "Kalium" },
  ];
  const p = plan(orchard(events), rules, { from: FROM, days: 150 });
  assert.equal(p.tasks.filter((t) => t.rule === "Kalium").length, 0);
});

test("every task explains itself", () => {
  const p = plan(orchard([{ tree: "T1", date: "2026-11-01", type: "flowering" }]), rules, { from: FROM, days: 150 });
  for (const t of p.tasks) assert.ok(t.why.length >= 2, t.id);
});

test("conflicts: two fertilizer jobs closer than the spacing", () => {
  const events: Orchard["events"] = [
    { tree: "T1", date: "2026-12-10", type: "done", rule: "NPK" },
    { tree: "T1", date: "2026-11-20", type: "flowering" },
  ];
  // Kalium falls on 2026-12-20, 10 days after NPK was done.
  const p = plan(orchard(events), rules, { from: FROM, days: 30 });
  assert.equal(p.conflicts.length, 1);
  assert.equal(p.conflicts[0].gap, 10);
});

test("the plan is deterministic and does not depend on input order", () => {
  const data = validateOrchard(JSON.parse(readFileSync(new URL("../../../../sample/orchard.json", import.meta.url), "utf8")));
  const a = plan(data, rules, { from: FROM, days: 365 });
  const shuffled: Orchard = { ...data, trees: [...data.trees].reverse(), events: [...data.events].reverse() };
  const b = plan(shuffled, rules, { from: FROM, days: 365 });
  assert.deepEqual(a, b);
});

test("logging work late moves later tasks under the same id", () => {
  const before = plan(orchard([{ tree: "T1", date: "2026-11-25", type: "done", rule: "NPK" }]), rules, { from: FROM, days: 90 });
  const after = plan(
    orchard([
      { tree: "T1", date: "2026-11-25", type: "done", rule: "NPK" },
      { tree: "T1", date: "2026-12-28", type: "done", rule: "NPK" },
    ]),
    rules,
    { from: FROM, days: 90 },
  );
  const diff = diffPlans(before, after);
  assert.deepEqual(diff.removed.map((t) => t.id), ["T1/NPK/2"]);
  assert.ok(diff.moved.some((m) => m.after.id === "T1/NPK/3" && m.after.due === "2027-01-27"));
});

// ---- calendar export ----

test("ics export: valid structure, folded lines, stable unique UIDs", () => {
  const p = plan(orchard([{ tree: "T1", date: "2026-11-01", type: "flowering" }]), rules, { from: FROM, days: 200 });
  const ics = toICS(p);
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  const lines = ics.split("\r\n");
  for (const l of lines) assert.ok(new TextEncoder().encode(l).length <= 75, `line too long: ${l}`);
  const uids = lines.filter((l) => l.startsWith("UID:"));
  assert.equal(uids.length, p.tasks.length);
  assert.equal(new Set(uids).size, uids.length);
  assert.equal(toICS(p), ics, "same plan, same file");
});

// ---- scale ----

test("scale: 500 trees with 5 years of records plan in under 2 seconds", () => {
  const trees = Array.from({ length: 500 }, (_, i) => ({ id: `T${String(i).padStart(3, "0")}`, planted: addDays("2021-01-01", i % 365) }));
  const events: Orchard["events"] = [];
  for (const t of trees) {
    for (let d = 0; d < 5 * 365; d += 30) events.push({ tree: t.id, date: addDays("2021-12-01", d + (Number(t.id.slice(1)) % 7)), type: "done", rule: "NPK" });
    events.push({ tree: t.id, date: addDays("2026-08-01", Number(t.id.slice(1)) % 90), type: "flowering" });
  }
  const start = performance.now();
  const p = plan({ name: "big", trees, events }, rules, { from: FROM, days: 365 });
  const ms = performance.now() - start;
  assert.ok(p.tasks.length > 0);
  assert.ok(ms < 2000, `took ${ms.toFixed(0)} ms`);
});
