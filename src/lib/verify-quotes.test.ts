import assert from "node:assert/strict";
import { test } from "node:test";
import { flatten, quoteOn } from "../../scripts/verify-quotes";

test("a quote matches the page across tags, entities, accents and punctuation, and never inside a script", () => {
  const page = `<html><script>var x="absuelto";</script><p>La Audiencia&nbsp;de Sevilla <b>conden&oacute;</b> a seis a&ntilde;os,\n  “por malversación” &#8212; dijo.</p></html>`;

  const text = flatten(page);

  assert.ok(text.includes(flatten('condenó a seis años, "por malversación"')));
  assert.ok(!text.includes(flatten("absuelto")));
});

test("a quote with nothing to search for is reported, not found on every page", () => {
  assert.equal(quoteOn("<p>cualquier página</p>", "«…»"), "quote has no searchable text");
});

test("a numeric entity outside Unicode does not lose the rest of the page", () => {
  assert.equal(quoteOn("<p>&#99999999; condenado a seis años</p>", "condenado a seis años"), "ok");
});
