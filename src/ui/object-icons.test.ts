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

// Aanvulling van de tester (story F2a).

/** Een vorm van het icoon, met zijn attributen. */
function shapesOf(type: ObjectType): Array<{ tag: string; attrs: Record<string, string> }> {
  const inner = /^<svg [^>]*>(.*)<\/svg>$/s.exec(objectIcon(type))?.[1] ?? "";
  return [...inner.matchAll(/<(\w+)((?:\s+[\w-]+="[^"]*")*)\s*\/>/g)].map((match) => ({
    tag: match[1] ?? "",
    attrs: Object.fromEntries([...(match[2] ?? "").matchAll(/([\w-]+)="([^"]*)"/g)].map((attr) => [attr[1] ?? "", attr[2] ?? ""])),
  }));
}

test("UI-ICON: elk icoon is goed gevormd: alle vormen zijn zelfsluitend en er blijft niets over tussen de vormen", () => {
  for (const type of TYPES) {
    const inner = /^<svg [^>]*>(.*)<\/svg>$/s.exec(objectIcon(type))?.[1] ?? "";
    const shapes = shapesOf(type);
    assert.ok(shapes.length >= 1, type);
    const rest = inner.replace(/<(\w+)((?:\s+[\w-]+="[^"]*")*)\s*\/>/g, "");
    assert.equal(rest, "", `${type}: losse tekst of een kapotte tag in het icoon`);
  }
});

test("UI-ICON: de padgegevens van elk icoon bestaan uit geldige SVG-opdrachten en getallen, en beginnen met een M", () => {
  for (const type of TYPES) {
    for (const shape of shapesOf(type)) {
      if (shape.tag !== "path") continue;
      const d = shape.attrs.d ?? "";
      assert.match(d, /^M[-\d.]/, `${type}: ${d}`);
      assert.match(d, /^[MmLlHhVvCcSsQqTtAaZz0-9 ,.-]+$/, `${type}: ${d}`);
    }
  }
});

test("UI-ICON: rechthoeken, cirkels en ellipsen liggen binnen het raster van 32 × 32", () => {
  for (const type of TYPES) {
    for (const shape of shapesOf(type)) {
      const a = Object.fromEntries(Object.entries(shape.attrs).map(([key, value]) => [key, Number(value)]));
      if (shape.tag === "rect") {
        assert.ok((a.x ?? 0) >= 0 && (a.y ?? 0) >= 0, `${type}: rect begint buiten het raster`);
        assert.ok((a.x ?? 0) + (a.width ?? 0) <= 32 && (a.y ?? 0) + (a.height ?? 0) <= 32, `${type}: rect eindigt buiten het raster`);
        assert.ok((a.width ?? 0) > 0 && (a.height ?? 0) > 0, `${type}: lege rect`);
      } else if (shape.tag === "circle") {
        assert.ok((a.r ?? 0) > 0 && (a.cx ?? -1) - (a.r ?? 0) >= 0 && (a.cx ?? 99) + (a.r ?? 0) <= 32, `${type}: circle`);
        assert.ok((a.cy ?? -1) - (a.r ?? 0) >= 0 && (a.cy ?? 99) + (a.r ?? 0) <= 32, `${type}: circle`);
      } else if (shape.tag === "ellipse") {
        assert.ok((a.rx ?? 0) > 0 && (a.ry ?? 0) > 0, `${type}: ellipse`);
        assert.ok((a.cx ?? -1) - (a.rx ?? 0) >= 0 && (a.cx ?? 99) + (a.rx ?? 0) <= 32, `${type}: ellipse`);
        assert.ok((a.cy ?? -1) - (a.ry ?? 0) >= 0 && (a.cy ?? 99) + (a.ry ?? 0) <= 32, `${type}: ellipse`);
      }
    }
  }
});

test("ALG: objectIcon is zuiver: dezelfde invoer geeft dezelfde uitvoer, en de tekening staat in OBJECT_ICONS", () => {
  for (const type of TYPES) {
    assert.equal(objectIcon(type), objectIcon(type));
    assert.ok(objectIcon(type).includes(OBJECT_ICONS[type]), type);
  }
});

test("UI-ICON: de volledige SVG van twee typen verschilt, ook buiten het data-icon-attribuut", () => {
  const drawings = TYPES.map((type) => objectIcon(type).replace(/ data-icon="[^"]*"/, ""));
  assert.equal(new Set(drawings).size, 18);
});
