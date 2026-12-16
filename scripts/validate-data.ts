import * as fs from "fs";
import * as path from "path";
import { checkGraph, checkSuspects } from "../src/lib/load";
import { ChangelogSchema, changelogIssues } from "../src/lib/schema";
import { slugCollisions } from "../src/lib/suspects";

const CHANGELOG_PATH = path.join(__dirname, "../src/lib/changelog.json");

function fail(what: string, issues: string[]): never {
  console.error(`${what} failed validation (${issues.length} issue(s)):`);
  for (const message of issues) console.error(`  ${message}`);
  process.exit(1);
}

// The changelog first: a record's `lastUpdated` is derived from it.
const log = ChangelogSchema.safeParse(JSON.parse(fs.readFileSync(CHANGELOG_PATH, "utf-8")));
if (!log.success) fail("changelog.json", log.error.issues.map((i) => `${i.path.join(".") || "<root>"}: ${i.message}`));

const graph = checkGraph();
if (!graph.value || graph.issues.length) fail("src/lib/data", graph.issues);
const acts = graph.value.causes.flatMap((c) => c.acts);
console.log(
  `graph OK (${graph.value.people.length} people, ${graph.value.causes.length} causes, ${graph.value.courts.length} courts, ` +
    `${acts.length} acts, ${acts.filter((a) => !a.verified).length} not yet verified)`,
);

const records = checkSuspects(graph.value, log.data);
if (!records.value) fail("compiled records", records.issues);
// Two names can normalize apart and still slug alike ("José Luis" / "José-Luis"), which would
// collide on /sospechoso/<slug>. The schema cannot see it; the build must not ship it.
const clashes = slugCollisions(records.value);
if (clashes.length) fail("suspect slugs (collisions)", clashes);
console.log(`records OK (${records.value.length})`);

const logIssues = changelogIssues(log.data, records.value);
if (logIssues.length) fail("changelog.json", logIssues);
console.log(`changelog.json OK (${log.data.length} entries)`);
