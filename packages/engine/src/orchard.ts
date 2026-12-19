import { parseDate, type ISODate } from "./dates.js";

/** One tree in the orchard. */
export interface Tree {
  id: string;
  label?: string;
  block?: string;
  planted: ISODate;
}

/**
 * Something that happened in the orchard, logged by the grower.
 * "done" marks a rule's task as carried out; the others are growth events.
 */
export type OrchardEvent =
  | { tree: string; date: ISODate; type: "done"; rule: string; note?: string }
  | { tree: string; date: ISODate; type: "flowering" | "fruit-set" | "harvest"; note?: string };

export interface Orchard {
  name: string;
  trees: Tree[];
  events: OrchardEvent[];
}

/** Check an orchard file and throw a readable error for the first problem. */
export function validateOrchard(data: unknown): Orchard {
  const o = data as Orchard;
  if (!o || typeof o !== "object") throw new Error("orchard must be an object");
  if (!Array.isArray(o.trees) || !Array.isArray(o.events)) throw new Error("orchard needs trees[] and events[]");
  const ids = new Set<string>();
  for (const t of o.trees) {
    if (!t.id) throw new Error("every tree needs an id");
    if (ids.has(t.id)) throw new Error(`duplicate tree id "${t.id}"`);
    ids.add(t.id);
    parseDate(t.planted);
  }
  for (const e of o.events) {
    if (!ids.has(e.tree)) throw new Error(`event on unknown tree "${e.tree}"`);
    parseDate(e.date);
    if (!["done", "flowering", "fruit-set", "harvest"].includes(e.type)) throw new Error(`unknown event type "${e.type}"`);
    if (e.type === "done" && !e.rule) throw new Error(`"done" event on ${e.tree} ${e.date} needs a rule name`);
  }
  return { name: o.name ?? "Orchard", trees: o.trees, events: o.events };
}
