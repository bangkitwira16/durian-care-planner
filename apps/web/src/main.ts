/// <reference types="vite/client" />
import { parseRules, plan, toICS, validateOrchard, type Orchard, type OrchardEvent, type RuleSet, type Task } from "@durian/engine";
import sampleRules from "../../../sample/durian.rules?raw";
import sampleOrchard from "../../../sample/orchard.json";

const STORE = "durian-care-planner";
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

interface Saved {
  orchard: Orchard;
  rules: string;
}

function load(): Saved {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return JSON.parse(raw) as Saved;
  } catch {
    // Storage can be unavailable; fall back to the sample.
  }
  return { orchard: validateOrchard(sampleOrchard), rules: sampleRules };
}

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(state));
  } catch {
    // Not fatal: the page still works for this visit.
  }
}

const state = load();
let ruleset: RuleSet = parseRules(state.rules);
const today = new Date().toISOString().slice(0, 10);

function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

function taskItem(t: Task): HTMLLIElement {
  const li = document.createElement("li");
  li.className = `task ${t.status}`;
  const head = document.createElement("div");
  head.className = "task-head";
  const date = document.createElement("span");
  date.className = "date";
  date.textContent = t.due === t.until ? t.due : `${t.due} → ${t.until}`;
  const title = document.createElement("strong");
  title.textContent = `${t.tree} · ${t.rule}`;
  const badge = document.createElement("span");
  badge.className = "badge";
  badge.textContent = t.status;
  head.append(date, title, badge);
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "Why this date?";
  const ul = document.createElement("ul");
  for (const w of [t.note, ...t.why].filter(Boolean) as string[]) {
    const item = document.createElement("li");
    item.textContent = w;
    ul.append(item);
  }
  details.append(summary, ul);
  li.append(head, details);
  return li;
}

function render() {
  const from = $<HTMLInputElement>("from").value || today;
  const days = Number($<HTMLInputElement>("days").value) || 90;
  const result = plan(state.orchard, ruleset, { from, days });

  const planEl = $("plan");
  planEl.replaceChildren();
  let currentWeek = "";
  let list: HTMLUListElement | null = null;
  for (const t of result.tasks) {
    const w = t.status === "overdue" ? "Overdue" : `Week of ${weekStart(t.due)}`;
    if (w !== currentWeek) {
      currentWeek = w;
      const h = document.createElement("h3");
      h.textContent = w;
      list = document.createElement("ul");
      list.className = "tasks";
      planEl.append(h, list);
    }
    list!.append(taskItem(t));
  }
  if (!result.tasks.length) planEl.textContent = "Nothing to do in this period.";

  const conflicts = $("conflicts");
  conflicts.replaceChildren(
    ...result.conflicts.map((c) => {
      const li = document.createElement("li");
      li.textContent = `${c.tree}: ${c.first.label} (${c.first.date}) and ${c.second.label} (${c.second.date}) are ${c.gap} days apart; ${c.kind} needs ${c.spacing}.`;
      return li;
    }),
  );

  // Log, newest first.
  const events = $("events");
  events.replaceChildren(
    ...[...state.orchard.events]
      .map((e, i) => ({ e, i }))
      .sort((a, b) => (a.e.date < b.e.date ? 1 : -1))
      .map(({ e, i }) => {
        const li = document.createElement("li");
        li.textContent = `${e.date} · ${e.tree} · ${e.type === "done" ? `done: ${e.rule}` : e.type} `;
        const del = document.createElement("button");
        del.textContent = "Remove";
        del.addEventListener("click", () => {
          state.orchard.events.splice(i, 1);
          save();
          render();
        });
        li.append(del);
        return li;
      }),
  );

  // Rule choices for the log form.
  const ruleSelect = $<HTMLSelectElement>("log-rule");
  const chosen = ruleSelect.value;
  ruleSelect.replaceChildren(...ruleset.rules.map((r) => new Option(r.name, r.name)));
  if (ruleset.rules.some((r) => r.name === chosen)) ruleSelect.value = chosen;

  lastPlan = result;
}

let lastPlan = plan(state.orchard, ruleset, { from: today, days: 90 });

// Form setup.
$<HTMLSelectElement>("log-tree").replaceChildren(
  ...state.orchard.trees.map((t) => new Option(`${t.id}${t.label ? ` (${t.label})` : ""}`, t.id)),
);
$<HTMLInputElement>("log-date").value = today;
$<HTMLInputElement>("from").value = today;
$<HTMLSelectElement>("log-type").addEventListener("change", (e) => {
  $("log-rule-wrap").hidden = (e.target as HTMLSelectElement).value !== "done";
});
$<HTMLFormElement>("log").addEventListener("submit", (e) => {
  e.preventDefault();
  const type = $<HTMLSelectElement>("log-type").value as OrchardEvent["type"];
  const base = { tree: $<HTMLSelectElement>("log-tree").value, date: $<HTMLInputElement>("log-date").value };
  const event: OrchardEvent =
    type === "done" ? { ...base, type, rule: $<HTMLSelectElement>("log-rule").value } : { ...base, type };
  state.orchard.events.push(event);
  save();
  render();
});
$<HTMLInputElement>("from").addEventListener("change", render);
$<HTMLInputElement>("days").addEventListener("change", render);
$("download").addEventListener("click", () => {
  const blob = new Blob([toICS(lastPlan, { name: state.orchard.name })], { type: "text/calendar" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "durian-care-plan.ics";
  a.click();
  URL.revokeObjectURL(a.href);
});

const rulesBox = $<HTMLTextAreaElement>("rules");
rulesBox.value = state.rules;
rulesBox.addEventListener("input", () => {
  try {
    ruleset = parseRules(rulesBox.value);
    state.rules = rulesBox.value;
    $("rules-error").textContent = "";
    save();
    render();
  } catch (err) {
    $("rules-error").textContent = (err as Error).message;
  }
});

render();
