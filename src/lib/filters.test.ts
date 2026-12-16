import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveView } from "@/lib/schema";
import { applyPatch, describeCause, filterCases, findCause, hasFilters, parseFilters, slug, toSearch } from "@/lib/filters";
import { suspects } from "@/lib/records";

const cases = deriveView(suspects);
const names = (f: Parameters<typeof filterCases>[1]) => filterCases(cases, f).map((c) => c.suspect);

test("query string round-trips through parseFilters/toSearch", () => {
  const search = "?cat=gobierno&partido=psoe&estado=condenado&anio=2024&delito=cohecho&caso=caso-koldo&q=abalos";
  assert.equal(toSearch(parseFilters(search)), search);
  assert.equal(toSearch({}), "");
});

test("multi-value filters round-trip with readable commas", () => {
  const search = "?cat=gobierno,familia&partido=psoe,pp&estado=condenado,procesado&anio=2024,2025";
  assert.deepEqual(parseFilters(search), {
    cat: ["gobierno", "familia"],
    partido: ["psoe", "pp"],
    estado: ["condenado", "procesado"],
    anio: [2024, 2025],
  });
  assert.equal(toSearch(parseFilters(search)), search);
});

test("drops unknown or malformed params", () => {
  assert.deepEqual(parseFilters("?cat=vox&anio=abc&delito=robo&caso=<x>&q=%20&foo=1"), {});
});

test("keeps the valid members of a list and drops the rest", () => {
  assert.deepEqual(parseFilters("?cat=gobierno,robo,familia,gobierno"), { cat: ["gobierno", "familia"] });
  assert.deepEqual(parseFilters("?anio=2024,abc,,2024"), { anio: [2024] });
  assert.deepEqual(parseFilters("?delito=robo"), {});
  assert.deepEqual(parseFilters("?estado=condenado,inventado"), { estado: ["condenado"] });
});

test("estado matches the derived worst status, not each cause", () => {
  // Rato is condenado in two causes and absuelto in Caso Bankia: he is not an absuelto.
  const rato = cases.find((c) => c.suspect === "Rodrigo Rato");
  assert.ok(rato?.causes.some((k) => k.status === "absuelto"));
  assert.ok(names({ estado: ["condenado"] }).includes("Rodrigo Rato"));
  assert.ok(!names({ estado: ["absuelto"] }).includes("Rodrigo Rato"));

  for (const c of filterCases(cases, { estado: ["procesado"] })) assert.equal(c.status, "procesado");

  const two = filterCases(cases, { estado: ["condenado", "procesado"] });
  assert.equal(two.length, names({ estado: ["condenado"] }).length + names({ estado: ["procesado"] }).length);
  assert.ok(filterCases(cases, { estado: ["condenado"], partido: ["pp"] }).every((c) => c.party === "pp" && c.status === "condenado"));
});

test("legacy cat=psoe maps to partido=psoe", () => {
  assert.deepEqual(parseFilters("?cat=psoe"), { partido: ["psoe"] });
  assert.deepEqual(parseFilters("?cat=gobierno,psoe&partido=pp"), { cat: ["gobierno"], partido: ["psoe", "pp"] });
  assert.ok(names({ partido: ["psoe"] }).includes("Santos Cerdán"));
});

test("slug strips accents and punctuation", () => {
  assert.equal(slug("Caso Ábalos/Koldo"), "caso-abalos-koldo");
});

test("caso filter returns every suspect in the cause", () => {
  const koldo = names({ caso: "caso-koldo" });
  for (const s of ["Koldo García", "José Luis Ábalos", "Santos Cerdán", "Víctor de Aldama"]) assert.ok(koldo.includes(s), s);
  assert.equal(findCause(cases, "caso-koldo")?.members.length, koldo.length);
  assert.equal(findCause(cases, "caso-inexistente"), undefined);
});

test("search is accent- and case-insensitive", () => {
  assert.ok(names({ q: "ABALOS" }).includes("José Luis Ábalos"));
  assert.deepEqual(names({ q: "ABALOS" }), names({ q: "ábalos" }));
});

test("values in one filter are OR-ed", () => {
  const both = names({ partido: ["pp", "vox"] });
  assert.deepEqual(new Set(both), new Set([...names({ partido: ["pp"] }), ...names({ partido: ["vox"] })]));
  assert.ok(both.length > names({ partido: ["pp"] }).length);
});

test("different filters are AND-ed", () => {
  const anio = [2024, 2025];
  const got = filterCases(cases, { partido: ["psoe"], anio });
  assert.ok(got.length > 0);
  for (const c of got) {
    assert.equal(c.party, "psoe");
    assert.ok(anio.includes(c.startYear));
  }
});

test("applyPatch toggles array values and clears on undefined", () => {
  const one = applyPatch({}, { anio: [2024] });
  assert.deepEqual(one, { anio: [2024] });

  const two = applyPatch(one, { anio: [2025] });
  assert.deepEqual(two, { anio: [2024, 2025] });

  assert.deepEqual(applyPatch(two, { anio: [2024] }), { anio: [2025] });
  // Removing the last value drops the key entirely.
  assert.deepEqual(applyPatch(one, { anio: [2024] }), {});
  assert.deepEqual(applyPatch(two, { anio: undefined }), {});
});

test("applyPatch replaces scalars and never mutates its input", () => {
  const before: Parameters<typeof applyPatch>[0] = { cat: ["gobierno"], q: "abalos" };
  const after = applyPatch(before, { q: "koldo", caso: "caso-koldo" });
  assert.deepEqual(before, { cat: ["gobierno"], q: "abalos" });
  assert.deepEqual(after, { cat: ["gobierno"], q: "koldo", caso: "caso-koldo" });
  assert.deepEqual(applyPatch(after, { q: "" }), { cat: ["gobierno"], caso: "caso-koldo" });
});

test("describes a cause from its members' records", () => {
  // Arrange
  const cause = findCause(cases, "caso-ere");
  assert.ok(cause);
  const condenados = cause.members.filter((m) => m.status === "condenado").length;

  // Act
  const text = describeCause(cause);

  // Assert
  assert.match(text, new RegExp(`^${cause.members.length} personas en esta causa: ${condenados} condenados/as`));
  assert.match(text, /Delitos imputados: [^.]*malversación/);
  assert.match(text, /Importe: /);
});

test("names a court only when it comes from a member with that single cause", () => {
  const cause = findCause(cases, "caso-ere");
  assert.ok(cause);
  const courtsOf = (single: boolean) =>
    cause.members.flatMap((m) => ((m.suspect.causes.length === 1) === single && m.suspect.court ? [m.suspect.court] : []));
  const singleCourts = new Set(courtsOf(true));

  const text = describeCause(cause);

  for (const court of courtsOf(false)) if (!singleCourts.has(court)) assert.ok(!text.includes(court), court);
});

test("pena=cumplir is a view option: kept in the URL, toggled by a patch, never a filter", () => {
  assert.deepEqual(parseFilters("?pena=cumplir"), { pena: "cumplir" });
  assert.deepEqual(parseFilters("?pena=otra"), {});
  assert.equal(toSearch({ estado: ["condenado"], pena: "cumplir" }), "?estado=condenado&pena=cumplir");
  assert.deepEqual(applyPatch({ pena: "cumplir", q: "x" }, { pena: undefined }), { q: "x" });
  assert.equal(hasFilters({ pena: "cumplir" }), false);
  assert.equal(filterCases(cases, { pena: "cumplir" }).length, cases.length);
});
