import * as fs from "fs";
import * as path from "path";
import { DataSchema } from "../src/lib/schema";
import { causePath, partyPath, suspectPath } from "../src/lib/suspects";
import data from "../src/lib/data.json";

// Runs at the end of `npm run build`. The root prerenders only the table's first rows, so its
// indexes are what link every suspect, cause and party page from static HTML. Fail if one is missing.
const html = fs.readFileSync(path.join(__dirname, "../out/index.html"), "utf-8");
const suspects = DataSchema.parse(data);
const paths = new Set([
  ...suspects.map((s) => suspectPath(s.suspect)),
  ...suspects.flatMap((s) => s.causes.map((c) => causePath(c.name))),
  ...suspects.flatMap((s) => (s.party ? [partyPath(s.party)] : [])),
]);
const missing = [...paths].filter((p) => !html.includes(`href="${p}"`));
if (missing.length) {
  console.error(`out/index.html links ${paths.size - missing.length} of ${paths.size} pages; missing:`);
  for (const p of missing) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`out/index.html links all ${paths.size} suspect, cause and party pages`);
