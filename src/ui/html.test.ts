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

// Aanvulling van de tester (story F2a).

const UNESCAPES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const unescapeEntities = (text: string): string => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => UNESCAPES[entity] ?? entity);

/** Een eenvoudige, vaste pseudo-willekeurige reeks (mulberry32), zodat een falende invoer reproduceerbaar is. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("ALG: escapeHtml laat geen teken over dat in HTML-tekst of een attribuut iets betekent, en elke & begint een entiteit", () => {
  const random = seeded(20261216);
  const alphabet = ["&", "<", ">", '"', "'", "a", "Z", " ", "é", "\n", "\t", ";", "#", "3", "9", "😀", "&amp;", "&lt;", "<script>"];
  for (let run = 0; run < 500; run++) {
    const text = Array.from({ length: Math.floor(random() * 12) }, () => alphabet[Math.floor(random() * alphabet.length)]).join("");
    const out = escapeHtml(text);
    assert.doesNotMatch(out, /[<>"']/, JSON.stringify(text));
    assert.doesNotMatch(out, /&(?!amp;|lt;|gt;|quot;|#39;)/, JSON.stringify(text));
    // Terug te lezen: wat de browser van de uitvoer maakt, is de invoer.
    assert.equal(unescapeEntities(out), text, JSON.stringify(text));
  }
});

test("ALG: escapeHtml maakt van elk van de vijf tekens precies één entiteit, ook als ze direct na elkaar staan", () => {
  assert.equal(escapeHtml("&<>\"'"), "&amp;&lt;&gt;&quot;&#39;");
  assert.equal(escapeHtml("<<"), "&lt;&lt;");
  assert.equal(escapeHtml("'''"), "&#39;&#39;&#39;");
});

test("ALG: escapeHtml laat regeleinden, tabs en tekens buiten het basisvlak ongemoeid", () => {
  assert.equal(escapeHtml("a\nb\tc 😀"), "a\nb\tc 😀");
});

test("ALG: escapeHtml wijzigt een naam met aanhalingstekens zo dat hij niet uit een attribuut ontsnapt", () => {
  const out = escapeHtml('Bar" onclick="alert(1)');
  assert.equal(`<button aria-label="${out}">`.match(/"/g)?.length, 2);
});
