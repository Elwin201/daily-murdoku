/*
 * De stijl van de plattegrond (spec §9.2). `renderBoard` zet alleen klassen op de HTML; deze
 * regels maken daar het bord van: het raster, de muren (UI-WALL), de kamerkleuren (UI-ROOM),
 * de arcering (UI-BLOCK), het dimmen (UI-DIM), het kruis van een doorstreping (UI-CROSS), de
 * nummers langs de rand (UI-AXIS), de plaats van een fiche op een cel (UI-CHIP) en de legenda.
 * De pagina zet `BOARD_CSS` in een `<style>`-element.
 *
 * Het bord ligt als een vel papier op de pagina (mock-up v0.1) en neemt het lettertype van de
 * pagina over. Deze code draait ook in de browser: ze importeert niets.
 */

/** UI-WALL: de dikte van een muur en van de rand rond het bord, in CSS-pixels. */
export const WALL_WIDTH_PX = 3;

/** UI-WALL: de dikte van de lijn tussen twee cellen van dezelfde kamer, in CSS-pixels. */
export const LINE_WIDTH_PX = 1;

/**
 * UI-ROOM: het vaste palet van 8 achtergrondkleuren (besluit V62). Kamer `i`, 0-gebaseerd in
 * de volgorde van `rooms`, krijgt kleur `i mod 8`. De eerste vier komen uit de mock-up v0.1.
 */
export const ROOM_PALETTE: readonly string[] = [
  "#EAD7B4",
  "#D3E2D4",
  "#DAD5E8",
  "#F0D6CA",
  "#CFE0E6",
  "#DDE3B4",
  "#E3C9DC",
  "#D8D4CB",
];

const INK = "#2B2622";

/**
 * UI-A11Y: de kleur van de focusrand, op het bord en op de rest van de pagina. Hij verschilt
 * van de inkt van de muren, zodat de rand ook langs een muur en op een gedimde cel opvalt.
 */
export const FOCUS_COLOR = "#1A56B8";

/** UI-A11Y: de dikte van de focusrand, in CSS-pixels. */
export const FOCUS_WIDTH_PX = 3;
const WALL = `${WALL_WIDTH_PX}px solid ${INK}`;
const LINE = `${LINE_WIDTH_PX}px solid rgba(43,38,34,.16)`;
// UI-BLOCK: de arcering van een cel met een blokkerend object, over de kamerkleur heen.
const HATCH = "repeating-linear-gradient(135deg,rgba(43,38,34,.22) 0 2px,transparent 2px 7px)";
// UI-DIM: de donkere laag over een cel in een bezette rij of kolom.
const DIM = "rgba(43,38,34,.3)";
// UI-CROSS: het kruis over een doorgestreepte cel: twee diagonalen van hoek tot hoek.
const CROSS_LINE = "transparent calc(50% - 1.5px),#7A2622 calc(50% - 1.5px) calc(50% + 1.5px),transparent calc(50% + 1.5px)";
const CROSS = `linear-gradient(to top right,${CROSS_LINE}),linear-gradient(to bottom right,${CROSS_LINE})`;

export const BOARD_CSS: string = [
  `.board-section{display:flex;flex-direction:column;gap:16px;color:${INK}}`,
  // Het bord met de nummers erboven en links ervan.
  ".board-frame{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px}",
  // Vanaf een breedte van 600 pixels ligt het bord op een vel papier: lichter dan de pagina, met
  // een dunne rand en een zachte schaduw. Op een telefoon niet: daar is elke pixel nodig voor
  // de cellen (UI-MOBILE) en voor de ruimte tussen kamernaam en fiche (UI-ROOM).
  "@media (min-width:600px){.board-frame{padding:18px;border:1px solid #D8CDB8;background-color:#FBF7EE;box-shadow:0 1px 0 #D8CDB8,0 12px 24px -16px rgba(43,38,34,.35)}}",
  ".axis{display:grid;font-size:12px;line-height:1;color:#5C534B}",
  ".axis span{display:flex;align-items:center;justify-content:center}",
  `.axis-cols{grid-column:2;grid-row:1;grid-template-columns:repeat(var(--board-size),minmax(0,1fr));padding:0 ${WALL_WIDTH_PX}px}`,
  `.axis-rows{grid-column:1;grid-row:2;grid-template-rows:repeat(var(--board-size),minmax(0,1fr));padding:${WALL_WIDTH_PX}px 0;min-width:1em}`,
  `.board{grid-column:2;grid-row:2;display:grid;grid-template-columns:repeat(var(--board-size),minmax(0,1fr));border:${WALL}}`,
  // Een cel tekent de lijn met haar buur erboven en links; aan de rand staat de rand van het bord.
  `.cell{position:relative;display:flex;align-items:center;justify-content:center;aspect-ratio:1;min-width:0;margin:0;padding:0;box-sizing:border-box;border:0;border-top:${LINE};border-left:${LINE};border-radius:0;color:inherit;font:inherit;cursor:pointer;appearance:none}`,
  '.cell[data-row="0"]{border-top:0}',
  '.cell[data-col="0"]{border-left:0}',
  `.cell.wall-top{border-top:${WALL}}`,
  `.cell.wall-left{border-left:${WALL}}`,
  ...ROOM_PALETTE.map((color, index) => `.room-color-${index}{background-color:${color}}`),
  `.cell.blocked{background-image:${HATCH}}`,
  // UI-A11Y: de focusrand van een cel ligt binnen de cel en boven haar buren, zodat geen
  // buurcel of kamernaam hem bedekt (UI-KEYS).
  `.cell:focus-visible{z-index:3;outline:${FOCUS_WIDTH_PX}px solid ${FOCUS_COLOR};outline-offset:-${FOCUS_WIDTH_PX}px}`,
  // UI-DIM: een eigen laag over de cel, zodat de kamerkleur en de arcering van een blokkerende
  // cel eronder blijven staan (UI-BLOCK). De kamernaam en het fiche liggen erboven.
  `.cell.dimmed::before{content:"";position:absolute;inset:0;background-color:${DIM};pointer-events:none}`,
  // UI-CROSS: het kruis ligt over het icoon van een bezetbaar object heen, ook op een gedimde cel.
  `.cell.crossed::after{content:"";position:absolute;inset:12%;background-image:${CROSS};pointer-events:none}`,
  // De kamernaam ligt boven de cellen rechts ervan, zodat hij er niet achter verdwijnt. Hij
  // wordt hooguit zo breed als de cellen van zijn eigen kamer in die rij en breekt daarna af.
  ".room-name{position:absolute;z-index:1;top:4px;left:6px;width:max-content;max-width:calc(var(--room-run,1)*100% - 10px);font-size:10px;font-weight:600;line-height:1.2;letter-spacing:.04em;text-align:left;overflow-wrap:anywhere;color:#3D3530;pointer-events:none}",
  ".icon{width:62%;height:62%;pointer-events:none}",
  // UI-CHIP: het fiche van een persoon staat op de cel, over het icoon van een bezetbaar object
  // heen en net onder het midden, zodat de kamernaam bovenin leesbaar blijft (UI-ROOM). Op een
  // kleine cel is het fiche kleiner dan in het dossier. Een klik erop is een klik op de cel.
  ".cell .chip{position:absolute;z-index:2;top:calc(50% + 6px);left:50%;transform:translate(-50%,-50%);min-width:0;width:62%;height:62%;max-width:40px;max-height:40px;pointer-events:none}",
  ".legend{display:flex;flex-wrap:wrap;gap:8px 20px;margin:0;padding:0;list-style:none;font-size:13px;line-height:18px;color:#4A423B}",
  ".legend li{display:flex;align-items:center;gap:8px}",
  ".legend-swatch{flex:none;width:18px}",
  `.legend-blocked{height:18px;box-sizing:border-box;border:1px solid #8A7F72;background-image:${HATCH}}`,
  `.legend-wall{height:${WALL_WIDTH_PX}px;background-color:${INK}}`,
  `.legend-dimmed{height:18px;box-sizing:border-box;border:1px solid #8A7F72;background-color:${DIM}}`,
].join("\n");
