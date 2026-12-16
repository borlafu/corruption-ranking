import { z } from "zod";
import { slug } from "@/lib/filters";
import {
  CATEGORIES,
  CRIMES,
  PARTIES,
  STATUSES,
  SentenceSchema,
  type CaseStatus,
  type Cause,
  type ChangelogEntry,
  type Clemency,
  type Crime,
  type Sentence,
  type Suspect,
} from "@/lib/schema";

/**
 * The stored model (`src/lib/data/`): people, courts and one file per cause, whose judicial acts
 * are the facts. Everything the site shows about a person in a cause — status, charges, sentence,
 * clemency, court, year — is derived from those acts by `compile`, never stored.
 */

/**
 * What a court or the government did in a cause. Add a value here rather than free text.
 * imputacion = named investigado by a court; procesamiento = auto de procesamiento or apertura de
 * juicio oral; recurso = ruling on an appeal (apelación, casación, amparo); firmeza = the sentence
 * becomes firm with no new ruling; extincion = liability extinguished (death).
 */
export const ACT_TYPES = [
  "imputacion",
  "procesamiento",
  "sentencia",
  "recurso",
  "firmeza",
  "sobreseimiento",
  "reapertura",
  "extincion",
  "indulto",
  "amnistia",
] as const;
export type ActType = (typeof ACT_TYPES)[number];

/** Status an act gives the people it names. Absent = the act states it per person, or moves none. */
const IMPLIED_STATUS: Partial<Record<ActType, CaseStatus>> = {
  imputacion: "investigado",
  reapertura: "investigado",
  procesamiento: "procesado",
  sobreseimiento: "sobreseido",
  extincion: "sobreseido",
};

/** Acts whose outcome differs per person, with the statuses each may state. */
const STATED_STATUS: Partial<Record<ActType, readonly CaseStatus[]>> = {
  sentencia: ["condenado", "absuelto"],
  recurso: STATUSES,
};

const CLEMENCY_KIND = { indulto: "indulto", amnistia: "amnistía" } as const satisfies Partial<Record<ActType, Clemency["kind"]>>;

const QUOTE_MAX = 200;
const httpsUrl = z.url({ protocol: /^https$/ });
const personId = z.number().int().positive();
/** ISO date cut to what is known: "2014", "2014-06" or "2014-06-03". */
const PartialDate = z.string().regex(/^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/);

export const EffectSchema = z.strictObject({
  person: personId,
  /** Only on a sentencia or recurso; every other act type implies it. */
  status: z.enum(STATUSES).optional(),
  /** Crimes this act charges the person with. A cause's charges are the union over its acts. */
  charges: z.array(z.enum(CRIMES)).min(1).optional(),
  convictions: z.array(z.enum(CRIMES)).min(1).optional(),
  penalty: SentenceSchema.omit({ date: true, firm: true }).optional(),
  /**
   * Only on a sentencia or recurso. false or absent beside a penalty = appeal pending; a later
   * recurso may state it alone. A firmeza act implies true.
   */
  firm: z.boolean().optional(),
  /** indulto only. */
  scope: z.enum(["total", "parcial"]).optional(),
});

export const ActSchema = z
  .strictObject({
    type: z.enum(ACT_TYPES),
    date: PartialDate.optional(),
    /** Court id from courts.json. */
    court: z.string().min(1).optional(),
    /** What backs this act. `quote` is a short verbatim passage of the source that states it. */
    sources: z.array(z.strictObject({ url: httpsUrl, quote: z.string().min(1).max(QUOTE_MAX).optional() })).default([]),
    /** false = carried over from the old per-person records and not yet re-checked against a source. */
    verified: z.boolean(),
    effects: z.array(EffectSchema).min(1),
  })
  .superRefine((a, ctx) => {
    const issue = (message: string, path: (string | number)[] = []) => ctx.addIssue({ code: "custom", message, path });
    if (a.verified && !a.date) issue("a verified act needs a date", ["date"]);
    if (a.verified && a.sources.length === 0) issue("a verified act needs a source", ["sources"]);
    const people = a.effects.map((e) => e.person);
    if (new Set(people).size !== people.length) issue("a person appears twice in one act", ["effects"]);
    const stated = STATED_STATUS[a.type];
    a.effects.forEach((e, i) => {
      const at = ["effects", i];
      if (stated && !e.status) issue(`a ${a.type} states each person's status`, at);
      if (stated && e.status && !stated.includes(e.status)) issue(`a ${a.type} cannot leave a person ${e.status}`, at);
      if (!stated && e.status) issue(`status is implied by a ${a.type}`, at);
      if (!stated && e.firm !== undefined) issue("firm is stated only on a sentencia or recurso; a firmeza implies it", at);
      if ((e.penalty || e.convictions) && e.status !== "condenado") issue("penalty and convictions need status condenado", at);
      if (e.scope && a.type !== "indulto") issue("scope applies to indultos only", at);
    });
  });

export const CauseFileSchema = z.strictObject({
  /** The `caso` filter's slug of `name`, and the file name. */
  id: z.string().min(1),
  /** Canonical case name ("Caso Koldo"). */
  name: z.string().min(1),
  /** Total EUR for the whole case. */
  amount: z.number().nonnegative().optional(),
  /** Oldest first. */
  acts: z.array(ActSchema).min(1),
});

export const PersonSchema = z.strictObject({
  id: personId,
  name: z.string().min(1),
  /** Role description shown under the name. */
  title: z.string().min(1),
  categories: z.array(z.enum(CATEGORIES)).min(1),
  /** Party the person belonged to when the facts occurred, with the proof the skill's criteria ask for. */
  party: z
    .strictObject({
      id: z.enum(PARTIES),
      evidence: z
        .strictObject({ criterion: z.number().int().min(1).max(5), url: httpsUrl, quote: z.string().min(1).max(QUOTE_MAX), date: PartialDate })
        .optional(),
    })
    .optional(),
  /** Cause ids in the order the site lists them. Must match the causes whose acts name the person. */
  causes: z.array(z.string().min(1)).min(1),
  summary: z.string().optional(),
  /** Sources not yet tied to one act. New facts cite theirs on the act instead. */
  sourceUrls: z.array(httpsUrl).optional(),
});

export const CourtSchema = z.strictObject({ id: z.string().min(1), name: z.string().min(1) });

export const GraphSchema = z.strictObject({
  people: z.array(PersonSchema),
  courts: z.array(CourtSchema),
  causes: z.array(CauseFileSchema),
});

export type Effect = z.infer<typeof EffectSchema>;
export type Act = z.infer<typeof ActSchema>;
export type CauseFile = z.infer<typeof CauseFileSchema>;
export type Person = z.infer<typeof PersonSchema>;
export type Graph = z.infer<typeof GraphSchema>;

const unique = <T,>(xs: T[]): T[] => [...new Set(xs)];
const dupes = <T,>(xs: T[]): T[] => unique(xs.filter((x, i) => xs.indexOf(x) !== i));

/** Cross-file rules the per-file schemas cannot see. Returns messages; empty = valid. */
export function graphIssues(g: Graph): string[] {
  const issues: string[] = [];
  dupes(g.people.map((p) => p.id)).forEach((id) => issues.push(`duplicate person id ${id}`));
  dupes(g.courts.map((c) => c.id)).forEach((id) => issues.push(`duplicate court id "${id}"`));
  dupes(g.causes.map((c) => c.id)).forEach((id) => issues.push(`duplicate cause id "${id}"`));

  const personIds = new Set(g.people.map((p) => p.id));
  const courtIds = new Set(g.courts.map((c) => c.id));
  const usedCourts = new Set<string>();
  const named = new Map<string, Set<number>>();
  for (const c of g.causes) {
    if (c.id !== slug(c.name)) issues.push(`cause id "${c.id}" must be "${slug(c.name)}", the slug of its name`);
    named.set(c.id, new Set(c.acts.flatMap((a) => a.effects.map((e) => e.person))));
    let newest = "";
    const standing = new Map<number, { status?: CaseStatus; sentenced: boolean }>();
    for (const a of c.acts) {
      for (const e of a.effects) {
        const was = standing.get(e.person) ?? { sentenced: false };
        const who = `cause "${c.id}": ${a.type} of person ${e.person}`;
        if (a.type === "imputacion" && was.status && was.status !== "investigado")
          issues.push(`${who}, who is already ${was.status}; a cause reopened against them is a reapertura`);
        if (!was.status && !e.status && !IMPLIED_STATUS[a.type]) issues.push(`${who} before any act gives them a status`);
        if ((a.type === "firmeza" || (e.firm !== undefined && !e.penalty)) && !was.sentenced) issues.push(`${who}, who has no sentence to make firm`);
        const status = e.status ?? IMPLIED_STATUS[a.type] ?? was.status;
        standing.set(e.person, { status, sentenced: status === "condenado" && (was.sentenced || Boolean(e.penalty)) });
      }
      if (a.court) usedCourts.add(a.court);
      if (a.court && !courtIds.has(a.court)) issues.push(`cause "${c.id}": unknown court "${a.court}"`);
      a.effects.filter((e) => !personIds.has(e.person)).forEach((e) => issues.push(`cause "${c.id}": unknown person ${e.person}`));
      // Unverified acts carry the old records' approximate years, so only verified ones are ordered.
      if (!a.verified || !a.date) continue;
      // Compared at the precision both share: "2014-06" does not come before "2014-06-03".
      const shared = Math.min(a.date.length, newest.length);
      if (a.date.slice(0, shared) < newest.slice(0, shared)) issues.push(`cause "${c.id}": acts must be oldest first (${a.type} ${a.date} after ${newest})`);
      newest = a.date;
    }
  }
  g.courts.filter((c) => !usedCourts.has(c.id)).forEach((c) => issues.push(`court "${c.id}" is not used by any act`));

  for (const p of g.people) {
    dupes(p.causes).forEach((id) => issues.push(`person ${p.id} lists cause "${id}" twice`));
    for (const id of p.causes) {
      if (!named.has(id)) issues.push(`person ${p.id}: unknown cause "${id}"`);
      else if (!named.get(id)!.has(p.id)) issues.push(`person ${p.id} lists cause "${id}" but none of its acts names them`);
    }
  }
  for (const [id, people] of named)
    for (const person of people)
      if (personIds.has(person) && !g.people.find((p) => p.id === person)!.causes.includes(id))
        issues.push(`cause "${id}" names person ${person}, who does not list it`);
  return issues;
}

type Link = { cause: Cause; startYear: number; court?: string; sourceUrls: string[] };

/**
 * One person's standing in one cause: its acts folded in order, each overriding what it restates.
 * ponytail: one line of acts per person per cause. Pieces of a macro-cause tried apart would
 * overwrite each other here; give a piece its own cause when its rulings must show side by side.
 */
function linkOf(cause: CauseFile, person: number, courtName: Map<string, string>): Link {
  let status: CaseStatus | undefined;
  let convictions: Crime[] | undefined;
  let sentence: Sentence | undefined;
  let court: string | undefined;
  let firstDate: string | undefined;
  const charges: Crime[] = [];
  const clemency: Clemency[] = [];
  const sourceUrls: string[] = [];

  for (const act of cause.acts) {
    const effect = act.effects.find((e) => e.person === person);
    if (!effect) continue;
    status = effect.status ?? IMPLIED_STATUS[act.type] ?? status;
    // Nothing of a conviction outlives a status that is not one: a later re-conviction restates it.
    if (status !== "condenado") [convictions, sentence] = [undefined, undefined];
    charges.push(...(effect.charges ?? []));
    convictions = effect.convictions ?? convictions;
    const firm = act.type === "firmeza" ? true : effect.firm;
    if (effect.penalty) sentence = { date: act.date ?? "", ...effect.penalty, firm: firm ?? false };
    else if (sentence && firm !== undefined) sentence = { ...sentence, firm };
    court = (act.court && courtName.get(act.court)) ?? court;
    firstDate ??= act.date;
    sourceUrls.push(...act.sources.map((s) => s.url));
    if (act.type === "indulto" || act.type === "amnistia")
      clemency.push({ kind: CLEMENCY_KIND[act.type], date: act.date ?? "", ...(effect.scope && { scope: effect.scope }) });
  }

  const convicted = status === "condenado";
  return {
    cause: {
      name: cause.name,
      // An act always names its people, so a listed cause has a status; the schema rejects the cast otherwise.
      status: status as CaseStatus,
      charges: unique(charges),
      ...(convicted && convictions && { convictions }),
      ...(convicted && sentence && { sentence }),
      ...(cause.amount !== undefined && { amount: cause.amount }),
      ...(clemency.length > 0 && { clemency }),
    },
    startYear: Number(firstDate?.slice(0, 4)),
    court,
    sourceUrls,
  };
}

/** Newest changelog entry that changed each record: its `lastUpdated`. Entries are newest first. */
function lastChanged(changelog: ChangelogEntry[]): Map<number, string> {
  const dates = new Map<number, string>();
  for (const entry of changelog)
    for (const id of entry.changes.flatMap((c) => c.ids)) if (!dates.has(id)) dates.set(id, entry.date);
  return dates;
}

/**
 * The graph as the per-person records the site reads. The result is not validated here: callers
 * parse it with `DataSchema`, which holds the rules on charges, sentences and clemency.
 */
export function compile(g: Graph, changelog: ChangelogEntry[]): Suspect[] {
  const courtName = new Map(g.courts.map((c) => [c.id, c.name]));
  const causes = new Map(g.causes.map((c) => [c.id, c]));
  const updated = lastChanged(changelog);
  return g.people.map((p) => {
    const links = p.causes.flatMap((id) => (causes.has(id) ? [linkOf(causes.get(id)!, p.id, courtName)] : []));
    // The court of the first listed cause that has one.
    const court = links.find((l) => l.court)?.court;
    return {
      id: p.id,
      suspect: p.name,
      title: p.title,
      categories: p.categories,
      ...(p.party && { party: p.party.id }),
      causes: links.map((l) => l.cause),
      // The earliest stage across causes. A record no changelog entry names has no date and fails validation.
      startYear: Math.min(...links.map((l) => l.startYear)),
      lastUpdated: updated.get(p.id) ?? "",
      sourceUrls: unique([...(p.sourceUrls ?? []), ...links.flatMap((l) => l.sourceUrls)]),
      ...(court && { court }),
      ...(p.summary && { summary: p.summary }),
    };
  });
}
