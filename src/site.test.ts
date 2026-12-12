import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, renderPage } from "./site.js";

test("ALG: renderPage toont de begroeting", () => {
  const html = renderPage();
  assert.match(html, /<h1 data-testid="greeting">Hallo, wereld!<\/h1>/);
  assert.match(html, /<title>Daily Murdoku<\/title>/);
});

test("ALG: renderPage escapet HTML in het bericht", () => {
  const html = renderPage("<script>alert('x')</script>");
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;"));
});

test("ALG: escapeHtml laat gewone tekst ongemoeid", () => {
  assert.equal(escapeHtml("Hallo, wereld!"), "Hallo, wereld!");
});
