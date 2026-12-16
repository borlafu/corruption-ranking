import { strict as assert } from "node:assert";
import * as fs from "node:fs";
import * as path from "node:path";
import { slug } from "../src/lib/filters";
import type { Act, CauseFile, Effect, Person } from "../src/lib/graph";
import { DATA_DIR, checkGraph, checkSuspects } from "../src/lib/load";
import { ChangelogSchema, DataSchema, type Cause, type Suspect } from "../src/lib/schema";
import changelogData from "../src/lib/changelog.json";
import data from "../src/lib/data.json";

// One-off: turns the per-person data.json into the graph under src/lib/data, then proves the
// graph compiles back to the same records. Deleted, with data.json, once that has shipped.

/** Spellings of one court that the old free-text field let drift apart. */
const COURT_NAME: Record<string, string> = {
  "Audiencia de Barcelona": "Audiencia Provincial de Barcelona",
  "Audiencia Provincial de las Illes Balears": "Audiencia Provincial de Illes Balears",
  "Tribunal Supremo (Sala II)": "Tribunal Supremo",
  "Juzgado de Instrucción 2 de Cádiz": "Juzgado de Instrucción nº 2 de Cádiz",
  "Juzgado de Instrucción 8 de Murcia": "Juzgado de Instrucción nº 8 de Murcia",
  "Juzgado de lo Penal 13 de Sevilla": "Juzgado de lo Penal nº 13 de Sevilla",
  "Juzgado de Instrucción nº 19 de València": "Juzgado de Instrucción nº 19 de Valencia",
};
const courtName = (name: string): string => COURT_NAME[name] ?? name;

const TERMINAL: Record<Exclude<Cause["status"], "investigado">, Act["type"]> = {
  procesado: "procesamiento",
  condenado: "sentencia",
  absuelto: "sentencia",
  sobreseido: "sobreseimiento",
};

const suspects = DataSchema.parse(data);
const changelog = ChangelogSchema.parse(changelogData);

type Draft = { rank: number; act: Act };
const causes = new Map<string, { file: CauseFile; drafts: Map<string, Draft> }>();
const courts = new Map<string, string>();

/** Adds the effect to the cause's act of that type, date and court, creating the act when new. */
function addEffect(cause: Cause, rank: number, head: Pick<Act, "type" | "date" | "court">, effect: Effect, keyExtra = "") {
  const id = slug(cause.name);
  const entry = causes.get(id) ?? { file: { id, name: cause.name, ...(cause.amount !== undefined && { amount: cause.amount }), acts: [] }, drafts: new Map() };
  causes.set(id, entry);
  const key = [rank, head.type, head.date, head.court, keyExtra].join("|");
  const draft = entry.drafts.get(key) ?? { rank, act: { ...head, sources: [], verified: false, effects: [] } };
  entry.drafts.set(key, draft);
  draft.act.effects.push(effect);
}

function migrateCause(s: Suspect, cause: Cause) {
  const court = s.court ? slug(courtName(s.court)) : undefined;
  if (s.court && court) courts.set(court, courtName(s.court));
  // The old `court` is the one of the last ruling, so it goes on the person's last status-bearing act.
  const open = cause.status === "investigado";
  addEffect(cause, 0, { type: "imputacion", date: String(s.startYear), ...(open && court && { court }) }, { person: s.id, charges: cause.charges });
  if (cause.status !== "investigado") {
    const { date, firm, ...penalty } = cause.sentence ?? {};
    const stated = cause.status === "condenado" || cause.status === "absuelto";
    addEffect(
      cause,
      1,
      { type: TERMINAL[cause.status], ...(date && { date }), ...(court && { court }) },
      {
        person: s.id,
        ...(stated && { status: cause.status }),
        ...(cause.convictions && { convictions: cause.convictions }),
        ...(cause.sentence && { penalty, firm }),
      },
      // An undated acquittal is not the ruling that convicted someone else.
      cause.status,
    );
  }
  for (const measure of cause.clemency ?? [])
    addEffect(
      cause,
      2,
      { type: measure.kind === "indulto" ? "indulto" : "amnistia", date: measure.date },
      { person: s.id, ...(measure.scope && { scope: measure.scope }) },
    );
}

for (const s of suspects) for (const cause of s.causes) migrateCause(s, cause);

const people: Person[] = suspects.map((s) => ({
  id: s.id,
  name: s.suspect,
  title: s.title,
  categories: s.categories,
  ...(s.party && { party: { id: s.party } }),
  causes: s.causes.map((c) => slug(c.name)),
  ...(s.summary && { summary: s.summary }),
  sourceUrls: s.sourceUrls,
}));

/** Entry acts, then rulings, then clemency; by date inside each, undated last. */
const ordered = (drafts: Map<string, Draft>): Act[] =>
  [...drafts.values()]
    .sort((a, b) => a.rank - b.rank || (a.act.date ?? "9999").localeCompare(b.act.date ?? "9999"))
    .map(({ act }) => (act.sources.length > 0 ? act : ({ ...act, sources: undefined } as unknown as Act)));

const write = (file: string, value: unknown) => fs.writeFileSync(path.join(DATA_DIR, file), `${JSON.stringify(value, null, 2)}\n`);

fs.rmSync(path.join(DATA_DIR, "causes"), { recursive: true, force: true });
fs.mkdirSync(path.join(DATA_DIR, "causes"), { recursive: true });
write("people.json", people);
write("courts.json", [...courts].map(([id, name]) => ({ id, name })).sort((a, b) => a.id.localeCompare(b.id)));
for (const [id, { file, drafts }] of causes) write(`causes/${id}.json`, { ...file, acts: ordered(drafts) });

// Round trip: the graph must compile back to data.json, but for the two documented differences.
const graph = checkGraph();
assert.deepEqual(graph.issues, []);
const compiled = checkSuspects(graph.value!, changelog);
assert.deepEqual(compiled.issues, []);

const newestChange = (id: number) => changelog.find((e) => e.changes.some((c) => c.ids.includes(id)))?.date;
const expected = suspects.map((s) => ({ ...s, ...(s.court && { court: courtName(s.court) }), lastUpdated: newestChange(s.id) }));
assert.deepEqual(compiled.value, expected);

const renamed = suspects.filter((s) => s.court && courtName(s.court) !== s.court);
const redated = suspects.filter((s) => newestChange(s.id) !== s.lastUpdated);
const acts = [...causes.values()].reduce((n, c) => n + c.drafts.size, 0);
console.log(`graph written: ${people.length} people, ${causes.size} causes, ${courts.size} courts, ${acts} acts`);
console.log(`round trip OK. Differences from data.json:`);
console.log(`  court spelling unified on ${renamed.length} records: ${[...new Set(renamed.map((s) => `${s.court} -> ${courtName(s.court!)}`))].join("; ")}`);
console.log(`  lastUpdated now the newest changelog entry on ${redated.length} records: ${redated.map((s) => `${s.id} ${s.lastUpdated} -> ${newestChange(s.id)}`).join("; ")}`);
