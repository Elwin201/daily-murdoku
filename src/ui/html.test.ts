import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml } from "./html.js";

test("ALG: escapeHtml vervangt de vijf tekens die in HTML-tekst of een attribuut iets betekenen", () => {
  assert.equal(escapeHtml(`<a href="x" title='y'>Tom & Jerry</a>`), "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;Tom &amp; Jerry&lt;/a&gt;");
});

test("ALG: escapeHtml laat gewone tekst ongemoeid, ook met accenten", () => {
  assert.equal(escapeHtml("Café Zoë, rij 1"), "Café Zoë, rij 1");
  assert.equal(escapeHtml(""), "");
});

test("ALG: escapeHtml escapet een & die al bij een entiteit hoort opnieuw", () => {
  assert.equal(escapeHtml("&lt;"), "&amp;lt;");
});
