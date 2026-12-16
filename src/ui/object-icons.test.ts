import { test } from "node:test";
import assert from "node:assert/strict";
import { OBJECT_CATALOG, type ObjectType } from "../model/catalog.js";
import { OBJECT_ICONS, objectIcon } from "./object-icons.js";

const TYPES = Object.keys(OBJECT_CATALOG) as ObjectType[];

test("UI-ICON: er is een icoon voor elk van de 18 typen uit R-OBJ-CAT, en voor geen ander type", () => {
  assert.equal(TYPES.length, 18);
  assert.deepEqual(Object.keys(OBJECT_ICONS).sort(), [...TYPES].sort());
});

test("UI-ICON: geen twee typen hebben dezelfde tekening", () => {
  assert.equal(new Set(Object.values(OBJECT_ICONS)).size, 18);
});

for (const type of TYPES) {
  test(`UI-ICON: het icoon van ${type} is een lijnicoon als inline-SVG, zonder eigen toegankelijke naam`, () => {
    const svg = objectIcon(type);
    assert.match(svg, /^<svg [^>]*>.+<\/svg>$/);
    assert.equal(svg.split("<svg").length - 1, 1);
    assert.match(svg, new RegExp(` data-icon="${type}"[ >]`));
    assert.match(svg, / aria-hidden="true"[ >]/);
    assert.match(svg, / viewBox="0 0 32 32"[ >]/);
    // Een lijnicoon: geen vulling, en de lijn in de tekstkleur van de cel.
    assert.match(svg, / fill="none"[ >]/);
    assert.match(svg, / stroke="currentColor"[ >]/);
    // Inline: het icoon haalt niets van buiten op (UI-FONTS) en voert niets uit.
    assert.doesNotMatch(svg, /href|url\(|<script|<image|<use|<style|\son\w+=/i);
    // Alleen eenvoudige vormen.
    const shapes = [...svg.matchAll(/<(\w+)[ >]/g)].map((match) => match[1]).filter((tag) => tag !== "svg");
    assert.ok(shapes.length >= 1, "het icoon tekent niets");
    for (const shape of shapes) {
      assert.ok(["path", "rect", "circle", "ellipse"].includes(shape ?? ""), `onverwachte vorm <${shape}>`);
    }
  });
}
