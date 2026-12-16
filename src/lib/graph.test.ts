import { strict as assert } from "node:assert";
import { test } from "node:test";
import { ActSchema, GraphSchema, compile, graphIssues, type Graph } from "./graph";
import { DataSchema, type ChangelogEntry } from "./schema";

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
  });
  assert.equal(blas.causes[0].status, "absuelto");
  assert.equal(blas.causes[0].sentence, undefined);
  assert.equal(blas.court, "Audiencia Nacional");
  assert.equal(blas.lastUpdated, "2026-10-07");
});

test("the compiled records pass the site's own schema", () => {
  assert.ok(DataSchema.safeParse(compile(graph, changelog)).success);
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
