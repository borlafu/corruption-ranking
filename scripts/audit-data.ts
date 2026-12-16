import { checkGraph } from "../src/lib/load";
import { suspects } from "../src/lib/records";
import { normalize, type Cause, type Crime, type Suspect } from "../src/lib/schema";

// Consistency warnings the schema cannot turn into errors: each is a reason to re-check a record
// against its sources, not proof that it is wrong. Never fails; `validate-data` is the gate.

const STALE_APPEAL_YEARS = 3;
const LONG_OPEN_YEARS = 10;
const OFFICIAL_SOURCE = /\/\/(www\.)?(poderjudicial\.es|boe\.es|fiscal\.es|tribunalconstitucional\.es)\//;
const GAZETTE = /\/\/(www\.)?boe\.es\//;

const today = new Date().toISOString().slice(0, 10);
const yearsAgo = (years: number) => `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
const has = (s: Suspect, status: Cause["status"]) => s.causes.some((c) => c.status === status);

/** Crimes a summary can name, by the wording summaries use. Only the unambiguous ones. */
const CRIME_WORDING: [Crime, RegExp][] = [
  ["cohecho", /cohecho/],
  ["malversación", /malvers/],
  ["prevaricación", /prevaric/],
  ["blanqueo de capitales", /blanqueo/],
  ["tráfico de influencias", /trafico de influencias/],
  ["falsedad documental", /falsedad/],
  ["fraude a la Hacienda Pública", /delito fiscal|fraude fiscal|hacienda publica/],
  ["apropiación indebida", /apropiacion indebida/],
  ["estafa", /estafa/],
];

type Check = { label: string; flags: (s: Suspect, text: string) => string[] };

const CHECKS: Check[] = [
  {
    label: "summary says procesado or juicio oral, status is investigado",
    flags: (s, text) => (/procesad|apertura de juicio oral|banquillo/.test(text) && s.causes.every((c) => c.status === "investigado") ? [""] : []),
  },
  {
    label: "summary says firme, a sentence is stored as not firm",
    flags: (s, text) => (/\bfirme\b/.test(text) && !/no (es )?firme/.test(text) && s.causes.some((c) => c.sentence?.firm === false) ? [""] : []),
  },
  {
    label: `sentence not firm for over ${STALE_APPEAL_YEARS} years`,
    flags: (s) => (s.death ? [] : s.causes).filter((c) => c.sentence && !c.sentence.firm && c.sentence.date < yearsAgo(STALE_APPEAL_YEARS)).map((c) => `${c.name} ${c.sentence!.date}`),
  },
  {
    label: `cause open for over ${LONG_OPEN_YEARS} years`,
    flags: (s) => (!has(s, "condenado") && (has(s, "investigado") || has(s, "procesado")) && String(s.startYear) < yearsAgo(LONG_OPEN_YEARS).slice(0, 4) ? [String(s.startYear)] : []),
  },
  {
    label: "sentence dated before the year the person entered the cause",
    flags: (s) => s.causes.filter((c) => c.sentence && Number(c.sentence.date.slice(0, 4)) < s.startYear).map((c) => `${c.name} ${c.sentence!.date} < ${s.startYear}`),
  },
  {
    label: "summary names a crime that is not in charges",
    flags: (s, text) => CRIME_WORDING.filter(([crime, wording]) => wording.test(text) && !s.causes.some((c) => c.charges.includes(crime))).map(([crime]) => crime),
  },
  {
    label: "conviction with no official source (poderjudicial.es, BOE)",
    flags: (s) => (has(s, "condenado") && !s.sourceUrls.some((u) => OFFICIAL_SOURCE.test(u)) ? [""] : []),
  },
  {
    label: "indulto with no BOE source",
    flags: (s) => (s.causes.some((c) => c.clemency?.some((k) => k.kind === "indulto")) && !s.sourceUrls.some((u) => GAZETTE.test(u)) ? [""] : []),
  },
  { label: "single source", flags: (s) => (s.sourceUrls.length === 1 ? [""] : []) },
  { label: "category partido with no party", flags: (s) => (s.categories.includes("partido") && !s.party ? [""] : []) },
];

const flagged = new Map<number, string[]>();
for (const check of CHECKS) {
  const hits = suspects.flatMap((s) => check.flags(s, normalize(s.summary ?? "")).map((detail) => ({ s, detail })));
  console.log(`\n${check.label}: ${new Set(hits.map((h) => h.s.id)).size}`);
  for (const { s, detail } of hits) {
    console.log(`  ${s.id} ${s.suspect}${detail ? ` (${detail})` : ""}`);
    flagged.set(s.id, [...(flagged.get(s.id) ?? []), check.label]);
  }
}

// The worklist for a fact-check pass: research is per cause, so group the flagged records that way.
const byCause = new Map<string, Set<number>>();
for (const s of suspects.filter((x) => flagged.has(x.id)))
  for (const c of s.causes) byCause.set(c.name, (byCause.get(c.name) ?? new Set()).add(s.id));
console.log(`\nflagged records by cause (${flagged.size} records, ${byCause.size} causes):`);
for (const [name, ids] of [...byCause].sort((a, b) => b[1].size - a[1].size)) console.log(`  ${name}: ${[...ids].join(", ")}`);

const graph = checkGraph().value;
const acts = graph?.causes.flatMap((c) => c.acts) ?? [];
console.log(`\nacts not yet verified: ${acts.filter((a) => !a.verified).length} of ${acts.length}`);
console.log(`causes with no amount: ${graph?.causes.filter((c) => c.amount === undefined).length} of ${graph?.causes.length}`);
