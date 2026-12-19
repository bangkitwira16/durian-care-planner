# Durian Care Planner

A care-plan engine for small durian orchards. The grower writes their own care
rules in a small text format; the engine turns them, together with a log of what
was done and when trees flowered, into a schedule for every tree. Each task says
why it falls on its date. The plan flags fertilizer jobs that are too close
together and exports to any phone or desktop calendar as an `.ics` file.

Requires Node 22+.

```bash
npm install
npm test          # build and run the engine tests
npm run demo      # plan the sample orchard with explanations
npm run web       # web app at http://127.0.0.1:5173
```

CLI:

```bash
node apps/cli/dist/index.js --orchard sample/orchard.json --rules sample/durian.rules \
  --from 2026-12-19 --days 120 --explain --ics plan.ics
```

## Care rules

```
spacing fertilize 14d          # two fertilizer jobs on one tree: at least 14 days apart

rule "NPK 16-16-16"
  task fertilize
  when stage vegetative        # until the first flowering is logged
  when age ..3y
  every 30d
  window 7d                    # still on time up to 7 days late
  note "Amount per tree: write your own"

rule "Perkiraan panen"
  task harvest
  after flowering +100d..+120d
```

Durations: `d` days, `w` weeks, `m` 30-day months, `y` 365 days. Events a rule can
follow: `planted`, `flowering`, `fruit-set`, `harvest`. The intervals in
`sample/durian.rules` are placeholders that show the format, not advice.

## Layout

- `packages/engine`: rule parser, per-tree scheduler with explanations, spacing
  conflicts, plan diff by stable task id, iCalendar export, tests
- `apps/cli`: command-line planner
- `apps/web`: Vite + TypeScript app to log work from a phone, edit rules, see the
  plan by week and download the calendar
- `sample`: a made-up orchard and example rules

## How the scheduler works today

- A recurring task is due its interval after it was last logged as done. A rule
  never logged is due from today.
- Age and stage conditions are checked on each due date. A tree becomes
  generative at its first logged flowering.
- An overdue task is reported once, and later ones count from today.
- Task ids stay the same when a date moves (`tree/rule/occurrence`), so
  calendar events update instead of duplicating.
- Output is deterministic: same inputs, same plan, in any input order.

## Planned work

- Incremental re-planning when one event is logged, checked against a full recompute
- Calendar sync that applies a plan diff to an existing calendar
- Harvest window estimates from the grower's own flowering-to-harvest history
- Labour and weather constraints (no fertilizing in heavy rain, limited working days)
- Storage in SQLite and multi-orchard support

All data in this repository is made up. Licensed under MIT.
