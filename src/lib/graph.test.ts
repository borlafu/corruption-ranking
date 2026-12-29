import { strict as assert } from "node:assert";
import { test } from "node:test";
import { ActSchema, GraphSchema, compile, graphIssues, type Graph } from "./graph";
import { DataSchema, deriveView, type ChangelogEntry, type SuspectAct } from "./schema";
import { causeTimeline, findCause } from "./filters";
import { actOutcome, formatPartialDate } from "./status-ui";

const SOURCE = { url: "https://www.poderjudicial.es/sentencia" };

const graph: Graph = GraphSchema.parse({
  people: [
    { id: 1, name: "Ana Uno", title: "ex-consejera", categories: ["gobierno"], party: { id: "pp" }, causes: ["caso-prueba"], sourceUrls: ["https://example.org/a"] },
    { id: 2, name: "Blas Dos", title: "empresario", categories: ["entorno"], causes: ["caso-prueba"], sourceUrls: ["https://example.org/b"] },
  ],
  courts: [
    { id: "audiencia-nacional", name: "Audiencia Nacional" },
    { id: "tribunal-supremo", name: "Tribunal Supremo" },
  ],
  causes: [
    {
      id: "caso-prueba",
      name: "Caso Prueba",
      amount: 1000,
      acts: [
        { type: "imputacion", date: "2014", verified: false, effects: [{ person: 1, charges: ["cohecho", "malversación"] }, { person: 2, charges: ["cohecho"] }] },
        { type: "procesamiento", date: "2018-05", verified: false, effects: [{ person: 1 }, { person: 2 }] },
        {
          type: "sentencia",
          date: "2020-01-10",
          court: "audiencia-nacional",
          sources: [SOURCE],
          verified: true,
          effects: [
            { person: 1, status: "condenado", convictions: ["cohecho"], penalty: { prisonMonths: 24, fineEur: 500 } },
            { person: 2, status: "absuelto" },
          ],
        },
        { type: "recurso", date: "2022-03-01", court: "tribunal-supremo", sources: [SOURCE], verified: true, effects: [{ person: 1, status: "condenado", firm: true }] },
        { type: "indulto", date: "2023-05-05", sources: [SOURCE], verified: true, effects: [{ person: 1, scope: "parcial" }] },
      ],
    },
  ],
});

const changelog = [
  { date: "2026-12-01", prs: [], summary: "s", changes: [{ kind: "actualizado", ids: [1], description: "d" }], notAdded: [], unverifiable: [], watchlist: [] },
  { date: "2026-10-07", prs: [], summary: "s", changes: [{ kind: "nuevo", ids: [1, 2], description: "d" }], notAdded: [], unverifiable: [], watchlist: [] },
] as ChangelogEntry[];

test("compiles acts into the record the site reads", () => {
  // Act
  const [ana, blas] = compile(graph, changelog);

  // Assert
  assert.deepEqual(ana, {
    id: 1,
    suspect: "Ana Uno",
    title: "ex-consejera",
    categories: ["gobierno"],
    party: "pp",
    causes: [
      {
        name: "Caso Prueba",
        status: "condenado",
        charges: ["cohecho", "malversación"],
        convictions: ["cohecho"],
        sentence: { date: "2020-01-10", prisonMonths: 24, fineEur: 500, firm: true },
        amount: 1000,
        clemency: [{ kind: "indulto", date: "2023-05-05", scope: "parcial" }],
      },
    ],
    startYear: 2014,
    lastUpdated: "2026-12-01",
    sourceUrls: ["https://example.org/a", SOURCE.url],
    court: "Tribunal Supremo",
    acts: [
      { cause: "Caso Prueba", index: 0, type: "imputacion", date: "2014", sourceUrls: [], verified: false },
      { cause: "Caso Prueba", index: 1, type: "procesamiento", date: "2018-05", sourceUrls: [], verified: false },
      {
        cause: "Caso Prueba",
        index: 2,
        type: "sentencia",
        date: "2020-01-10",
        court: "Audiencia Nacional",
        status: "condenado",
        penalty: { prisonMonths: 24, fineEur: 500 },
        sourceUrls: [SOURCE.url],
        verified: true,
      },
      { cause: "Caso Prueba", index: 3, type: "recurso", date: "2022-03-01", court: "Tribunal Supremo", status: "condenado", firm: true, sourceUrls: [SOURCE.url], verified: true },
      { cause: "Caso Prueba", index: 4, type: "indulto", date: "2023-05-05", scope: "parcial", sourceUrls: [SOURCE.url], verified: true },
    ],
  });
  assert.equal(blas.causes[0].status, "absuelto");
  assert.equal(blas.causes[0].sentence, undefined);
  assert.equal(blas.court, "Audiencia Nacional");
  assert.equal(blas.lastUpdated, "2026-10-07");
});

test("the compiled records pass the site's own schema", () => {
  const parsed = DataSchema.safeParse(compile(graph, changelog));
  assert.ok(parsed.success);
  // The schema strips what it does not declare, so the timeline must survive it.
  assert.equal(parsed.data[0].acts?.length, 5);
});

test("a person's timeline holds only the acts that name them, each with the piece it belongs to", () => {
  // Arrange
  const pieces = structuredClone(graph);
  pieces.causes[0].acts[2].piece = "pieza 1";
  pieces.causes[0].acts[3].piece = "pieza 1";

  // Act
  const [, blas] = compile(pieces, changelog);

  // Assert
  assert.deepEqual(blas.acts?.map((a) => a.index), [0, 1, 2]);
  assert.deepEqual(blas.acts?.[2], {
    cause: "Caso Prueba",
    index: 2,
    type: "sentencia",
    date: "2020-01-10",
    court: "Audiencia Nacional",
    piece: "pieza 1",
    status: "absuelto",
    sourceUrls: [SOURCE.url],
    verified: true,
  });
});

test("an act citing one page for two quotes links it once", () => {
  // Arrange
  const twice = structuredClone(graph);
  twice.causes[0].acts[2].sources = [
    { ...SOURCE, quote: "condena a Ana Uno" },
    { ...SOURCE, quote: "absuelve a Blas Dos" },
  ];

  // Act
  const [ana] = compile(twice, changelog);

  // Assert
  assert.deepEqual(ana.acts?.[2].sourceUrls, [SOURCE.url]);
});

test("a cause's timeline lists each act once, oldest first, with the people it names", () => {
  // Arrange
  const cause = findCause(deriveView(compile(graph, changelog)), "caso-prueba");
  assert.ok(cause);

  // Act
  const timeline = causeTimeline(cause);

  // Assert
  assert.deepEqual(timeline.map((t) => t.act.type), ["imputacion", "procesamiento", "sentencia", "recurso", "indulto"]);
  assert.deepEqual(timeline[2].people.map((p) => [p.name, p.act.status]), [["Ana Uno", "condenado"], ["Blas Dos", "absuelto"]]);
  assert.deepEqual(timeline[3].people.map((p) => p.name), ["Ana Uno"]);
});

test("an act's outcome reads as status, penalty and firmness", () => {
  const act = (extra: Partial<SuspectAct>): SuspectAct => ({ cause: "Caso Prueba", index: 0, type: "sentencia", sourceUrls: [], verified: true, ...extra });
  assert.equal(actOutcome(act({ status: "condenado", penalty: { prisonMonths: 24, fineEur: 500 } })), "Condenado/a · 2a prisión · multa 500 € · no firme");
  assert.equal(actOutcome(act({ type: "recurso", status: "condenado", firm: true })), "Condenado/a · firme");
  assert.equal(actOutcome(act({ status: "absuelto" })), "Absuelto/a");
  assert.equal(actOutcome(act({ type: "indulto", scope: "parcial" })), "parcial");
  assert.equal(actOutcome(act({ type: "imputacion" })), "");
});

test("a partial date is shown at the precision it has", () => {
  assert.equal(formatPartialDate("2014"), "2014");
  assert.equal(formatPartialDate("2018-05"), "may 2018");
  assert.equal(formatPartialDate("2020-01-10"), "10 ene 2020");
});

test("a conviction revoked on appeal drops its sentence", () => {
  // Arrange
  const revoked = structuredClone(graph);
  revoked.causes[0].acts[3].effects[0] = { person: 1, status: "absuelto" };
  revoked.causes[0].acts.pop();

  // Act
  const [ana] = compile(revoked, changelog);

  // Assert
  assert.equal(ana.causes[0].status, "absuelto");
  assert.equal(ana.causes[0].sentence, undefined);
  assert.equal(ana.causes[0].convictions, undefined);
});

test("a consistent graph has no issues", () => {
  assert.deepEqual(graphIssues(graph), []);
});

test("flags a person listing a cause that never names them", () => {
  const broken = structuredClone(graph);
  broken.causes[0].acts.forEach((a) => (a.effects = a.effects.filter((e) => e.person !== 2)));
  broken.causes[0].acts = broken.causes[0].acts.filter((a) => a.effects.length > 0);
  assert.match(graphIssues(broken).join("\n"), /person 2 lists cause "caso-prueba"/);
});

test("flags a cause naming a person who does not list it", () => {
  const broken = structuredClone(graph);
  broken.people[1].causes = ["otra"];
  const issues = graphIssues(broken).join("\n");
  assert.match(issues, /unknown cause "otra"/);
  assert.match(issues, /cause "caso-prueba" names person 2/);
});

test("flags an unknown court, an unused court and a cause id that is not its slug", () => {
  const broken = structuredClone(graph);
  broken.causes[0].acts[2].court = "juzgado-fantasma";
  broken.causes[0].id = "prueba";
  broken.people.forEach((p) => (p.causes = ["prueba"]));
  const issues = graphIssues(broken).join("\n");
  assert.match(issues, /unknown court "juzgado-fantasma"/);
  assert.match(issues, /court "audiencia-nacional" is not used/);
  assert.match(issues, /cause id "prueba" must be "caso-prueba"/);
});

test("flags verified acts that are not oldest first", () => {
  const broken = structuredClone(graph);
  broken.causes[0].acts[4].date = "2021-01-01";
  assert.match(graphIssues(broken).join("\n"), /acts must be oldest first/);
});

test("a verified act needs a date and a source", () => {
  const act = { type: "imputacion", verified: true, effects: [{ person: 1, charges: ["cohecho"] }] };
  assert.equal(ActSchema.safeParse(act).success, false);
  assert.ok(ActSchema.safeParse({ ...act, date: "2020-02", sources: [SOURCE] }).success);
});

test("status is stated only where the act type does not imply it", () => {
  const base = { date: "2020", verified: false };
  assert.equal(ActSchema.safeParse({ ...base, type: "imputacion", effects: [{ person: 1, status: "investigado" }] }).success, false);
  assert.equal(ActSchema.safeParse({ ...base, type: "sentencia", effects: [{ person: 1 }] }).success, false);
  assert.equal(ActSchema.safeParse({ ...base, type: "sentencia", effects: [{ person: 1, status: "procesado" }] }).success, false);
  assert.ok(ActSchema.safeParse({ ...base, type: "recurso", effects: [{ person: 1, status: "procesado" }] }).success);
});

test("rejects a misspelled key instead of dropping it", () => {
  const act = { type: "imputacion", date: "2020", verified: false, effects: [{ person: 1, chargs: ["cohecho"] }] };
  assert.equal(ActSchema.safeParse(act).success, false);
});

/** The fixture cut to its first three acts (imputación, procesamiento, sentencia), plus the given ones. */
const withActs = (...acts: unknown[]): Graph => {
  const g = structuredClone(graph);
  g.causes[0].acts = [...g.causes[0].acts.slice(0, 3), ...acts.map((a) => ActSchema.parse(a))];
  return g;
};
const verified = { sources: [SOURCE], verified: true };

test("a firmeza makes the sentence firm without restating it", () => {
  const [ana] = compile(withActs({ ...verified, type: "firmeza", date: "2021-02-01", effects: [{ person: 1 }] }), changelog);
  assert.deepEqual(ana.causes[0].sentence, { date: "2020-01-10", prisonMonths: 24, fineEur: 500, firm: true });
});

test("firm is stated only on a sentencia or recurso", () => {
  const base = { date: "2021", verified: false };
  assert.equal(ActSchema.safeParse({ ...base, type: "firmeza", effects: [{ person: 1, firm: true }] }).success, false);
  assert.equal(ActSchema.safeParse({ ...base, type: "imputacion", effects: [{ person: 1, firm: true }] }).success, false);
});

test("a conviction restored after an acquittal must restate its penalty", () => {
  // Arrange: condenado -> absuelto on appeal -> condenado again, with nothing restated.
  const g = withActs(
    { ...verified, type: "recurso", date: "2021-03-01", effects: [{ person: 1, status: "absuelto" }] },
    { ...verified, type: "recurso", date: "2022-03-01", effects: [{ person: 1, status: "condenado" }] },
  );

  // Act
  const [ana] = compile(g, changelog);

  // Assert: the first penalty does not come back on its own, so the site's schema rejects the record.
  assert.equal(ana.causes[0].sentence, undefined);
  assert.equal(ana.causes[0].convictions, undefined);
  assert.equal(DataSchema.safeParse(compile(g, changelog)).success, false);
});

test("flags an imputación that would undo a ruling", () => {
  const g = withActs({ type: "imputacion", date: "2023", verified: false, effects: [{ person: 1, charges: ["estafa"] }] });
  assert.match(graphIssues(g).join("\n"), /imputacion of person 1, who is already condenado/);
});

test("allows new charges against someone still investigado", () => {
  const g = structuredClone(graph);
  g.causes[0].acts.splice(1, 0, ActSchema.parse({ type: "imputacion", date: "2015", verified: false, effects: [{ person: 1, charges: ["estafa"] }] }));
  assert.deepEqual(graphIssues(g), []);
});

test("flags clemency or firmeza with nothing to act on", () => {
  const g = structuredClone(graph);
  g.causes[0].acts = [
    ActSchema.parse({ ...verified, type: "indulto", date: "2013-01-01", effects: [{ person: 1, scope: "total" }] }),
    ...g.causes[0].acts.slice(0, 3),
    ActSchema.parse({ ...verified, type: "firmeza", date: "2021-01-01", effects: [{ person: 2 }] }),
  ];
  const issues = graphIssues(g).join("\n");
  assert.match(issues, /indulto of person 1 before any act gives them a status/);
  assert.match(issues, /firmeza of person 2, who has no sentence/);
});

test("dates of different precision in the same month are not out of order", () => {
  const g = withActs(
    { ...verified, type: "recurso", date: "2022-03-01", court: "tribunal-supremo", effects: [{ person: 1, status: "condenado", firm: true }] },
    { ...verified, type: "indulto", date: "2022-03", effects: [{ person: 1, scope: "parcial" }] },
  );
  assert.deepEqual(graphIssues(g), []);
});

test("rejects a date that is not a calendar date", () => {
  const act = { type: "imputacion", verified: false, effects: [{ person: 1 }] };
  assert.equal(ActSchema.safeParse({ ...act, date: "2014-13" }).success, false);
  assert.equal(ActSchema.safeParse({ ...act, date: "2014-06-32" }).success, false);
});

test("the record's court falls back to a later cause when the first has none", () => {
  // Arrange: a second cause with a court; the first cause's acts lose theirs.
  const g = structuredClone(graph);
  g.causes[0].acts.forEach((a) => delete a.court);
  g.causes.push({ id: "caso-dos", name: "Caso Dos", acts: [ActSchema.parse({ type: "imputacion", date: "2019", court: "audiencia-nacional", verified: false, effects: [{ person: 1, charges: ["estafa"] }] })] });
  g.people[0].causes = ["caso-prueba", "caso-dos"];

  // Act / Assert
  assert.equal(compile(g, changelog)[0].court, "Audiencia Nacional");
});

// Ana's base line: 24 months and a 500 € fine, not yet firm. Each piece below is tried apart from it.
// (The court keeps the fixture's Supremo in use once `withActs` drops its recurso.)
const piece = (name: string, date: string, effect: object, type = "sentencia") => ({ ...verified, type, date, court: "tribunal-supremo", piece: name, effects: [{ person: 1, ...effect }] });

test("pieces tried apart add up: penalties summed, convictions united, firm only when all are", () => {
  // Arrange
  const g = withActs(piece("cohecho", "2024-06-01", { status: "condenado", charges: ["estafa"], convictions: ["estafa"], penalty: { prisonMonths: 10, disqualificationMonths: 60 } }));

  // Act
  const records = compile(g, changelog);

  // Assert
  assert.deepEqual(records[0].causes[0].convictions, ["cohecho", "estafa"]);
  assert.deepEqual(records[0].causes[0].sentence, { date: "2024-06-01", prisonMonths: 34, disqualificationMonths: 60, fineEur: 500, firm: false, parts: 2, toServe: {} });
  assert.deepEqual(graphIssues(g), []);
  assert.equal(DataSchema.safeParse(records).success, true);
});

test("an appeal replaces the sentence of its own piece only", () => {
  const g = withActs(
    { ...verified, type: "firmeza", date: "2021-02-01", effects: [{ person: 1 }] },
    piece("cohecho", "2024-06-01", { status: "condenado", charges: ["estafa"], convictions: ["estafa"], penalty: { prisonMonths: 10 } }),
    piece("cohecho", "2025-02-01", { status: "condenado", penalty: { prisonMonths: 6 }, firm: true }, "recurso"),
  );

  const [ana] = compile(g, changelog);

  assert.deepEqual(ana.causes[0].sentence, { date: "2025-02-01", prisonMonths: 30, fineEur: 500, firm: true, parts: 2, toServe: { prisonMonths: 30, fineEur: 500 } });
});

test("an acquittal or a new procesamiento in another piece leaves a conviction standing", () => {
  const g = withActs(
    piece("urbanismo", "2024-01-10", { charges: ["prevaricación"] }, "procesamiento"),
    piece("urbanismo", "2025-06-01", { status: "absuelto" }),
  );

  const [ana] = compile(g, changelog);

  assert.equal(ana.causes[0].status, "condenado");
  assert.deepEqual(ana.causes[0].convictions, ["cohecho"]);
  assert.deepEqual(ana.causes[0].sentence, { date: "2020-01-10", prisonMonths: 24, fineEur: 500, firm: false });
  assert.deepEqual(graphIssues(g), []);
});

test("an acquittal in one piece does not close a piece still open", () => {
  const g = withActs(
    { ...verified, type: "recurso", date: "2021-02-01", court: "tribunal-supremo", effects: [{ person: 1, status: "absuelto" }] },
    piece("urbanismo", "2024-01-10", { charges: ["prevaricación"] }, "procesamiento"),
    piece("cohecho", "2025-06-01", { status: "absuelto" }),
  );

  const [ana] = compile(g, changelog);

  assert.equal(ana.causes[0].status, "procesado");
  assert.deepEqual(graphIssues(g), []);
});

test("an imputación may open a new piece against someone convicted in another", () => {
  const g = withActs({ ...piece("urbanismo", "2024", { charges: ["prevaricación"] }, "imputacion") });
  assert.deepEqual(graphIssues(g), []);
});

test("flags an act with no piece that would end a conviction given in one", () => {
  const g = withActs(
    { ...verified, type: "recurso", date: "2021-03-01", effects: [{ person: 1, status: "absuelto" }] },
    piece("cohecho", "2024-06-01", { status: "condenado", convictions: ["cohecho"], penalty: { prisonMonths: 10 } }),
    { ...verified, type: "extincion", date: "2025-01-01", effects: [{ person: 1 }] },
  );
  assert.match(graphIssues(g).join("\n"), /extincion of person 1 names no piece/);
});

test("flags a piece that convicts with no penalty, and lets clemency name no piece", () => {
  const g = withActs(
    piece("cohecho", "2024-06-01", { status: "condenado", convictions: ["cohecho"] }),
    { ...verified, type: "indulto", date: "2025-01-01", effects: [{ person: 1, scope: "total" }] },
  );
  assert.deepEqual(graphIssues(g), ['cause "caso-prueba": piece "cohecho" convicts person 1 with no penalty']);
});

test("a sum says what is left to serve: firm pieces only, suspended prison left out", () => {
  // Arrange: the base line (24 months, 500 €) is not firm; one firm piece, one firm but suspended.
  const g = withActs(
    piece("cohecho", "2024-06-01", { status: "condenado", charges: ["estafa"], convictions: ["estafa"], penalty: { prisonMonths: 10, disqualificationMonths: 60 }, firm: true }),
    piece("dietas", "2025-01-01", { status: "condenado", convictions: ["cohecho"], penalty: { prisonMonths: 6, fineEur: 300, suspended: true }, firm: true }),
  );

  // Act
  const { sentence } = compile(g, changelog)[0].causes[0];

  // Assert
  assert.equal(sentence?.prisonMonths, 40);
  assert.deepEqual(sentence?.toServe, { prisonMonths: 10, disqualificationMonths: 60, fineEur: 300 });
});

test("a court's cap limits the prison left to serve, not the penalties imposed", () => {
  const g = withActs(
    { ...verified, type: "firmeza", date: "2021-02-01", effects: [{ person: 1 }] },
    piece("cohecho", "2024-06-01", { status: "condenado", charges: ["estafa"], convictions: ["estafa"], penalty: { prisonMonths: 10 }, firm: true, prisonCapMonths: 30 }),
  );

  const { sentence } = compile(g, changelog)[0].causes[0];

  assert.equal(sentence?.prisonMonths, 34);
  assert.deepEqual(sentence?.toServe, { prisonMonths: 30, fineEur: 500, capped: "tribunal" });
  assert.equal(DataSchema.safeParse(compile(g, changelog)).success, true);
});

test("a single uncapped sentence carries no figure to serve: the site derives it", () => {
  assert.equal(compile(graph, changelog)[0].causes[0].sentence?.toServe, undefined);
});

test("a cap also applies to a single sentence, and one above the prison changes nothing", () => {
  const capped = (prisonCapMonths: number) =>
    compile(withActs({ ...verified, type: "firmeza", date: "2021-02-01", effects: [{ person: 1, prisonCapMonths }] }), changelog)[0].causes[0].sentence?.toServe;

  assert.deepEqual(capped(12), { prisonMonths: 12, fineEur: 500, capped: "tribunal" });
  assert.deepEqual(capped(60), { prisonMonths: 24, fineEur: 500 });
});

test("a penalty in the data takes no derived or misspelled field", () => {
  const act = { type: "sentencia", date: "2024-01-01", sources: [SOURCE], verified: true };
  const withPenalty = (penalty: object) => ActSchema.safeParse({ ...act, effects: [{ person: 1, status: "condenado", penalty }] }).success;

  assert.equal(withPenalty({ prisonMonths: 5 }), true);
  assert.equal(withPenalty({ prisonMonths: 5, toServe: { prisonMonths: 1 } }), false);
  assert.equal(withPenalty({ prisonMonths: 5, deceased: true }), false);
  assert.equal(withPenalty({ prisonMonth: 5 }), false);
});

test("a death is copied to the record and marks the sentences of the deceased", () => {
  const g = GraphSchema.parse({ ...graph, people: graph.people.map((p) => (p.id === 1 ? { ...p, death: "2024-03" } : p)) });

  const [ana, blas] = compile(g, changelog);

  assert.equal(ana.death, "2024-03");
  assert.equal(ana.causes[0].sentence?.deceased, true);
  assert.equal(ana.causes[0].status, "condenado");
  assert.equal(blas.death, undefined);
  assert.equal(DataSchema.safeParse(compile(g, changelog)).success, true);
});
