import { strict as assert } from "node:assert";
import { test } from "node:test";
import { JSONLD_CONTEXT, VOCAB, causeNode, graphJsonLd, jsonLdScript, openData, suspectNode } from "./jsonld";
import { graph, suspects } from "./records";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Every object in a document, the document included. */
function objects(value: Json): { [key: string]: Json }[] {
  if (Array.isArray(value)) return value.flatMap(objects);
  if (value === null || typeof value !== "object") return [];
  return [value, ...Object.values(value).flatMap(objects)];
}

const isReference = (o: { [key: string]: Json }) => Object.keys(o).length === 1 && "@id" in o;

/** The terms of the site's own vocabulary a document uses, as keys or as types. */
function ownTerms(doc: Json): Set<string> {
  const used = objects(doc).flatMap((o) => [...Object.keys(o), ...(typeof o["@type"] === "string" ? [o["@type"]] : [])]);
  return new Set(used.filter((term) => term.startsWith("ec:")).map((term) => term.slice(3)));
}

const whole = JSON.parse(JSON.stringify(graphJsonLd(graph, suspects))) as { "@context": Json; "@graph": Json[] };

test("every reference in the whole graph resolves to a node it defines", () => {
  // Arrange
  const all = objects(whole["@graph"]);
  const defined = new Set(all.filter((o) => !isReference(o) && typeof o["@id"] === "string").map((o) => o["@id"]));

  // Act
  const dangling = all.filter(isReference).map((o) => o["@id"]).filter((id) => !defined.has(id));

  // Assert
  assert.deepEqual([...new Set(dangling)], []);
});

test("the whole graph holds every person, court, cause and act once", () => {
  const ofType = (type: string) => objects(whole["@graph"]).filter((o) => o["@type"] === type);
  const ids = objects(whole["@graph"]).filter((o) => !isReference(o) && "@id" in o).map((o) => o["@id"]);
  assert.equal(new Set(ids).size, ids.length);
  // The dataset's creator is a Person too, with no @id of its own.
  assert.equal(ofType("Person").filter((o) => "@id" in o).length, graph.people.length);
  assert.equal(ofType("GovernmentOrganization").length, graph.courts.length);
  assert.equal(ofType("ec:Causa").length, graph.causes.length);
  assert.equal(ofType("ec:ActoJudicial").length, graph.causes.reduce((n, c) => n + c.acts.length, 0));
  assert.equal(ofType("ec:Situacion").length, suspects.reduce((n, s) => n + s.causes.length, 0));
});

test("the vocabulary defines every term the documents use", () => {
  // Arrange
  const pages = [...suspects.map(suspectNode), ...graph.causes.map((c) => causeNode(c, suspects))];

  // Act
  const used = new Set([...ownTerms(whole as Json), ...pages.flatMap((p) => [...ownTerms(JSON.parse(JSON.stringify(p)))])]);

  // Assert: one way only. A term no record uses this week is still part of the vocabulary.
  const defined = new Set<string>(VOCAB.map((v) => v.term));
  assert.deepEqual([...used].filter((term) => !defined.has(term)), []);
  assert.equal(defined.size, VOCAB.length);
});

test("an act's sources are links, not text", () => {
  // Arrange
  const cause = graph.causes.find((c) => c.acts.some((a) => a.sources.length > 0));
  assert.ok(cause);
  const index = cause.acts.findIndex((a) => a.sources.length > 0);

  // Act
  const node = JSON.parse(JSON.stringify(causeNode(cause, suspects))) as { "ec:acto": { "ec:fuente"?: string[] }[] };

  // Assert
  assert.deepEqual(node["ec:acto"][index]["ec:fuente"], [...new Set(cause.acts[index].sources.map((s) => s.url))]);
  assert.deepEqual(JSONLD_CONTEXT[1]["ec:fuente"], { "@type": "@id" });
});

test("a suspect's node states the status of each cause, an acquittal included", () => {
  // Arrange
  const acquitted = suspects.find((s) => s.causes.some((c) => c.status === "absuelto"));
  assert.ok(acquitted);

  // Act
  const node = JSON.parse(JSON.stringify(suspectNode(acquitted))) as { "ec:situacion": { "ec:estado": string }[] };

  // Assert
  assert.deepEqual(node["ec:situacion"].map((s) => s["ec:estado"]), acquitted.causes.map((c) => c.status));
});

test("a cause's node lists its acts in order with the people each names", () => {
  // Arrange
  const cause = graph.causes.find((c) => c.id === "caso-bankia");
  assert.ok(cause);

  // Act
  const node = JSON.parse(JSON.stringify(causeNode(cause, suspects))) as { "ec:acto": { "@id": string; "ec:tipo": string; "ec:fecha"?: string; "ec:efecto": Json[] }[] };

  // Assert
  assert.deepEqual(node["ec:acto"].map((a) => [a["ec:tipo"], a["ec:fecha"]]), cause.acts.map((a) => [a.type, a.date]));
  assert.match(node["ec:acto"][0]["@id"], /\/caso\/caso-bankia#acto-1$/);
  assert.deepEqual(node["ec:acto"].map((a) => a["ec:efecto"].length), cause.acts.map((a) => a.effects.length));
});

test("the open data file is the stored graph plus how to credit it", () => {
  const data = openData(graph);
  assert.equal(data.license, "https://creativecommons.org/licenses/by/4.0/");
  assert.equal(data.people.length, graph.people.length);
  assert.equal(data.courts.length, graph.courts.length);
  // Parsed back from the file's own text: the quotes that back each act travel with it.
  const causes = (JSON.parse(JSON.stringify(data)) as { causes: typeof graph.causes }).causes;
  const quotes = (all: typeof graph.causes) => all.flatMap((c) => c.acts.flatMap((a) => a.sources.flatMap((s) => (s.quote ? [s.quote] : []))));
  assert.ok(quotes(causes).length > 0);
  assert.deepEqual(quotes(causes), quotes(graph.causes));
});

test("a document embedded in a page cannot close its script element", () => {
  const doc = { name: "</script><b>" };
  assert.equal(jsonLdScript(doc), '{"name":"\\u003c/script>\\u003cb>"}');
  assert.deepEqual(JSON.parse(jsonLdScript(doc)), doc);
});

test("a deceased person's node carries the date of death", () => {
  const dead = suspects.find((s) => s.death);
  if (!dead) throw new Error("no deceased person in the data");

  assert.equal((suspectNode(dead) as { deathDate?: string }).deathDate, dead.death);
});
