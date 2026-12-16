import { strict as assert } from "node:assert";
import { test } from "node:test";
import { CauseSchema, deriveFromCauses, formatPenalty, formatToServe, servable, toServe, type Cause, type Sentence } from "./schema";

const convicted = {
  name: "Caso procés",
  status: "condenado",
  charges: ["malversación"],
  convictions: ["malversación"],
  sentence: { date: "2023-02-13", disqualificationMonths: 156, firm: true },
};
const indulto = { kind: "indulto", date: "2021-06-22", scope: "parcial" };
const amnistia = { kind: "amnistía", date: "2026-10-19" };

test("keeps an indulto and a later amnistía on the same cause", () => {
  assert.ok(CauseSchema.safeParse({ ...convicted, clemency: [indulto, amnistia] }).success);
});

test("rejects clemency that is not oldest first", () => {
  assert.equal(CauseSchema.safeParse({ ...convicted, clemency: [amnistia, indulto] }).success, false);
});

test("checks each measure, not just the first", () => {
  const noScope = { kind: "indulto", date: "2026-11-01" };
  assert.equal(CauseSchema.safeParse({ ...convicted, clemency: [amnistia, noScope] }).success, false);
});

test("a summed sentence says how many it adds up and whether all are firm", () => {
  const summed = { date: "2024-06-01", prisonMonths: 34, parts: 2 };
  assert.equal(formatPenalty({ ...summed, firm: true }), "2a 10m prisión (suma de 2 sentencias)");
  assert.equal(formatPenalty({ ...summed, firm: false }), "2a 10m prisión (suma de 2 sentencias, no todas firmes)");
});

const cause = (sentence: object, clemency?: object[]) => ({ ...convicted, sentence: { date: "2024-06-01", ...sentence }, ...(clemency && { clemency }) }) as Cause;

test("what is left to serve is the firm penalty without suspended prison", () => {
  assert.equal(formatToServe(cause({ prisonMonths: 24, fineEur: 500, firm: true })), "2a prisión · multa 500 €");
  assert.equal(formatToServe(cause({ prisonMonths: 24, fineEur: 500, firm: false })), "nada firme");
  assert.equal(formatToServe(cause({ prisonMonths: 24, fineEur: 500, suspended: true, firm: true })), "multa 500 €");
  assert.equal(formatToServe(cause({ prisonMonths: 24, suspended: true, firm: true })), "nada (prisión suspendida)");
});

test("clemency leaves nothing to serve, or an amount the record cannot tell", () => {
  const sentence = { prisonMonths: 24, firm: true };
  assert.equal(formatToServe(cause(sentence, [amnistia])), "nada (amnistía)");
  assert.equal(formatToServe(cause(sentence, [{ ...indulto, scope: "total" }])), "nada (indulto total)");
  assert.equal(formatToServe(cause(sentence, [indulto])), "sin determinar (indulto parcial)");
  assert.deepEqual(toServe(cause(sentence, [indulto])), {});
});

test("a sum or a capped sentence shows the figure compiled for it", () => {
  const summed = { prisonMonths: 34, parts: 2, toServe: { prisonMonths: 10 } };
  assert.equal(formatToServe(cause({ ...summed, firm: false })), "10m prisión (solo las sentencias firmes)");
  assert.equal(formatToServe(cause({ ...summed, firm: true, toServe: { prisonMonths: 30, capped: "tribunal" } })), "2a 6m prisión (máximo fijado por el tribunal)");
  assert.equal(formatToServe(cause({ ...summed, firm: false, toServe: {} })), "nada firme");
});

test("with no court cap on record, prison to serve stops at the legal maximum of 20 years", () => {
  const firm = (prisonMonths: number) => ({ date: "2024-06-01", prisonMonths, firm: true }) as Sentence;

  assert.deepEqual(servable([firm(200), firm(134)]), { prisonMonths: 240, capped: "legal" });
  assert.deepEqual(servable([firm(240)]), { prisonMonths: 240 });
  assert.deepEqual(servable([firm(400)], 300), { prisonMonths: 300, capped: "tribunal" });
  assert.deepEqual(servable([firm(400)], 500), { prisonMonths: 400 });
  assert.equal(formatToServe(cause({ prisonMonths: 334, firm: true })), "20a prisión (máximo legal estimado)");
  assert.equal(deriveFromCauses([cause({ prisonMonths: 334, firm: true })]).toServeMonths, 240);
});

test("the sort key to serve is the prison left across causes, else the disqualification", () => {
  const view = deriveFromCauses([cause({ prisonMonths: 24, firm: false }), cause({ prisonMonths: 6, disqualificationMonths: 99, firm: true })]);
  assert.equal(view.penaltyMonths, 24);
  assert.equal(view.toServeMonths, 6);
});

test("a death leaves nothing to serve, whatever the sentence or the clemency", () => {
  const sentence = { prisonMonths: 24, fineEur: 500, firm: true, deceased: true };
  assert.equal(formatToServe(cause(sentence)), "nada (fallecimiento)");
  assert.equal(formatToServe(cause(sentence, [indulto])), "nada (fallecimiento)");
  assert.deepEqual(toServe(cause({ ...sentence, parts: 2, toServe: { prisonMonths: 10 } })), {});
});
