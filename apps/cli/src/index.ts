#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { parseRules, plan, toICS, validateOrchard, RuleError } from "@durian/engine";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const has = (name: string) => process.argv.includes(`--${name}`);

const orchardPath = arg("orchard");
const rulesPath = arg("rules");
if (!orchardPath || !rulesPath || has("help")) {
  console.log(`Usage: durian-plan --orchard <orchard.json> --rules <file.rules> [options]

  --from YYYY-MM-DD   first day of the plan (default: today, UTC)
  --days N            days to plan ahead (default: 90)
  --ics <file>        also write the plan as a calendar file
  --explain           show why each task falls on its date`);
  process.exit(orchardPath && rulesPath ? 0 : 1);
}

try {
  const orchard = validateOrchard(JSON.parse(readFileSync(orchardPath, "utf8")));
  const rules = parseRules(readFileSync(rulesPath, "utf8"));
  const from = arg("from") ?? new Date().toISOString().slice(0, 10);
  const result = plan(orchard, rules, { from, days: Number(arg("days") ?? 90) });

  console.log(`${orchard.name}: ${result.tasks.length} tasks from ${result.from} to ${result.to}\n`);
  for (const t of result.tasks) {
    const flag = t.status === "overdue" ? "OVERDUE " : t.status === "due" ? "DUE     " : "        ";
    const range = t.until !== t.due ? ` .. ${t.until}` : "";
    console.log(`${flag}${t.due}${range.padEnd(14)} ${t.tree.padEnd(4)} ${t.rule}`);
    if (has("explain")) for (const w of t.why) console.log(`           - ${w}`);
  }
  if (result.conflicts.length) {
    console.log("\nConflicts:");
    for (const c of result.conflicts)
      console.log(`  ${c.tree}: ${c.first.label} (${c.first.date}) and ${c.second.label} (${c.second.date}) are ${c.gap} days apart; ${c.kind} needs ${c.spacing}`);
  }
  const ics = arg("ics");
  if (ics) {
    writeFileSync(ics, toICS(result, { name: orchard.name }));
    console.log(`\nCalendar written to ${ics}`);
  }
} catch (e) {
  console.error(e instanceof RuleError ? `rules: ${e.message}` : (e as Error).message);
  process.exit(1);
}
