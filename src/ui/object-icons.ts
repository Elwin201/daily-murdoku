import type { ObjectType } from "../model/catalog.js";

/*
 * De iconen van de objecttypen (UI-ICON): één eenvoudig lijnicoon per type uit catalogus v1
 * (R-OBJ-CAT), als inline-SVG. Kruk, tafel, plant, standbeeld en piano komen uit de mock-up
 * v0.1; de andere volgen die stijl: een raster van 32 × 32, alleen lijnen, geen vulling.
 *
 * Deze code draait ook in de browser: ze importeert alleen uit src/ui/ en src/model/.
 */

/** De tekening van elk type: de vormen binnen het `<svg>`-element, op een raster van 32 × 32. */
export const OBJECT_ICONS: Readonly<Record<ObjectType, string>> = {
  // Bezetbaar.
  chair: '<path d="M9 4v24M9 17h14v11"/><path d="M9 6h4v8H9"/>',
  armchair:
    '<path d="M9 15V9a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v6"/><path d="M5 17a2.5 2.5 0 0 1 5 0v4h12v-4a2.5 2.5 0 0 1 5 0v8H5z"/><path d="M8 25v3M24 25v3"/>',
  sofa: '<path d="M6 15v-4a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v4"/><path d="M2 17a2 2 0 0 1 4 0v3h20v-3a2 2 0 0 1 4 0v7H2z"/><path d="M16 8v12M6 24v3M26 24v3"/>',
  stool: '<ellipse cx="16" cy="11" rx="8" ry="3"/><path d="M10 13l-3 13M22 13l3 13M16 14v12M9 21h14"/>',
  bed: '<path d="M4 7v20M4 21h24v6"/><path d="M4 16h20a4 4 0 0 1 4 4v1"/><rect x="7" y="12" width="7" height="4" rx="1.5"/>',
  rug: '<rect x="6" y="9" width="20" height="14" rx="1"/><path d="M16 12l5 4-5 4-5-4z"/><path d="M3 12h3M3 16h3M3 20h3M26 12h3M26 16h3M26 20h3"/>',
  puddle:
    '<path d="M5 21c0-4 5-6 10-6s12 1 12 6c0 4-6 5-12 5S5 25 5 21z"/><path d="M11 21c2-1.5 6-1.5 8 0"/><path d="M16 4c2 3 3 4.5 3 6a3 3 0 0 1-6 0c0-1.5 1-3 3-6z"/>',
  // Blokkerend.
  table: '<rect x="3" y="10" width="26" height="5" rx="1"/><path d="M6 15v11M26 15v11"/>',
  plant:
    '<path d="M10 20h12l-2 8h-8z"/><path d="M16 20V8"/><path d="M16 15c-5 0-7-3-7-7 5 0 7 3 7 7z"/><path d="M16 12c5 0 7-3 7-7-5 0-7 3-7 7z"/>',
  cactus:
    '<path d="M11 23h10l-1.5 6h-7z"/><path d="M13 23V7a3 3 0 0 1 6 0v16"/><path d="M13 18h-2a3 3 0 0 1-3-3v-3M19 15h2a3 3 0 0 0 3-3v-2"/>',
  cabinet: '<rect x="7" y="4" width="18" height="22" rx="1"/><path d="M16 4v22M13.5 14v3M18.5 14v3M9 26v3M23 26v3"/>',
  bookshelf:
    '<rect x="6" y="4" width="20" height="24" rx="1"/><path d="M6 12h20M6 20h20"/><path d="M10 7v5M13 6.5v5.5M17 8l2 4M11 15v5M18 15v5M21 15v5M9 23v5M14 23v5M17 23.5v4.5"/>',
  tv: '<rect x="4" y="7" width="24" height="15" rx="1.5"/><path d="M16 22v4M10 26h12"/>',
  piano: '<rect x="3" y="8" width="26" height="13" rx="1.5"/><path d="M3 14h26M8 14v7M13 14v7M18 14v7M23 14v7M6 21v6M26 21v6"/>',
  fireplace:
    '<rect x="3" y="5" width="26" height="4"/><path d="M6 9v19M26 9v19M4 28h24"/><path d="M11 28v-8a5 5 0 0 1 10 0v8"/><path d="M16 27c-2 0-3-1.5-3-3 0-2 2-2.5 3-5 1 2.5 3 3 3 5 0 1.5-1 3-3 3z"/>',
  statue: '<rect x="9" y="25" width="14" height="4"/><circle cx="16" cy="7" r="3"/><path d="M12.5 25l1-10h5l1 10"/><path d="M13.5 15l-3.5 4M18.5 15l3.5-4"/>',
  barrel: '<path d="M9 5h14c2 4 3 7 3 11s-1 7-3 11H9c-2-4-3-7-3-11s1-7 3-11z"/><path d="M7 11h18M7 21h18"/>',
  desk: '<rect x="3" y="9" width="26" height="3" rx="1"/><rect x="18" y="12" width="9" height="14"/><path d="M18 17h9M18 21.5h9M6 12v14"/>',
};

/**
 * UI-ICON: het icoon van een objecttype als inline-SVG. Het icoon is versiering
 * (`aria-hidden`): de naam van het object staat in de toegankelijke naam van de cel. De lijn
 * heeft de tekstkleur van de cel (`currentColor`).
 */
export function objectIcon(type: ObjectType): string {
  return `<svg class="icon" data-icon="${type}" aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${OBJECT_ICONS[type]}</svg>`;
}
