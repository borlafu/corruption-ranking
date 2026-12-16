import * as fs from "node:fs";
import * as path from "node:path";
import { GraphSchema, compile, graphIssues, type Graph } from "@/lib/graph";
import { DataSchema, type ChangelogEntry, type Suspect } from "@/lib/schema";

/** Where the stored model lives: people.json, courts.json and causes/<id>.json. */
export const DATA_DIR = path.join(process.cwd(), "src/lib/data");

/** Parses one data file; a syntax error names the file, which `JSON.parse` alone does not. */
function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf-8"));
  } catch (error) {
    throw new Error(`src/lib/data/${file}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

type Checked<T> = { value?: T; issues: string[] };

/** Reads and validates the stored files. `value` is set only when the schema parsed. */
export function checkGraph(): Checked<Graph> {
  const files = fs.readdirSync(path.join(DATA_DIR, "causes")).filter((f) => f.endsWith(".json")).sort();
  const parsed = GraphSchema.safeParse({
    people: readJson("people.json"),
    courts: readJson("courts.json"),
    causes: files.map((f) => readJson(`causes/${f}`)),
  });
  // Name the file, not the array index, so the message says where to edit.
  const where = ([root, index, ...rest]: PropertyKey[]) =>
    root === "causes" && typeof index === "number" ? `causes/${files[index]} ${rest.join(".")}` : [root, index, ...rest].join(".");
  if (!parsed.success) return { issues: parsed.error.issues.map((i) => `${where(i.path)}: ${i.message}`) };
  const misnamed = files.flatMap((f, i) => {
    const expected = `${parsed.data.causes[i].id}.json`;
    return f === expected ? [] : [`causes/${f} must be named ${expected}, after its id`];
  });
  return { value: parsed.data, issues: [...misnamed, ...graphIssues(parsed.data)] };
}

/** The graph compiled into the per-person records and checked against the site's schema. */
export function checkSuspects(graph: Graph, changelog: ChangelogEntry[]): Checked<Suspect[]> {
  const compiled = compile(graph, changelog);
  const parsed = DataSchema.safeParse(compiled);
  if (parsed.success) return { value: parsed.data, issues: [] };
  const where = ([index, ...rest]: PropertyKey[]) =>
    typeof index === "number" ? `${compiled[index].suspect} (id ${compiled[index].id}) ${rest.join(".")}` : "records";
  return { issues: parsed.error.issues.map((i) => `${where(i.path)}: ${i.message}`) };
}

/** The stored graph and its records, or an error listing every issue. `validate-data` prints the same issues one per line. */
export function loadData(changelog: ChangelogEntry[]): { graph: Graph; suspects: Suspect[] } {
  const graph = checkGraph();
  const suspects = graph.value && graph.issues.length === 0 ? checkSuspects(graph.value, changelog) : undefined;
  const issues = [...graph.issues, ...(suspects?.issues ?? [])];
  if (!graph.value || !suspects?.value || issues.length > 0) throw new Error(`src/lib/data failed validation:\n  ${issues.join("\n  ")}`);
  return { graph: graph.value, suspects: suspects.value };
}
