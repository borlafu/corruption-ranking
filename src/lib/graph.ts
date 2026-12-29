import { z } from "zod";
import { slug } from "@/lib/filters";
import {
  ACT_TYPES,
  CATEGORIES,
  CRIMES,
  PARTIES,
  STATUSES,
  SentenceSchema,
  servable,
  type ActType,
  type CaseStatus,
  type Cause,
  type ChangelogEntry,
  type Clemency,
  type Crime,
  type Sentence,
  type Suspect,
  type SuspectAct,
} from "@/lib/schema";

/**
 * The stored model (`src/lib/data/`): people, courts and one file per cause, whose judicial acts
 * are the facts. Everything the site shows about a person in a cause — status, charges, sentence,
 * clemency, court, year — is derived from those acts by `compile`, never stored.
 */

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
  penalty: SentenceSchema.omit({ date: true, firm: true, parts: true, deceased: true, toServe: true }).strict().optional(),
  /**
   * The most prison a court set for this person across the cause's sentences (acumulación). The latest stands.
   * ponytail: it also covers a sentence added after it; a court that excludes one needs a cap per piece.
   */
  prisonCapMonths: z.number().int().positive().optional(),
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
    /**
     * Part of the cause tried apart from the rest ("pieza 4", "cohecho"). Rulings of one piece
     * replace each other; the convictions and sentences of different pieces add up. Absent = the main line.
     */
    piece: z.string().min(1).optional(),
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
  /**
   * Date of death, as precise as the sources give it. Death ends criminal liability (art. 130.1.1 CP):
   * the status each cause had stays, and nothing of its sentences is left to serve.
   */
  death: PartialDate.optional(),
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
    // Per person and piece: a piece is its own proceeding, so one may open after another has ended.
    const standing = new Map<string, { status?: CaseStatus; sentenced: boolean }>();
    for (const a of c.acts) {
      for (const e of a.effects) {
        const line = `${e.person}|${a.piece ?? ""}`;
        const was = standing.get(line) ?? { sentenced: false };
        const who = `cause "${c.id}": ${a.type} of person ${e.person}`;
        if (a.type === "imputacion" && was.status && was.status !== "investigado")
          issues.push(`${who}, who is already ${was.status}; a cause reopened against them is a reapertura`);
        const elsewhere = [...standing].filter(([key]) => key !== line && key.startsWith(`${e.person}|`)).map(([, other]) => other);
        if (!was.status && !e.status && !IMPLIED_STATUS[a.type] && elsewhere.every((other) => !other.status))
          issues.push(`${who} before any act gives them a status`);
        if ((a.type === "firmeza" || (e.firm !== undefined && !e.penalty)) && !was.sentenced) issues.push(`${who}, who has no sentence to make firm`);
        const status = e.status ?? IMPLIED_STATUS[a.type] ?? was.status;
        // An act with no piece cannot end a conviction given in one: the fold would leave it standing.
        if (!a.piece && (status === "absuelto" || status === "sobreseido") && elsewhere.some((other) => other.status === "condenado"))
          issues.push(`${who} names no piece, and they stand convicted in one; name the piece it ends`);
        standing.set(line, { status, sentenced: status === "condenado" && (was.sentenced || Boolean(e.penalty)) });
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
    // A sum silently skips a piece with nothing to add, so each convicting piece states its penalty.
    for (const [line, { status, sentenced }] of standing) {
      const [person, piece] = line.split("|");
      if (piece && status === "condenado" && !sentenced) issues.push(`cause "${c.id}": piece "${piece}" convicts person ${person} with no penalty`);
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

type Link = { cause: Cause; startYear: number; court?: string; sourceUrls: string[]; acts: SuspectAct[] };

type PieceStanding = { status?: CaseStatus; convictions?: Crime[]; sentence?: Sentence };

/** The sentences of pieces tried apart as one: penalties summed, dated by the newest, firm when all are. */
function totalSentence(sentences: Sentence[]): Sentence | undefined {
  if (sentences.length < 2) return sentences[0];
  const sum = (pick: (s: Sentence) => number | undefined) => sentences.reduce((total, s) => total + (pick(s) ?? 0), 0);
  const [prisonMonths, disqualificationMonths, fineEur] = [sum((s) => s.prisonMonths), sum((s) => s.disqualificationMonths), sum((s) => s.fineEur)];
  const imprisoned = sentences.filter((s) => s.prisonMonths);
  return {
    // An undated sentence keeps the sum undated, so the site's schema still rejects it.
    date: sentences.some((s) => !s.date) ? "" : sentences.map((s) => s.date).sort().at(-1)!,
    ...(prisonMonths > 0 && { prisonMonths }),
    ...(disqualificationMonths > 0 && { disqualificationMonths }),
    ...(fineEur > 0 && { fineEur }),
    ...(imprisoned.length > 0 && imprisoned.every((s) => s.suspended) && { suspended: true }),
    firm: sentences.every((s) => s.firm),
    parts: sentences.length,
  };
}

/**
 * One person's standing in one cause: its acts folded in order, each overriding what it restates
 * within its piece. A conviction in any piece makes the person condenado in the cause, with the
 * convictions and sentences of every such piece added up. With none, a named piece still open keeps
 * them procesado or investigado, so an acquittal in another piece does not read as the end of the cause.
 * ponytail: the unnamed main line does not count as open, since its imputación often precedes the split.
 */
function linkOf(cause: CauseFile, person: number, courtName: Map<string, string>): Link {
  let status: CaseStatus | undefined;
  const pieces = new Map<string, PieceStanding>();
  let court: string | undefined;
  let firstDate: string | undefined;
  const charges: Crime[] = [];
  const clemency: Clemency[] = [];
  const sourceUrls: string[] = [];
  const acts: SuspectAct[] = [];
  let prisonCapMonths: number | undefined;

  for (const [index, act] of cause.acts.entries()) {
    const effect = act.effects.find((e) => e.person === person);
    if (!effect) continue;
    const actCourt = act.court && courtName.get(act.court);
    acts.push({
      cause: cause.name,
      index,
      type: act.type,
      ...(act.date && { date: act.date }),
      ...(actCourt && { court: actCourt }),
      ...(act.piece && { piece: act.piece }),
      ...(effect.status && { status: effect.status }),
      ...(effect.penalty && { penalty: effect.penalty }),
      ...(effect.firm !== undefined && { firm: effect.firm }),
      ...(effect.scope && { scope: effect.scope }),
      // One page may back an act with several quotes.
      sourceUrls: unique(act.sources.map((s) => s.url)),
      verified: act.verified,
    });
    status = effect.status ?? IMPLIED_STATUS[act.type] ?? status;
    const was = pieces.get(act.piece ?? "") ?? {};
    const pieceStatus = effect.status ?? IMPLIED_STATUS[act.type] ?? was.status;
    // Nothing of a conviction outlives a status that is not one: a later re-conviction restates it.
    const kept = pieceStatus === "condenado" ? was : {};
    const firm = act.type === "firmeza" ? true : effect.firm;
    const sentence = effect.penalty
      ? { date: act.date ?? "", ...effect.penalty, firm: firm ?? false }
      : kept.sentence && firm !== undefined
        ? { ...kept.sentence, firm }
        : kept.sentence;
    pieces.set(act.piece ?? "", { status: pieceStatus, convictions: effect.convictions ?? kept.convictions, sentence });
    charges.push(...(effect.charges ?? []));
    prisonCapMonths = effect.prisonCapMonths ?? prisonCapMonths;
    court = actCourt ?? court;
    firstDate ??= act.date;
    sourceUrls.push(...act.sources.map((s) => s.url));
    if (act.type === "indulto" || act.type === "amnistia")
      clemency.push({ kind: CLEMENCY_KIND[act.type], date: act.date ?? "", ...(effect.scope && { scope: effect.scope }) });
  }

  const convictedIn = [...pieces.values()].filter((p) => p.status === "condenado");
  const convicted = convictedIn.length > 0;
  const convictions = unique(convictedIn.flatMap((p) => p.convictions ?? []));
  const open = (["procesado", "investigado"] as const).find((s) => [...pieces].some(([name, p]) => name && p.status === s));
  const sentences = convictedIn.flatMap((p) => (p.sentence ? [p.sentence] : []));
  const total = totalSentence(sentences);
  // A single uncapped sentence says itself what is left to serve; the site derives it (`toServe`).
  const sentence = total && (total.parts || prisonCapMonths !== undefined) ? { ...total, toServe: servable(sentences, prisonCapMonths) } : total;
  return {
    cause: {
      name: cause.name,
      // An act always names its people, so a listed cause has a status; the schema rejects the cast otherwise.
      status: (convicted ? "condenado" : (open ?? status)) as CaseStatus,
      charges: unique(charges),
      ...(convictions.length > 0 && { convictions }),
      ...(sentence && { sentence }),
      ...(cause.amount !== undefined && { amount: cause.amount }),
      ...(clemency.length > 0 && { clemency }),
    },
    startYear: Number(firstDate?.slice(0, 4)),
    court,
    sourceUrls,
    acts,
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
    const deceased = (c: Cause): Cause => (p.death && c.sentence ? { ...c, sentence: { ...c.sentence, deceased: true } } : c);
    // The court of the first listed cause that has one.
    const court = links.find((l) => l.court)?.court;
    return {
      id: p.id,
      suspect: p.name,
      title: p.title,
      categories: p.categories,
      ...(p.party && { party: p.party.id }),
      causes: links.map((l) => deceased(l.cause)),
      // The earliest stage across causes. A record no changelog entry names has no date and fails validation.
      startYear: Math.min(...links.map((l) => l.startYear)),
      lastUpdated: updated.get(p.id) ?? "",
      sourceUrls: unique([...(p.sourceUrls ?? []), ...links.flatMap((l) => l.sourceUrls)]),
      ...(court && { court }),
      ...(p.summary && { summary: p.summary }),
      ...(p.death && { death: p.death }),
      acts: links.flatMap((l) => l.acts),
    };
  });
}
