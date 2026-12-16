import type { Act, CauseFile, Effect, Graph } from "@/lib/graph";
import type { Cause, Suspect } from "@/lib/schema";
import { DATA_AUTHOR, DATA_LICENSE, SITE_NAME, SITE_URL, lastUpdatedISO } from "@/lib/site";
import { partyLabel } from "@/lib/status-ui";
import { causePath, suspectPath } from "@/lib/suspects";

/** The open data page: the downloads and the vocabulary their JSON-LD uses. Server-only, like `site.ts`. */
export const DATA_PATH = "/datos";
export const GRAPH_JSON_PATH = `${DATA_PATH}/graph.json`;
export const GRAPH_JSONLD_PATH = `${DATA_PATH}/graph.jsonld`;

/**
 * The site's own terms, for what schema.org has no word for: a court case and what a court did in
 * it. Each is `ec:<term>` in the documents and an anchor on the open data page, so its IRI resolves.
 */
export const VOCAB = [
  { term: "Causa", kind: "clase", description: "Causa judicial abierta por un tribunal. Una querella o una denuncia no bastan." },
  { term: "ActoJudicial", kind: "clase", description: "Lo que un tribunal o el Gobierno hizo en una causa: imputación, procesamiento, sentencia, recurso, firmeza, sobreseimiento, reapertura, extinción, indulto o amnistía." },
  { term: "Efecto", kind: "clase", description: "Lo que un acto judicial supuso para una de las personas a las que nombra." },
  { term: "Situacion", kind: "clase", description: "Situación actual de una persona en una causa, resultado de todos sus actos judiciales." },
  { term: "acto", kind: "propiedad", description: "Actos judiciales de una causa, del más antiguo al más reciente." },
  { term: "situacion", kind: "propiedad", description: "Situación de cada persona de una causa, o de una persona en cada una de sus causas." },
  { term: "importe", kind: "propiedad", description: "Importe total de la causa, en euros. No es el de cada persona." },
  { term: "tipo", kind: "propiedad", description: "Tipo de acto judicial." },
  { term: "fecha", kind: "propiedad", description: "Fecha del acto, con la precisión conocida: año, año y mes, o día. La de un acto sin verificar es aproximada." },
  { term: "tribunal", kind: "propiedad", description: "Tribunal que dictó el acto." },
  { term: "fuente", kind: "propiedad", description: "Página que respalda el acto: nota del tribunal, boletín oficial o prensa. La cita textual de cada una va en graph.json." },
  { term: "pieza", kind: "propiedad", description: "Pieza de la causa juzgada por separado a la que pertenece el acto. Las condenas de piezas distintas se suman." },
  { term: "verificado", kind: "propiedad", description: "Si el acto se ha comprobado contra una fuente propia. Falso: heredado de los registros anteriores, sin fecha exacta." },
  { term: "efecto", kind: "propiedad", description: "Efecto del acto sobre cada persona a la que nombra." },
  { term: "persona", kind: "propiedad", description: "Persona a la que se refiere un efecto o una situación." },
  { term: "causa", kind: "propiedad", description: "Causa a la que se refiere una situación." },
  { term: "estado", kind: "propiedad", description: "Estado procesal: investigado, procesado, condenado, absuelto o sobreseido. En un efecto, solo el que declaran una sentencia o un recurso." },
  { term: "delito", kind: "propiedad", description: "Delitos que se imputan." },
  { term: "condena", kind: "propiedad", description: "Delitos por los que hay condena." },
  { term: "prisionMeses", kind: "propiedad", description: "Prisión impuesta, en meses. En una situación con varias piezas, la suma." },
  { term: "inhabilitacionMeses", kind: "propiedad", description: "Inhabilitación impuesta, en meses." },
  { term: "multaEur", kind: "propiedad", description: "Multa impuesta, en euros." },
  { term: "prisionSuspendida", kind: "propiedad", description: "Si la ejecución de la prisión está suspendida." },
  { term: "prisionMaximaMeses", kind: "propiedad", description: "Máximo de cumplimiento de prisión que un tribunal fijó para las condenas de la persona en la causa, en meses." },
  { term: "firme", kind: "propiedad", description: "Si la condena es firme. Falso: hay recurso pendiente o alguna de las sentencias sumadas no lo es. En un efecto, solo cuando el acto lo declara: un acto de tipo firmeza la da por firme sin repetirlo." },
  { term: "alcance", kind: "propiedad", description: "Alcance de un indulto: total o parcial." },
] as const;

/** schema.org for what it names (Person, name, memberOf…), `ec:` for the rest. A source is a link, not text. */
export const JSONLD_CONTEXT = ["https://schema.org", { ec: `${SITE_URL}${DATA_PATH}#`, "ec:fuente": { "@type": "@id" } }] as const;

/** The dataset itself, as distinct from the pages and files that carry it. */
export const DATASET_ID = `${SITE_URL}/#dataset`;

const personId = (name: string) => `${SITE_URL}${suspectPath(name)}#persona`;
const causeId = (name: string) => `${SITE_URL}${causePath(name)}#causa`;
const actId = (cause: string, index: number) => `${SITE_URL}${causePath(cause)}#acto-${index + 1}`;
const courtId = (id: string) => `${SITE_URL}${GRAPH_JSONLD_PATH}#tribunal-${id}`;
const ref = (id: string) => ({ "@id": id });
const unique = <T,>(xs: T[]): T[] => [...new Set(xs)];

type Penalty = { prisonMonths?: number; disqualificationMonths?: number; fineEur?: number; suspended?: boolean };

const penaltyProps = (p: Penalty = {}) => ({
  ...(p.prisonMonths && { "ec:prisionMeses": p.prisonMonths }),
  ...(p.disqualificationMonths && { "ec:inhabilitacionMeses": p.disqualificationMonths }),
  ...(p.fineEur && { "ec:multaEur": p.fineEur }),
  ...(p.suspended && { "ec:prisionSuspendida": true }),
});

const personNode = (s: Suspect) => ({
  "@id": personId(s.suspect),
  "@type": "Person",
  name: s.suspect,
  jobTitle: s.title,
  url: `${SITE_URL}${suspectPath(s.suspect)}`,
  ...(s.death && { deathDate: s.death }),
  ...(s.party && { memberOf: { "@type": "Organization", name: partyLabel[s.party] } }),
});

/** Where one person stands in one cause today. Every status is stated, an acquittal or a dismissal too. */
const situationNode = (s: Suspect, c: Cause) => ({
  "@type": "ec:Situacion",
  "ec:persona": ref(personId(s.suspect)),
  "ec:causa": ref(causeId(c.name)),
  "ec:estado": c.status,
  "ec:delito": c.charges,
  ...(c.convictions && { "ec:condena": c.convictions }),
  ...penaltyProps(c.sentence),
  ...(c.sentence && { "ec:firme": c.sentence.firm }),
});

/** A suspect's page: who they are and where they stand in each of their causes. */
export const suspectNode = (s: Suspect) => ({ ...personNode(s), "ec:situacion": s.causes.map((c) => situationNode(s, c)) });

const effectNode = (e: Effect, personIri: (id: number) => string) => ({
  "@type": "ec:Efecto",
  "ec:persona": ref(personIri(e.person)),
  ...(e.status && { "ec:estado": e.status }),
  ...(e.charges && { "ec:delito": e.charges }),
  ...(e.convictions && { "ec:condena": e.convictions }),
  ...penaltyProps(e.penalty),
  ...(e.prisonCapMonths && { "ec:prisionMaximaMeses": e.prisonCapMonths }),
  ...(e.firm !== undefined && { "ec:firme": e.firm }),
  ...(e.scope && { "ec:alcance": e.scope }),
});

const actNode = (cause: CauseFile, act: Act, index: number, personIri: (id: number) => string) => ({
  "@id": actId(cause.name, index),
  "@type": "ec:ActoJudicial",
  "ec:tipo": act.type,
  ...(act.date && { "ec:fecha": act.date }),
  ...(act.court && { "ec:tribunal": ref(courtId(act.court)) }),
  ...(act.piece && { "ec:pieza": act.piece }),
  "ec:verificado": act.verified,
  ...(act.sources.length > 0 && { "ec:fuente": unique(act.sources.map((source) => source.url)) }),
  "ec:efecto": act.effects.map((e) => effectNode(e, personIri)),
});

/** A cause's page: its acts, oldest first, and where each of its people stands. */
export function causeNode(cause: CauseFile, suspects: Suspect[]) {
  const nameOf = new Map(suspects.map((s) => [s.id, s.suspect]));
  // Validation guarantees every act names a known person.
  const personIri = (id: number) => personId(nameOf.get(id) ?? String(id));
  return {
    "@id": causeId(cause.name),
    "@type": "ec:Causa",
    name: cause.name,
    url: `${SITE_URL}${causePath(cause.name)}`,
    ...(cause.amount !== undefined && { "ec:importe": cause.amount }),
    "ec:acto": cause.acts.map((act, index) => actNode(cause, act, index, personIri)),
    "ec:situacion": suspects.flatMap((s) => s.causes.filter((c) => c.name === cause.name).map((c) => situationNode(s, c))),
  };
}

/** How to credit the data, on both downloads. */
const dataset = {
  "@type": "Dataset",
  name: SITE_NAME,
  url: SITE_URL,
  license: DATA_LICENSE,
  creator: DATA_AUTHOR,
  dateModified: lastUpdatedISO,
};

/** The whole dataset as linked data: every person, court and cause, each cause with its acts. */
export const graphJsonLd = (graph: Graph, suspects: Suspect[]) => ({
  "@context": JSONLD_CONTEXT,
  "@graph": [
    { "@id": DATASET_ID, ...dataset },
    ...suspects.map(personNode),
    ...graph.courts.map((c) => ({ "@id": courtId(c.id), "@type": "GovernmentOrganization", name: c.name })),
    ...graph.causes.map((c) => causeNode(c, suspects)),
  ],
});

/** The stored model as it is, quotes included, with how to credit it. */
export const openData = (graph: Graph) => ({
  name: SITE_NAME,
  url: SITE_URL,
  license: DATA_LICENSE,
  author: DATA_AUTHOR.name,
  dateModified: lastUpdatedISO,
  people: graph.people,
  courts: graph.courts,
  causes: graph.causes,
});

/** A document for a `<script type="application/ld+json">`: no "<", so no text in it can close the element. */
export const jsonLdScript = (doc: unknown): string => JSON.stringify(doc).replace(/</g, "\\u003c");
