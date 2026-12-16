import { z } from "zod";

/** Role of a suspect. A suspect may carry several. */
export const CATEGORIES = ["gobierno", "familia", "partido", "institucional", "entorno"] as const;

/** Party the suspect belonged to when the facts occurred. Add a value here rather than free text. */
export const PARTIES = ["psoe", "pp", "vox", "podemos", "sumar", "iu", "junts", "erc", "pnv", "cs", "um", "compromis", "cdc", "udc", "psc", "upn", "cc", "cpm", "bcomu", "fac", "do", "icv", "bng", "salf"] as const;

/**
 * Legal status of one cause.
 * investigado = imputado/investigado by a court; procesado = auto de procesamiento or apertura de juicio oral;
 * condenado = convicted (appeal may be pending); absuelto = acquitted; sobreseido = archived/dismissed.
 * Querellas or denuncias alone do not qualify as investigado.
 */
export const STATUSES = ["investigado", "procesado", "condenado", "absuelto", "sobreseido"] as const;

/**
 * Government or legislative clemency on a cause. Never changes `status` and never removes a
 * record: an indulto remits (part of) the penalty, not the conviction; an applied amnistía is
 * flagged the same way so the facts stay on the record.
 */
export const CLEMENCY_KINDS = ["indulto", "amnistía"] as const;

/** Crimes (Código Penal), used as display strings. Add a value here rather than free text. */
export const CRIMES = [
  "cohecho",
  "malversación",
  "fraude a la administración",
  "prevaricación",
  "tráfico de influencias",
  "organización criminal",
  "grupo criminal",
  "blanqueo de capitales",
  "falsedad documental",
  "revelación de secretos",
  "falso testimonio",
  "acusación falsa",
  "delito contra las instituciones del Estado",
  "obstrucción a la justicia",
  "uso de información privilegiada",
  "fraude a la Hacienda Pública",
  "estafa",
  "apropiación indebida",
  "financiación ilegal de partidos",
] as const;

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

/** Most serious first. Used to pick the badge shown in the table. */
export const STATUS_SEVERITY: readonly CaseStatus[] = ["condenado", "procesado", "investigado", "absuelto", "sobreseido"];

const SUMMARY_MAX = 300;

const PENALTY = {
  prisonMonths: z.number().int().positive().optional(),
  disqualificationMonths: z.number().int().positive().optional(),
  fineEur: z.number().positive().optional(),
};

export const SentenceSchema = z.object({
  /** Date of the fallo. */
  date: z.iso.date(),
  ...PENALTY,
  /** Prison term suspended (e.g. for cooperation). */
  suspended: z.boolean().optional(),
  /** false = appeal or re-sentencing pending. On a sum, false when any of its sentences is not firm. */
  firm: z.boolean(),
  /** Set when this adds up the sentences of pieces tried apart: how many. `date` is then the newest. */
  parts: z.number().int().min(2).optional(),
  /** The person has died, so nothing of it is left to serve. Set by `compile` from the person's `death`. */
  deceased: z.literal(true).optional(),
  /**
   * What of a sum or a capped sentence is left to serve (see `servable`); `capped` names the maximum
   * that cut the prison, the court's or the legal one. Absent on a single sentence with no court
   * cap: `toServe` derives it there.
   */
  toServe: z.object({ ...PENALTY, capped: z.enum(["tribunal", "legal"]).optional() }).optional(),
});

/**
 * One judicial act as it touched one person: a line of their timeline. `compile` copies it from
 * the cause file; the status, sentence and clemency shown beside it are the fold of these.
 */
export const SuspectActSchema = z.object({
  /** Name of the cause the act belongs to. */
  cause: z.string().min(1),
  /** Position in the cause's acts: the same act carries the same index on every person it names. */
  index: z.number().int().nonnegative(),
  type: z.enum(ACT_TYPES),
  /** "2014", "2014-06" or "2014-06-03". An unverified act's is approximate, or absent. */
  date: z.string().optional(),
  court: z.string().optional(),
  piece: z.string().optional(),
  /** Stated by a sentencia or recurso; every other act type implies its own. */
  status: z.enum(STATUSES).optional(),
  penalty: z.object({ ...PENALTY, suspended: z.boolean().optional() }).optional(),
  firm: z.boolean().optional(),
  /** indulto only. */
  scope: z.enum(["total", "parcial"]).optional(),
  /** Empty on an unverified act, whose sources are still in the record's own list. */
  sourceUrls: z.array(z.url({ protocol: /^https$/ })),
  /** false = carried over from the old per-person records and not yet re-checked against a source. */
  verified: z.boolean(),
});

export const CauseSchema = z
  .object({
    /** Canonical case name ("Caso Koldo"). Suspects sharing a name are related. */
    name: z.string().min(1),
    status: z.enum(STATUSES),
    /** Distinct crimes charged in this cause. */
    charges: z.array(z.enum(CRIMES)).min(1),
    /** Crimes convicted of. Subset of charges; only when condenado. */
    convictions: z.array(z.enum(CRIMES)).optional(),
    sentence: SentenceSchema.optional(),
    /** Total EUR for the whole case, not per suspect. Same-name causes must agree. */
    amount: z.number().nonnegative().optional(),
    /** Every measure on this cause, oldest first (e.g. a 2021 indulto, then a 2026 amnistía). */
    clemency: z
      .array(
        z.object({
          kind: z.enum(CLEMENCY_KINDS),
          /** Date of the Consejo de Ministros decision (indulto) or of the ruling applying the amnistía. */
          date: z.iso.date(),
          /** indulto only: total = whole penalty remitted; parcial = part of it (e.g. prison only). */
          scope: z.enum(["total", "parcial"]).optional(),
        }),
      )
      .min(1)
      .optional(),
  })
  .superRefine((c, ctx) => {
    const issue = (message: string, path: string[] = []) => ctx.addIssue({ code: "custom", message, path });
    if (new Set(c.charges).size !== c.charges.length) issue("duplicate charges", ["charges"]);
    const convicted = c.status === "condenado";
    const hasConvictions = (c.convictions?.length ?? 0) > 0;
    if (convicted !== hasConvictions) issue("convictions present iff status is condenado", ["convictions"]);
    if (convicted !== Boolean(c.sentence)) issue("sentence present iff status is condenado", ["sentence"]);
    if (c.convictions?.some((k) => !c.charges.includes(k))) issue("convictions must be a subset of charges", ["convictions"]);
    if (c.sentence && !c.sentence.prisonMonths && !c.sentence.disqualificationMonths && !c.sentence.fineEur)
      issue("sentence needs prison, disqualification or fine", ["sentence"]);
    const measures = c.clemency ?? [];
    measures.forEach((cl, i) => {
      const at = ["clemency", String(i)];
      if (cl.kind === "indulto" && !convicted) issue("an indulto needs a condenado cause", at);
      if (cl.kind === "indulto" && !cl.scope) issue("an indulto needs scope total or parcial", at);
      if (cl.kind === "amnistía" && cl.scope) issue("scope applies to indultos only", at);
      if (cl.kind === "amnistía" && !["condenado", "procesado", "investigado"].includes(c.status))
        issue("an amnistía applies to an open or convicted cause", at);
      if (i > 0 && cl.date < measures[i - 1].date) issue("clemency must be oldest first", at);
    });
  });

/**
 * One record as the site reads it. Compiled from the graph in `src/lib/data` by `compile`
 * (`graph.ts`), not stored: the stored model is people, courts and the judicial acts of each cause.
 */
export const SuspectSchema = z
  .object({
    id: z.number().int().positive(),
    suspect: z.string().min(1),
    /** Role description shown under the name. */
    title: z.string().min(1),
    categories: z.array(z.enum(CATEGORIES)).min(1),
    party: z.enum(PARTIES).optional(),
    causes: z.array(CauseSchema).min(1),
    /** Year the suspect entered the case. Shown as "Año" and used by the year filter. */
    startYear: z.number().int().min(1970).max(2040),
    /** Date of the newest changelog entry that changed the record. Derived by `compile`, not stored. */
    lastUpdated: z.iso.date(),
    sourceUrls: z.array(z.url({ protocol: /^https$/ })).min(1),
    /** Court that issued the last ruling or is instructing. */
    court: z.string().optional(),
    summary: z.string().max(SUMMARY_MAX).optional(),
    /** Date of death (year, month or day), when the person has died. The statuses stay as the courts left them. */
    death: z.string().regex(/^\d{4}(-\d{2}){0,2}$/).optional(),
    /**
     * The acts that name this person, cause by cause in listed order and, within each, in the
     * cause file's: oldest first for verified acts, while an unverified one sits where its approximate year put it.
     */
    acts: z.array(SuspectActSchema).optional(),
  })
  .superRefine((s, ctx) => {
    const issue = (message: string, path: string[] = []) => ctx.addIssue({ code: "custom", message, path });
    if (new Set(s.sourceUrls).size !== s.sourceUrls.length) issue("duplicate sourceUrls", ["sourceUrls"]);
    if (s.sourceUrls.every((u) => /wikipedia\.org/.test(u))) issue("needs a non-wikipedia source", ["sourceUrls"]);
    const names = s.causes.map((c) => normalize(c.name));
    if (new Set(names).size !== names.length) issue("duplicate cause names", ["causes"]);
  });

export const DataSchema = z.array(SuspectSchema).superRefine((all, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: "custom", message });
  const dupes = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) !== i);
  dupes(all.map((s) => String(s.id))).forEach((id) => issue(`duplicate id ${id}`));
  dupes(all.map((s) => normalize(s.suspect))).forEach((n) => issue(`duplicate suspect ${n}`));

  const amountsByCause = new Map<string, Set<number | undefined>>();
  for (const s of all)
    for (const c of s.causes) {
      const set = amountsByCause.get(normalize(c.name)) ?? new Set();
      set.add(c.amount);
      amountsByCause.set(normalize(c.name), set);
    }
  for (const [name, amounts] of amountsByCause)
    if (amounts.size > 1) issue(`cause "${name}" has differing amounts`);
});

/**
 * Public changelog (`changelog.json`, shown at /cambios): one entry per data run, newest first,
 * written even when no record changed. Text is Spanish. Records are referenced by id and their
 * names resolved from data.json at build time; a removed record has no id left, so its
 * `eliminado` change names it in `description` and lists no ids.
 */
export const CHANGE_KINDS = ["nuevo", "actualizado", "eliminado"] as const;

const httpsUrl = z.url({ protocol: /^https$/ });

export const ChangeSchema = z.object({
  kind: z.enum(CHANGE_KINDS),
  ids: z.array(z.number().int().positive()).default([]),
  description: z.string().min(1),
  rationale: z.string().min(1).optional(),
  sourceUrls: z.array(httpsUrl).optional(),
  /** Status move on one cause, shared by every id in the change (split the change otherwise). */
  statusChange: z
    .object({ cause: z.string().min(1), from: z.enum(STATUSES), to: z.enum(STATUSES) })
    .refine((s) => s.from !== s.to, "from and to must differ")
    .optional(),
});

export const ChangelogEntrySchema = z.object({
  /** Date of the run. */
  date: z.iso.date(),
  /** PRs that shipped the run. Not rendered: the repo is private. */
  prs: z.array(z.number().int().positive()).default([]),
  summary: z.string().min(1),
  changes: z.array(ChangeSchema),
  /** Candidates found but left out, with the reason. */
  notAdded: z.array(z.object({ who: z.string().min(1), cause: z.string().optional(), reason: z.string().min(1) })).default([]),
  /** Cause names that could not be verified this run. */
  unverifiable: z.array(z.string().min(1)).default([]),
  watchlist: z.array(z.object({ text: z.string().min(1), ids: z.array(z.number().int().positive()).default([]) })).default([]),
});

export const ChangelogSchema = z.array(ChangelogEntrySchema).min(1);

/** Cross-file rules the per-file schemas cannot see. Returns messages; empty = valid. */
export function changelogIssues(log: ChangelogEntry[], suspects: Suspect[]): string[] {
  const byId = new Map(suspects.map((s) => [s.id, s]));
  const issues: string[] = [];
  const issue = (message: string) => issues.push(message);
  log.forEach((e, i) => {
    if (i > 0 && e.date >= log[i - 1].date) issue(`${e.date}: entries must be newest first with unique dates`);
    const refs = [...e.changes.flatMap((c) => c.ids), ...e.watchlist.flatMap((w) => w.ids)];
    refs.filter((id) => !byId.has(id)).forEach((id) => issue(`${e.date}: unknown record id ${id}`));
    e.changes
      .filter((c) => c.kind !== "eliminado" && c.ids.length === 0)
      .forEach((c) => issue(`${e.date}: "${c.kind}" change needs ids (${c.description.slice(0, 40)}…)`));
    for (const c of e.changes) {
      if (!c.statusChange) continue;
      if (c.kind !== "actualizado") issue(`${e.date}: statusChange only on "actualizado" changes`);
      const cause = normalize(c.statusChange.cause);
      c.ids
        .filter((id) => !byId.get(id)?.causes.some((k) => normalize(k.name) === cause))
        .forEach((id) => issue(`${e.date}: record ${id} has no cause "${c.statusChange!.cause}"`));
    }
  });
  return issues;
}

export type ChangeKind = (typeof CHANGE_KINDS)[number];
export type ChangelogEntry = z.infer<typeof ChangelogEntrySchema>;

export type Allegiance = (typeof CATEGORIES)[number];
export type Party = (typeof PARTIES)[number];
export type CaseStatus = (typeof STATUSES)[number];
export type Crime = (typeof CRIMES)[number];
export type ActType = (typeof ACT_TYPES)[number];
export type SuspectAct = z.infer<typeof SuspectActSchema>;
export type Sentence = z.infer<typeof SentenceSchema>;
export type ToServe = NonNullable<Sentence["toServe"]>;
export type Clemency = NonNullable<Cause["clemency"]>[number];
export type Cause = z.infer<typeof CauseSchema>;
export type Suspect = z.infer<typeof SuspectSchema>;

/** Fields derived from a record's causes alone, cheap enough to recompute in the browser. */
export type CauseDerived = {
  status: CaseStatus;
  caseName: string;
  /** Distinct crimes charged across causes. */
  crimes: Crime[];
  /** crimes.length */
  accusations: number;
  /** Distinct crimes convicted of across causes. */
  sentences: number;
  /** Sort key: max prison months, else max disqualification months, else 0. */
  penaltyMonths: number;
  /** The same key on what is left to serve (`toServe`). */
  toServeMonths: number;
  /** Sentence of the condenado cause, if any. */
  sentence?: Sentence;
  /** Clemency on that same cause, oldest first, shown beside its penalty. */
  clemency?: Clemency[];
};

/** Suspect plus fields derived for the UI. */
export type SuspectView = Suspect &
  CauseDerived & {
    /** Changelog entries that changed this record, newest first. */
    history: { date: string; kind: ChangeKind }[];
  };

/**
 * What the leaderboard ships per record in the root HTML: the table, filters, search, charts and
 * cause banner read only these. The rest is `SuspectDetail`, fetched when a row is opened.
 */
export type SuspectRow = Pick<Suspect, "id" | "suspect" | "title" | "categories" | "party" | "causes" | "startYear" | "court"> & {
  sourceCount: number;
};

/** A row's heavy fields, emitted per record at `detailPath(id)` and fetched on demand. */
export type SuspectDetail = Pick<SuspectView, "summary" | "sourceUrls" | "history" | "acts">;

/** A leaderboard row in the browser. */
export type RowView = SuspectRow & CauseDerived;

/** What both views share: the fields filters, search, insights and the cause banner read. */
export type ListedSuspect = Omit<RowView, "sourceCount">;

/** Lower-case, accent-stripped key for comparisons. */
export function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

export function worstStatus(causes: Cause[]): CaseStatus {
  return STATUS_SEVERITY.find((st) => causes.some((c) => c.status === st)) ?? "sobreseido";
}

const unique = <T,>(xs: T[]): T[] => [...new Set(xs)];

export function deriveFromCauses(causes: Cause[]): CauseDerived {
  const crimes = unique(causes.flatMap((c) => c.charges));
  const sentences = causes.map((c) => c.sentence).filter((x): x is Sentence => Boolean(x));
  const max = (pick: (x: Sentence) => number | undefined) => Math.max(0, ...sentences.map((x) => pick(x) ?? 0));
  const left = causes.map(toServe);
  const maxLeft = (pick: (x: ToServe) => number | undefined) => Math.max(0, ...left.map((x) => pick(x) ?? 0));
  return {
    status: worstStatus(causes),
    caseName: causes.map((c) => c.name).join(" / "),
    crimes,
    accusations: crimes.length,
    sentences: unique(causes.flatMap((c) => c.convictions ?? [])).length,
    penaltyMonths: max((x) => x.prisonMonths) || max((x) => x.disqualificationMonths),
    toServeMonths: maxLeft((x) => x.prisonMonths) || maxLeft((x) => x.disqualificationMonths),
    sentence: sentences[0],
    clemency: causes.find((c) => c.sentence && c.sentence === sentences[0])?.clemency,
  };
}

/** Everyone else sharing at least one cause name with `s`. */
export function relatedTo<T extends Pick<Suspect, "id" | "causes">>(s: Pick<Suspect, "id" | "causes">, all: T[]): T[] {
  const keys = (x: Pick<Suspect, "causes">) => x.causes.map((c) => normalize(c.name));
  const mine = new Set(keys(s));
  return all.filter((o) => o.id !== s.id && keys(o).some((k) => mine.has(k)));
}

/** The record cut down to `SuspectRow`. Absent optionals are left out, not sent as undefined. */
export const toRow = (s: Suspect): SuspectRow => ({
  id: s.id,
  suspect: s.suspect,
  title: s.title,
  categories: s.categories,
  ...(s.party && { party: s.party }),
  causes: s.causes,
  startYear: s.startYear,
  ...(s.court && { court: s.court }),
  sourceCount: s.sourceUrls.length,
});

export function deriveView(suspects: Suspect[], changelog: ChangelogEntry[] = []): SuspectView[] {
  const history = new Map<number, SuspectView["history"]>();
  for (const e of changelog)
    for (const c of e.changes)
      for (const id of new Set(c.ids)) {
        const mine = history.get(id) ?? [];
        // One line per entry: a record touched twice in one run shows once.
        if (mine.at(-1)?.date !== e.date) history.set(id, [...mine, { date: e.date, kind: c.kind }]);
      }
  return suspects.map((s) => ({ ...s, ...deriveFromCauses(s.causes), history: history.get(s.id) ?? [] }));
}

function formatMonths(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y && `${y}a`, m && `${m}m`].filter(Boolean).join(" ");
}

/** Prison, disqualification and fine in words; empty when there is none. */
export const amounts = (p: ToServe, suspended = false): string =>
  [
    p.prisonMonths && `${formatMonths(p.prisonMonths)} prisión${suspended ? " (suspendida)" : ""}`,
    p.disqualificationMonths && `${formatMonths(p.disqualificationMonths)} inhabilitación`,
    p.fineEur && `multa ${new Intl.NumberFormat("es-ES").format(p.fineEur)} €`,
  ]
    .filter((part): part is string => Boolean(part))
    .join(" · ");

/** The penalty imposed: on a sum, every sentence added up, firm or not. */
export function formatPenalty(s: Sentence): string {
  if (!s.parts) return amounts(s, s.suspended) + (s.firm ? "" : " (no firme)");
  return `${amounts(s, s.suspended)} (suma de ${s.parts} sentencias${s.firm ? "" : ", no todas firmes"})`;
}

/**
 * The general limit of art. 76.1 of the Código Penal on prison served for accumulated penalties.
 * ponytail: its other limit (three times the gravest penalty) needs each crime's own penalty, and
 * the 25, 30 and 40 year exceptions are for crimes punished with 20 years or more, which the
 * crimes listed here are not. It also assumes the sentences can be accumulated, which a court
 * decides; a cap on record (`prisonCapMonths`) replaces it.
 */
export const LEGAL_MAX_PRISON_MONTHS = 240;

/**
 * What firm sentences oblige to serve: suspended prison left out, the prison at most the maximum a
 * court set for them together or, with none on record, the legal one. Not time spent inside
 * (prison benefits are not on record) and not what is left today (an old sentence may be served).
 */
export function servable(sentences: Sentence[], prisonCapMonths?: number): ToServe {
  const firm = sentences.filter((s) => s.firm);
  const sum = (pick: (s: Sentence) => number | undefined) => firm.reduce((total, s) => total + (pick(s) ?? 0), 0);
  const prison = sum((s) => (s.suspended ? 0 : s.prisonMonths));
  const cap = prisonCapMonths ?? LEGAL_MAX_PRISON_MONTHS;
  const capped = prison > cap ? (prisonCapMonths === undefined ? "legal" : "tribunal") : undefined;
  const [prisonMonths, disqualificationMonths, fineEur] = [Math.min(prison, cap), sum((s) => s.disqualificationMonths), sum((s) => s.fineEur)];
  return {
    ...(prisonMonths > 0 && { prisonMonths }),
    ...(disqualificationMonths > 0 && { disqualificationMonths }),
    ...(fineEur > 0 && { fineEur }),
    ...(capped && { capped }),
  };
}

type Sentenced = Pick<Cause, "sentence" | "clemency">;

/**
 * Why a death or clemency leaves no figure to serve, if it does.
 * ponytail: a partial indulto says only that part was remitted, so the rest reads "sin determinar";
 * a figure there needs the remitted part stored on the indulto act. Clemency is per cause, so one
 * given for a single piece of a sum would read as covering all of it; no cause has both today.
 */
function remitted({ sentence, clemency = [] }: Sentenced): string | undefined {
  if (sentence?.deceased) return "nada (fallecimiento)";
  if (clemency.some((c) => c.kind === "amnistía")) return "nada (amnistía)";
  if (clemency.some((c) => c.scope === "total")) return "nada (indulto total)";
  return clemency.length > 0 ? "sin determinar (indulto parcial)" : undefined;
}

/** What is left to serve of a cause's sentence, as far as the record says; empty when nothing or unknown. */
export function toServe(cause: Sentenced): ToServe {
  if (!cause.sentence || remitted(cause)) return {};
  return cause.sentence.toServe ?? servable([cause.sentence]);
}

/** `toServe` in words, for a cause with a sentence. */
export function formatToServe(cause: Sentenced): string {
  const left = toServe(cause);
  const text = amounts(left);
  const firm = cause.sentence?.firm;
  // ponytail: a sum whose only firm parts are suspended prison also reads "nada firme".
  if (!text) return remitted(cause) ?? (firm ? "nada (prisión suspendida)" : "nada firme");
  const cap = left.capped && (left.capped === "legal" ? " (máximo legal estimado)" : " (máximo fijado por el tribunal)");
  return text + (cap || "") + (firm ? "" : " (solo las sentencias firmes)");
}
